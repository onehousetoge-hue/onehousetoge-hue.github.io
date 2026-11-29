import test from "node:test";
import assert from "node:assert/strict";
import { createRoomAssistant, DailyBudget } from "../room-assistant/worker.mjs";
import { openAIModel, prepareOpenAIRequest } from "../room-assistant/openai.mjs";
import { extractRoom } from "../src/assets/room-description.js";

const origin = "https://hanjibung.kr";
const grantHeaders = {
  "x-room-grant-start": "2026-11-12T00:00:00Z",
  "x-room-grant-end": "2026-12-12T00:00:00Z",
};
function post(message, extra = {}, site = origin) {
  return new Request("https://example.test/interpret", {
    method: "POST", headers: { Origin: site, "Content-Type": "application/json" },
    body: JSON.stringify({ message, focus: "rooms", ...extra }),
  });
}
function permitted() {
  return new Response(null, { status: 204, headers: grantHeaders });
}
function bindings(budgetFetch = permitted) {
  return {
    OPENAI_API_KEY: "test-room-provider-key",
    ROOM_RATE: { limit: async () => ({ success: true }) },
    ROOM_BUDGET: {
      idFromName: name => name,
      get: () => ({ fetch: async (url, init) => budgetFetch(new Request(url, init)) }),
    },
  };
}
function modelOutput(updates, reply = "") {
  return Response.json({
    status: "completed",
    output: [{
      type: "message", role: "assistant", status: "completed",
      content: [{ type: "output_text", text: JSON.stringify({ updates, reply }) }],
    }],
  });
}

test("a turn reserves its server-calculated cost once before sending only the current turn to the pinned model", async () => {
  const message = "딸들이 쓰던 침실 둘을 내놓을게요. 설 연휴가 끝나면 들어오셔도 돼요.";
  assert.equal(extractRoom(message, "rooms").rooms, undefined);
  const calls = [];
  const env = bindings(req => {
    calls.push({ path: new URL(req.url).pathname, method: req.method, charge: req.headers.get("x-reservation-micros") });
    return permitted();
  });
  const worker = createRoomAssistant(async (url, init) => {
    calls.push({ path: url, init });
    return modelOutput([
      { field: "rooms", value: "2개", quote: "침실 둘" },
      { field: "availability", value: "설 연휴 이후", quote: "설 연휴가 끝나면" },
      { field: "rent", value: "45만 원", quote: "침실 둘" },
      { field: "name", value: "방 주인", quote: "침실 둘" },
      { field: "floor", value: "3층", quote: "3층" },
    ]);
  });
  const req = post(message);
  req.headers.set("x-reservation-micros", "1");
  const response = await worker.fetch(req, env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { source: "llm", model: openAIModel, fields: { rooms: "2개", availability: "설 연휴 이후" }, reply: "" });
  assert.deepEqual(calls.map(call => call.path), ["/reserve", "https://api.openai.com/v1/responses"]);
  assert.equal(calls[0].method, "POST");
  const data = JSON.parse(calls[1].init.body);
  assert.deepEqual(JSON.parse(data.input), { message, focus: "rooms" });
  assert.equal(calls[0].charge, String(prepareOpenAIRequest(data.instructions, JSON.parse(data.input)).reservationMicros));
  assert.notEqual(calls[0].charge, "1");
  assert.equal(data.model, openAIModel);
  assert.equal(data.store, false);
  assert.equal(data.text.format.type, "json_schema");
  assert.equal(data.text.format.strict, true);
});

test("private inputs, unexpected form fields, foreign origins and oversized turns never reach a reservation or inference", async () => {
  const calls = [];
  const worker = createRoomAssistant(async () => { calls.push("upstream"); return modelOutput([]); });
  const env = bindings(() => { calls.push("budget"); return permitted(); });
  for (const [req, status] of [
    [post("방 하나, 시험길 17"), 422], [post("０１０－００００－００００"), 422],
    [post("제 이름은 방문자예요"), 422], [post("연락은 test@example.org로"), 422],
    [post("두 개", { contact: "test" }), 400], [post("두 개", { focus: "address" }), 400],
    [post("가".repeat(2000)), 400], [post("두 개", {}, "https://example.org"), 403],
  ]) assert.equal((await worker.fetch(req, env)).status, status);
  assert.deepEqual(calls, []);
});

