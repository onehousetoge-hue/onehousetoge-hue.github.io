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
const fields = ["location", "rooms", "availability", "rent", "deposit", "fee", "homeType", "area", "floor"];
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

function failure(code) {
  return Object.assign(new Error(code), { code });
}

export function prepareOpenAIRequest(instructions, turn) {
  if (typeof instructions !== "string" || !instructions || typeof turn?.message !== "string" ||
      !turn.message || !(turn.focus === "" || fields.includes(turn.focus))) throw failure("unavailable");
  if (instructions.length > maximumBodyBytes || turn.message.length > 500) throw failure("request_too_large");

  const body = JSON.stringify({
    model: openAIModel,
    instructions,
    input: JSON.stringify({ message: turn.message, focus: turn.focus }),
    text: { format },
    reasoning: { effort: "none" },
    service_tier: "default",
    max_output_tokens: maximumOutputTokens,
    store: false,
  });
  const bodyBytes = new TextEncoder().encode(body).byteLength;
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
