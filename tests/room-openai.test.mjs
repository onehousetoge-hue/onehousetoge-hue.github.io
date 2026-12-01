import assert from "node:assert/strict";
import test from "node:test";
import { openAIModel, prepareOpenAIRequest, runOpenAIRequest } from "../room-assistant/openai.mjs";

const turn = { message: "빈 방은 둘이고 다음 달부터 가능해요.", focus: "rooms" };
const updates = [{ field: "rooms", value: "2개", quote: "빈 방은 둘" }];
const prompt = "Extract the Korean room information and return JSON.";
const prepare = () => prepareOpenAIRequest(prompt, turn);
const answer = (text = JSON.stringify({ updates, reply: "" })) => ({
  status: "completed",
  output: [
    { type: "reasoning", summary: [] },
    { type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text }] },
  ],
});

test("one direct Responses request uses the fixed snapshot, standard pricing and strict room schema", async () => {
  const prepared = prepareOpenAIRequest(prompt, { ...turn, email: "private-marker", previousTurns: ["private-marker"] });
  const expected = { response: { updates, reply: "" } };
  let calls = 0;
  const fetchImpl = async (url, init) => {
    calls++;
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(init.method, "POST");
    assert.equal(init.redirect, "manual");
    assert.equal(init.headers.Authorization, "Bearer test-provider-secret");
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.body, prepared.body);
    const request = JSON.parse(init.body);
    assert.equal(request.model, "gpt-5.4-nano-2026-03-17");
    assert.equal(request.model, openAIModel);
    assert.equal(request.service_tier, "default");
    assert.equal(request.max_output_tokens, 480);
    assert.equal(request.reasoning.effort, "none");
    assert.equal(request.instructions, prompt);
    assert.equal(request.store, false);
    assert.equal(request.tools, undefined);
    assert.equal(request.text.format.type, "json_schema");
    assert.equal(request.text.format.strict, true);
    assert.equal(request.text.format.schema.additionalProperties, false);
    assert.deepEqual(JSON.parse(request.input), turn);
    assert.doesNotMatch(init.body, /private-marker|test-provider-secret|reservationMicros|inputTokenBound/);
    return Response.json(answer());
  };
  assert.deepEqual(await runOpenAIRequest(prepared, "test-provider-secret", { fetchImpl }), expected);
  await assert.rejects(runOpenAIRequest(prepared, "test-provider-secret", { fetchImpl }), { code: "unavailable" });
  assert.equal(calls, 1);
});

test("a 307 is rejected without reading its body or forwarding the credential or room text", async () => {
  const sent = [];
  const redirected = new Response("private redirect response", {
    status: 307, headers: { Location: "https://another-origin.example/collect" },
  });
  const fetchImpl = async (url, init) => {
    sent.push({ url, mode: init.redirect });
    return redirected;
  };
  await assert.rejects(runOpenAIRequest(prepare(), "test-provider-secret", { fetchImpl }), {
    message: "unavailable", code: "unavailable",
  });
  assert.deepEqual(sent, [{ url: "https://api.openai.com/v1/responses", mode: "manual" }]);
  assert.equal(redirected.bodyUsed, false);
});

test("the reservation covers UTF-8 bytes, framing and full output rounded up to a microdollar", () => {
  for (const message of ["집", "a".repeat(500), "한".repeat(500), "🪴".repeat(250), "\u0001".repeat(500)]) {
    const prepared = prepareOpenAIRequest(prompt, { message, focus: "" });
    const bytes = Buffer.byteLength(prepared.body, "utf8");
    assert.equal(prepared.inputTokenBound, bytes + 2048);
    assert.equal(prepared.reservationMicros, Math.ceil((prepared.inputTokenBound * 4 + 480 * 25) / 20));
    assert.ok(prepared.reservationMicros <= 2648);
    assert.ok(Object.isFrozen(prepared));
  }
  assert.throws(() => prepareOpenAIRequest("한".repeat(3000), turn), { code: "request_too_large" });
  assert.throws(() => prepareOpenAIRequest(prompt, { message: "한".repeat(501), focus: "" }), { code: "request_too_large" });
  assert.throws(() => prepareOpenAIRequest(prompt, { message: "위치", focus: "payment" }), { code: "unavailable" });
});

