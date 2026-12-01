import { roomChatPrivate } from "../src/assets/room-description.js";

export const openAIModel = "gpt-5.4-nano-2026-03-17";

const endpoint = "https://api.openai.com/v1/responses";
const maximumBodyBytes = 8192;
const framingAllowance = 2048;
const maximumOutputTokens = 480;
const timeoutMs = 12500;
const preparedRequests = new WeakSet();
const diagnosticCodes = new Set(["invalid_api_key", "insufficient_permissions", "model_not_found", "rate_limit_exceeded",
  "credit_balance_exhausted", "insufficient_quota", "invalid_request_error", "invalid_json_schema", "invalid_value",
  "invalid_type", "unsupported_value", "unsupported_parameter", "server_error"]);
const diagnosticParams = new Set(["model", "input", "instructions", "text", "text.format", "text.format.schema",
  "reasoning", "reasoning.effort", "service_tier", "max_output_tokens", "store"]);
export const roomFieldLimits = Object.freeze({
  location: 45, rooms: 10, targetRoom: 80, availability: 35, rent: 25, deposit: 25,
  fee: 25, homeType: 20, area: 20, floor: 12,
});
const fields = Object.keys(roomFieldLimits);
const conversationIntents = ["room", "correction", "greeting", "uncertain", "pause", "off_topic", "submit",
  "service_rent", "service_fees", "service_students", "service_visit", "service_photos", "service_other"];
const format = {
  type: "json_schema",
  name: "room_conditions",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      updates: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            field: { type: "string", enum: fields },
            value: { type: "string" },
            quote: { type: "string" },
          },
          required: ["field", "value", "quote"],
        },
      },
      reply: { type: "string", description: "An optional clarification in Korean. Otherwise return an empty string." },
    },
    required: ["updates", "reply"],
  },
};
const conversationFormat = {
  ...format,
  name: "room_conversation",
  schema: {
    ...format.schema,
    properties: {
      ...format.schema.properties,
      intent: { type: "string", enum: conversationIntents },
      reply: { type: "string", description: "One short Korean follow-up question about a missing room or neighborhood, or an empty string." },
    },
    required: ["updates", "reply", "intent"],
  },
};

function failure(code) {
  return Object.assign(new Error(code), { code });
}

function allowKeys(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key));
}

function publicText(value, limit) {
  if (typeof value !== "string" || Array.from(value).length > limit) throw failure("invalid_context");
  const clean = value.normalize("NFKC").trim();
  return Array.from(clean).length > limit || roomChatPrivate(clean) || /[<>\u0000-\u001f]/u.test(clean) ? "" : clean;
}

export function sanitizeRoomContext(context) {
  if (!allowKeys(context, ["fields", "recent", "hasContact"])) throw failure("invalid_context");
  const safe = {};
  if (context.fields !== undefined) {
    if (!allowKeys(context.fields, fields)) throw failure("invalid_context");
    safe.fields = {};
    for (const [key, value] of Object.entries(context.fields)) {
      const clean = publicText(value, roomFieldLimits[key]);
      if (clean) safe.fields[key] = clean;
    }
  }
  if (context.recent !== undefined) {
    if (!Array.isArray(context.recent) || context.recent.length > 4) throw failure("invalid_context");
    safe.recent = [];
    for (const entry of context.recent) {
      if (!allowKeys(entry, ["role", "text"]) || !["user", "assistant"].includes(entry.role)) throw failure("invalid_context");
      const text = publicText(entry.text, 150);
      if (text) safe.recent.push({ role: entry.role, text });
    }
  }
  if (context.hasContact !== undefined) {
    if (typeof context.hasContact !== "boolean") throw failure("invalid_context");
    safe.hasContact = context.hasContact;
  }
  return safe;
}