test("ambiguous facts retain only the model's clarification", async () => {
  const msg = "월세 50, 입주는 2월 30일, 다음 달에는 입주가 안 돼요. 침실 둘.";
  const worker = createRoomAssistant(async () => modelOutput([
    { field: "rent", value: "50만 원", quote: "월세 50" },
    { field: "availability", value: "2월 30일", quote: "2월 30일" },
    { field: "availability", value: "다음 달", quote: "다음 달에는 입주가 안 돼요" },
    { field: "area", value: "2평", quote: "침실 둘" },
    { field: "rooms", value: "8개", quote: "침실 둘" },
  ], "월세의 금액과 단위를 함께 적어 주시겠어요?"));
  const result = await (await worker.fetch(post(msg), bindings())).json();
  assert.deepEqual(result.fields, {});
  assert.match(result.reply, /단위/);
});

async function interpret(message, updates, focus = "") {
  const worker = createRoomAssistant(async () => modelOutput(updates));
  const response = await worker.fetch(post(message, { focus }), bindings());
  assert.equal(response.status, 200);
  return (await response.json()).fields;
}

test("a quote about one charge cannot set a different charge, even when the question focused on it", async () => {
  const message = "보증금 300만 원, 월세 30만 원, 관리비 3만 원이에요.";
  const fields = await interpret(message, [
    { field: "rent", value: "300만 원", quote: "보증금 300만 원" },
    { field: "fee", value: "30만 원", quote: "월세 30만 원" },
    { field: "deposit", value: "3만 원", quote: "관리비 3만 원" },
  ], "deposit");
  assert.deepEqual(fields, {});
  const matched = await interpret(message, [
    { field: "rent", value: "30만 원", quote: "월세 30만 원" },
    { field: "deposit", value: "300만 원", quote: "보증금 300만 원" },
    { field: "fee", value: "3만 원", quote: "관리비 3만 원" },
  ]);
  assert.deepEqual(matched, { rent: "30만 원", deposit: "300만 원", fee: "3만 원" });
  const clippedLabel = await interpret("월세 45만 원이에요.", [
    { field: "deposit", value: "45만 원", quote: "45만 원" },
  ], "deposit");
  assert.deepEqual(clippedLabel, {});
});

test("floor, area and housing type stay grounded in the host's words", async () => {
  const message = "아파트 12층이고 방 면적은 18평이에요.";
  const facts = [
    { field: "floor", value: "12층", quote: "12층" },
    { field: "area", value: "18평", quote: "18평" },
    { field: "homeType", value: "아파트", quote: "아파트" },
  ];
  assert.deepEqual(await interpret(message, facts), { floor: "12층", area: "18평", homeType: "아파트" });
  for (const clipped of [false, true]) {
    const fields = await interpret(message, [
      { field: "floor", value: "2층", quote: clipped ? "2층" : "12층" },
      { field: "area", value: "8평", quote: clipped ? "8평" : "18평" },
      { field: "homeType", value: "빌라", quote: "아파트" },
    ]);
    assert.ok(fields.floor === undefined || fields.floor === "12층");
    assert.ok(fields.area === undefined || fields.area === "18평");
    assert.ok(fields.homeType === undefined || fields.homeType === "아파트");
  }
});

test("focused short answers and spoken Korean money keep their original amount and field", async () => {
  const bare = await interpret("45만 원", [{ field: "rent", value: "450만 원", quote: "45만 원" }], "rent");
  assert.equal(bare.rent.replace(/\s/g, ""), "45만원");
  assert.deepEqual(Object.keys(bare), ["rent"]);
  const spoken = await interpret("월세 삼십오만원 정도 생각해요.", [
    { field: "rent", value: "350만 원", quote: "월세 삼십오만원" },
  ]);
  assert.match(spoken.rent.replace(/\s/g, ""), /^(?:삼십오만원|35만원|350000원)$/);
});