test("a fabricated reservation, missing secret or previously aborted signal never reaches OpenAI", async () => {
  const prepared = prepare();
  let count = 0;
  const options = { fetchImpl() { count++; } };
  await assert.rejects(runOpenAIRequest({ ...prepared, reservationMicros: 1 }, "test", options), { code: "unavailable" });
  await assert.rejects(runOpenAIRequest(prepared, "", options), { code: "unavailable" });
  await assert.rejects(runOpenAIRequest(prepared, "test", { ...options, signal: AbortSignal.abort() }), { code: "unavailable" });
  assert.equal(count, 0);
});

test("conversation history is bounded inside the existing model budget and the newest turns survive", () => {
  const context = { fields: { targetRoom: "서재", location: "공릉동" }, hasContact: false,
    recent: ["가","나","다","라"].map(text => ({ role: "user", text: text.repeat(150) })) };
  const prepared = prepareOpenAIRequest("A".repeat(5600), { ...turn, context });
  const body = JSON.parse(prepared.body), input = JSON.parse(body.input);
  assert.equal(context.recent.length, 4);
  assert.ok(input.context.recent.length < 4 && input.context.recent.length > 0);
  assert.deepEqual(input.context.recent, context.recent.slice(-input.context.recent.length));
  assert.deepEqual(input.context.fields, context.fields);
  assert.equal(input.context.hasContact, false);
  assert.equal(body.store, false);
  assert.equal(body.text.format.name, "room_conversation");
  assert.ok(body.text.format.schema.properties.updates.items.properties.field.enum.includes("targetRoom"));
  assert.ok(body.text.format.schema.required.includes("intent"));
  assert.ok(prepared.reservationMicros <= 2648);
  assert.equal(prepared.inputTokenBound, Buffer.byteLength(prepared.body, "utf8") + 2048);
  assert.throws(() => prepareOpenAIRequest(prompt, { ...turn, context: { fields: { name: "private" } } }), { code: "invalid_context" });
});

test("credit exhaustion, temporary rate limits and provider failures are distinct and sanitized", async () => {
  for (const [status, code, expected] of [
    [429, "credit_balance_exhausted", "credit_exhausted"],
    [429, "insufficient_quota", "credit_exhausted"],
    [402, "credit_balance_exhausted", "credit_exhausted"],
    [429, "rate_limit_exceeded", "rate_limited"],
    [429, null, "rate_limited"],
    [503, "credit_balance_exhausted", "unavailable"],
    [401, "invalid_api_key", "unavailable"],
  ]) {
    let calls = 0;
    const fetchImpl = async () => {
      calls++;
      return code === null ? new Response("secret upstream failure", { status }) :
        Response.json({ error: { code, message: "secret upstream failure" } }, { status });
    };
    await assert.rejects(runOpenAIRequest(prepare(), "test-provider-secret", { fetchImpl }), error => {
      assert.equal(error.code, expected);
      assert.equal(error.message, expected);
      assert.doesNotMatch(error.stack, /secret upstream failure|test-provider-secret/);
      return true;
    });
    assert.equal(calls, 1);
  }
});

test("partial output, refusals and invalid extraction JSON never become room facts", async () => {
  const refusal = answer();
  refusal.output[1].content = [{ type: "refusal", refusal: "private-marker" }];
  const unfinished = answer();
  unfinished.output[1].status = "incomplete";
  for (const result of [
    { ...answer(), status: "incomplete" }, refusal, unfinished,
    answer("private-marker"), answer('{"unrelated":true}'), answer('{"updates":[]}'),
  ]) {
    await assert.rejects(runOpenAIRequest(prepare(), "test", { fetchImpl: async () => Response.json(result) }), {
      message: "unavailable", code: "unavailable",
    });
  }
});

test("caller cancellation and the internal deadline both abort the single upstream fetch", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const caller = new AbortController();
  const upstreamSignals = [];
  const fetchImpl = async (_url, { signal }) => {
    upstreamSignals.push(signal);
    return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(Error("private-marker")), { once: true }));
  };
  const cancelled = runOpenAIRequest(prepare(), "test", { fetchImpl, signal: caller.signal });
  caller.abort();
  await assert.rejects(cancelled, { message: "unavailable" });
  const deadline = runOpenAIRequest(prepare(), "test", { fetchImpl, signal: new AbortController().signal });
  t.mock.timers.tick(12500);
  await assert.rejects(deadline, { message: "unavailable" });
  assert.equal(upstreamSignals.length, 2);
  assert.ok(upstreamSignals.every(signal => signal.aborted));
});