export function prepareOpenAIRequest(instructions, turn) {
  if (typeof instructions !== "string" || !instructions || typeof turn?.message !== "string" ||
      !turn.message || !(turn.focus === "" || fields.includes(turn.focus))) throw failure("unavailable");
  if (instructions.length > maximumBodyBytes || turn.message.length > 500) throw failure("request_too_large");

  const input = { message: turn.message, focus: turn.focus };
  if (turn.context !== undefined) input.context = sanitizeRoomContext(turn.context);
  const packet = {
    model: openAIModel,
    instructions,
    input: JSON.stringify(input),
    text: { format: input.context ? conversationFormat : format },
    reasoning: { effort: "none" },
    service_tier: "default",
    max_output_tokens: maximumOutputTokens,
    store: false,
  };
  const encoder = new TextEncoder();
  let body = JSON.stringify(packet);
  let bodyBytes = encoder.encode(body).byteLength;
  while (bodyBytes > maximumBodyBytes && input.context?.recent?.length) {
    input.context.recent.shift();
    packet.input = JSON.stringify(input);
    body = JSON.stringify(packet);
    bodyBytes = encoder.encode(body).byteLength;
  }
  if (bodyBytes > maximumBodyBytes) throw failure("request_too_large");
  // Byte-level tokenization uses at most one token per UTF-8 byte. Count the whole
  // serialized request, including the output schema, then allow for message framing.
  const inputTokenBound = bodyBytes + framingAllowance;
  // Standard prices per token in twentieths of a microdollar: input 4, output 25.
  // Assume no cache hits and full output, including any reasoning tokens.
  const reservationMicros = Math.ceil((inputTokenBound * 4 + maximumOutputTokens * 25) / 20);
  const prepared = Object.freeze({ body, inputTokenBound, reservationMicros });
  preparedRequests.add(prepared);
  return prepared;
}

function parseOutput(data) {
  if (data?.status !== "completed" || !Array.isArray(data.output)) throw failure("unavailable");
  const messages = data.output.filter(item => item?.type === "message");
  if (messages.length !== 1) throw failure("unavailable");
  const { role, status, content } = messages[0];
  if (role !== "assistant" || status !== "completed" || !Array.isArray(content) ||
      content.length !== 1 || content[0]?.type !== "output_text" || typeof content[0].text !== "string") {
    throw failure("unavailable");
  }
  const response = JSON.parse(content[0].text);
  if (!Array.isArray(response?.updates) || typeof response.reply !== "string") throw failure("unavailable");
  return { response };
}

export async function runOpenAIRequest(prepared, apiKey, { fetchImpl = fetch, signal } = {}) {
  if (!preparedRequests.has(prepared) || typeof apiKey !== "string" || !apiKey || /\s/.test(apiKey) ||
      signal?.aborted) {
    console.warn("room_ai", "upstream_setup");
    throw failure("unavailable");
  }
  preparedRequests.delete(prepared);
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, timeoutMs);
  signal?.addEventListener("abort", abort, { once: true });
  let upstreamFailure = "unavailable";
  let stage = "upstream_fetch", status = 0, code = "unknown", param = "unknown";
  try {
    const result = await fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + apiKey },
      body: prepared.body,
      redirect: "manual",
      signal: controller.signal,
    });
    status = Number.isInteger(result.status) && result.status >= 100 && result.status <= 599 ? result.status : 0;
    if (!result.ok) {
      stage = "upstream_http";
      if ((status >= 300 && status < 400) || result.type === "opaqueredirect") throw failure("unavailable");
      if (result.status === 429) upstreamFailure = "rate_limited";
      const detail = (await result.json())?.error;
      if (diagnosticCodes.has(detail?.code)) code = detail.code;
      if (diagnosticParams.has(detail?.param)) param = detail.param;
      if (result.status === 429 || result.status === 402) {
        if (code === "credit_balance_exhausted" || code === "insufficient_quota") upstreamFailure = "credit_exhausted";
      }
      throw failure(upstreamFailure);
    }
    stage = "upstream_parse";
    return parseOutput(await result.json());
  } catch {
    console.warn("room_ai", stage, status, code, param);
    throw failure(upstreamFailure);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