test("quota gates do not send user text upstream or consume additional reservations", async () => {
  const message = "빈 방 둘 있어요.";
  const calls = [];
  const worker = createRoomAssistant(async () => { calls.push("upstream"); return modelOutput([]); });
  const env = bindings(() => { calls.push("budget"); return permitted(); });
  env.ROOM_RATE.limit = async () => ({ success: false });
  assert.equal((await worker.fetch(post(message), env)).status, 429);
  assert.deepEqual(calls, []);
  const noKey = bindings(() => { calls.push("budget"); return permitted(); });
  delete noKey.OPENAI_API_KEY;
  assert.equal((await worker.fetch(post(message), noKey)).status, 503);
  assert.deepEqual(calls, []);
  for (const [status, error, expected] of [
    [429, "daily_limit", 429], [429, "monthly_budget", 429], [429, "free_credit_exhausted", 429],
    [503, "unavailable", 503], [200, "unexpected", 503],
  ]) {
    const denied = bindings(req => {
      calls.push(new URL(req.url).pathname);
      return Response.json({ error }, { status });
    });
    const response = await worker.fetch(post(message), denied);
    assert.equal(response.status, expected);
    if (expected === 429) assert.equal((await response.json()).error, error);
    assert.deepEqual(calls.splice(0), ["/reserve"]);
  }
});

test("only an exhausted provider balance blocks the same confirmed grant after its reservation", async () => {
  const message = "침실 둘 있어요.";
  for (const [mode, status, expectedBlock] of [
    ["insufficient_quota", 429, true], ["credit_balance_exhausted", 429, true],
    ["rate_limit_exceeded", 429, false], ["network", 503, false], ["malformed", 503, false], ["access", 503, false],
  ]) {
    const calls = [];
    let exhaustedGrant;
    const worker = createRoomAssistant(async () => {
      calls.push("upstream");
      if (mode === "network") throw Error("private provider detail");
      if (mode === "malformed") return new Response("private provider detail");
      return Response.json({ error: { code: mode, message: "private provider detail" } }, { status: mode === "access" ? 401 : 429 });
    });
    const env = bindings(req => {
      const path = new URL(req.url).pathname;
      calls.push(path);
      if (path === "/exhaust") exhaustedGrant = req;
      return permitted();
    });
    const response = await worker.fetch(post(message), env);
    assert.equal(response.status, status, mode);
    const body = await response.json();
    assert.doesNotMatch(JSON.stringify(body), /private provider detail|test-room-provider-key/);
    if (expectedBlock) {
      assert.equal(body.error, "free_credit_exhausted");
      assert.equal(exhaustedGrant?.method, "POST");
      for (const [header, value] of Object.entries(grantHeaders)) assert.equal(exhaustedGrant.headers.get(header), value);
    }
    assert.deepEqual(calls, expectedBlock ? ["/reserve", "upstream", "/exhaust"] : ["/reserve", "upstream"]);
  }
});

test("budget routes stay internal and reject direct reservations without a valid cost or POST", async () => {
  let internalCalls = 0;
  const env = bindings(() => { internalCalls++; return permitted(); });
  const worker = createRoomAssistant(async () => { internalCalls++; return modelOutput([]); });
  for (const path of ["/reserve", "/exhaust"]) {
    const response = await worker.fetch(new Request("https://example.test" + path, { method: "POST", headers: { Origin: origin } }), env);
    assert.equal(response.status, 404);
  }
  let writes = 0;
  const storage = { transaction: async work => work({ get: async () => undefined, put: async () => { writes++; } }) };
  const budget = new DailyBudget({ storage }, {
    OPENAI_ROOM_BUDGET_MICRO_USD: "100000", OPENAI_FREE_GRANT_MICRO_USD: "100000",
    OPENAI_FREE_GRANT_START: "2026-01-01T00:00:00Z", OPENAI_FREE_GRANT_END: "2027-01-01T00:00:00Z",
  });
  for (const [method, cost] of [["GET", "1000"], ["POST", null], ["POST", "0"], ["POST", "-1"], ["POST", "1.5"]]) {
    const headers = cost === null ? {} : { "x-reservation-micros": cost };
    const response = await budget.fetch(new Request("https://budget/reserve", { method, headers }));
    assert.ok(response.status >= 400, method + " " + cost);
  }
  assert.equal(internalCalls, 0);
  assert.equal(writes, 0);
});
