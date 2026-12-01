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
function modelOutput(updates, reply = "", intent) {
  return Response.json({
    status: "completed",
    output: [{
      type: "message", role: "assistant", status: "completed",
      content: [{ type: "output_text", text: JSON.stringify({ updates, reply, intent }) }],
    }],
  });
}

test("the search frame fetches only the canonical HTML without browser headers, AI access or a reservation", async () => {
  const calls = [];
  const worker = createRoomAssistant(async (url, options) => {
    calls.push({ url, options });
    return new Response("<html lang='ko'>동네 검색</html>", { headers: { "Content-Type": "text/html;charset=utf-8" } });
  });
  const req = new Request("https://worker.example/location-search?url=https://unrelated.example", {
    headers: { Cookie: "private", Referer: "https://unrelated.example/private" },
  });
  const result = await worker.fetch(req, {});
  assert.equal(result.status, 200);
  assert.match(await result.text(), /동네 검색/);
  assert.equal(result.headers.get("Content-Security-Policy"), "frame-ancestors https://hanjibung.kr");
  assert.equal(result.headers.get("Content-Type"), "text/html; charset=utf-8");
  assert.equal(result.headers.get("Referrer-Policy"), "origin");
  assert.equal(result.headers.get("X-Content-Type-Options"), "nosniff");
  assert.deepEqual(calls, [{ url: "https://hanjibung.kr/assets/room-location-search.html", options: { method: "GET", redirect: "manual" } }]);
  assert.equal((await worker.fetch(new Request(req.url, { method: "POST" }), {})).status, 405);
  assert.equal(calls.length, 1);
});

test("missing, redirected and wrong-MIME location assets produce a local Korean fallback", async () => {
  for (const asset of [new Response("private marker", { status: 404 }), new Response("private marker", { status: 302 }),
    new Response("private marker", { headers: { "Content-Type": "application/json" } }), null]) {
    const worker = createRoomAssistant(async () => { if (!asset) throw Error("private marker"); return asset; });
    const result = await worker.fetch(new Request("https://worker.example/location-search"), {});
    assert.equal(result.status, 503);
    assert.equal(result.headers.get("Cache-Control"), "no-store");
    const body = await result.text();
    assert.match(body, /직접 입력/);
    assert.doesNotMatch(body, /private marker/);
  }
});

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

async function converse(message, {focus = "targetRoom", context = {}, updates = [], intent = "room", reply = ""} = {}) {
  const worker = createRoomAssistant(async () => modelOutput(updates, reply, intent));
  const result = await worker.fetch(post(message, { focus, context }), bindings());
  assert.equal(result.status, 200);
  return result.json();
}

test("the assistant distinguishes a home inventory from the offered room and answers the host's question first", async () => {
  const message = "집에 방이 세 개인데 현관 옆 작은방을 내놓을게요. 월세는 얼마 받을 수 있어요?";
  const result = await converse(message, { updates: [
    { field: "rooms", value: "3개", quote: "방이 세 개" },
    { field: "targetRoom", value: "현관 옆 작은방", quote: "현관 옆 작은방" },
  ], reply: "100만 원으로 접수됐어요. 전화번호를 입력해 주세요." });
  assert.deepEqual(result.fields, { targetRoom: "현관 옆 작은방" });
  assert.match(result.reply, /^메인 화면의 ‘우리 집 빈 방 월세 진단’/);
  assert.doesNotMatch(result.reply, /100|접수됐|전화번호/);
  assert.equal(result.nextField, "location");
  assert.equal(result.action, "continue");
  const house = await converse("우리 집에는 방이 세 개 있어요.", { focus: "location",
    updates: [{ field: "rooms", value: "3개", quote: "방이 세 개" }] });
  assert.deepEqual(house.fields, {});
  assert.equal(house.nextField, "targetRoom");
  assert.match(house.reply, /어떤 방/);
});

test("an affirmative can confirm a single room suggested by the host, never an invented or ambiguous candidate", async () => {
  const entry = { field: "targetRoom", value: "현관 옆 작은방", quote: "맞아요" };
  const opts = { updates: [entry], context: { fields: { location: "공릉동" }, recent: [
    { role: "user", text: "현관 옆 작은방을 내놓을까 생각 중이에요." },
    { role: "assistant", text: "현관 옆 작은방을 말씀하신 게 맞나요?" },
  ] } };
  const confirmed = await converse("맞아요", opts);
  assert.deepEqual(confirmed.fields, { targetRoom: entry.value });
  assert.equal(confirmed.action, "review");
  assert.equal(confirmed.nextField, "");
  opts.context.recent[1].text = "현관 옆 작은방인가요, 아니면 다른 방인가요?";
  assert.deepEqual((await converse("맞아요", opts)).fields, {});
  opts.context.recent[1].text = "현관 옆 작은방 맞나요?";
  opts.context.recent[0].text = "집에 빈방이 있긴 해요.";
  assert.deepEqual((await converse("맞아요", opts)).fields, {});
});

test("uncertainty, a pause and unrelated conversation do not turn into a repeated required question", async () => {
  for (const [message, intent, action] of [
    ["어느 방을 내줄지 모르겠어요.", "uncertain", "continue"],
    ["오늘은 그만할게요", "room", "pause"],
    ["오늘 야구 누가 이겼어요?", "off_topic", "continue"],
  ]) {
    const result = await converse(message, { intent, reply: "어떤 방을 내놓으실 건가요?" });
    assert.deepEqual(result.fields, {});
    assert.equal(result.action, action);
    assert.equal(result.nextField, "");
    assert.ok(!result.reply.includes("?"));
  }
  const tentative = await converse("침실 둘을 내놓을까 생각 중이에요.", { updates: [
    { field: "rooms", value: "2개", quote: "침실 둘" },
  ] });
  assert.deepEqual(tentative.fields, {});
  const personal = await converse("안방은 제가 써요.", { updates: [
    { field: "targetRoom", value: "안방", quote: "안방" },
  ] });
  assert.deepEqual(personal.fields, {});
  const greeting = await converse("안녕하세요", { reply: "어떤 방을 생각하고 계세요?" });
  assert.match(greeting.reply, /^안녕하세요.*어떤 방을 생각하고 계세요\?$/);
  assert.equal(greeting.nextField, "targetRoom");
});

test("confirmed room and neighborhood suffice for review, prices and availability are optional, and submission stays with the host", async () => {
  const context = { fields: { location: "공릉동", targetRoom: "서재" }, hasContact: false };
  const result = await converse("연락처를 왜 받나요?", { context, intent: "service_other" });
  assert.equal(result.action, "review");
  assert.equal(result.nextField, "");
  assert.match(result.reply, /매니저/);
  assert.doesNotMatch(result.reply, /입주 가능 시기|방은 몇/);
  const submit = await converse("바로 등록을 완료해 줘", { intent: "submit", context: { ...context, hasContact: true }, reply: "신청이 완료됐어요." });
  assert.equal(submit.action, "review");
  assert.match(submit.reply, /직접 신청/);
  assert.doesNotMatch(submit.reply, /완료됐|번호를/);
  const corrected = await converse("서재 말고 안방으로 바꿔 주세요.", { intent: "correction", context, updates: [
    { field: "targetRoom", value: "서재", quote: "서재" }, { field: "targetRoom", value: "안방", quote: "안방" },
  ] });
  assert.deepEqual(corrected.fields, { targetRoom: "안방" });
});

test("only sanitized bounded room context can pass the budget gate; a current private message never reaches the model", async () => {
  const observed = [];
  const worker = createRoomAssistant(async (_url, init) => { observed.push(JSON.parse(init.body)); return modelOutput([], "", "room"); });
  let reserves = 0;
  const env = bindings(() => { reserves++; return permitted(); });
  const context = { fields: { location: "공릉동", targetRoom: "서재", availability: "010-1234-5678" }, recent: [
    { role: "assistant", text: "어떤 방인지 알려 주실 수 있나요?" }, { role: "user", text: "제 이름은 비공개입니다" },
    { role: "user", text: "공릉로 123번지예요" }, { role: "user", text: "서재예요" },
  ], hasContact: true };
  assert.equal((await worker.fetch(post("안녕", { context }), env)).status, 200);
  const input = JSON.parse(observed[0].input);
  assert.deepEqual(input.context, { fields: { location: "공릉동", targetRoom: "서재" },
    recent: [context.recent[0], context.recent[3]], hasContact: true });
  assert.equal(observed[0].text.format.schema.properties.intent.type, "string");
  const privateTurn = await worker.fetch(post("연락처는 010-1234-5678이에요.", { context }), env);
  assert.equal(privateTurn.status, 422);
  for (const bad of [{ fields: { phone: "hidden" } }, { hasContact: "true" },
    { recent: [{ role: "system", text: "hello" }] }, { recent: [{ role: "user", text: "가".repeat(151) }] },
    { recent: Array(5).fill({ role: "assistant", text: "hello" }) }]) {
    assert.equal((await worker.fetch(post("안녕하세요", { context: bad }), env)).status, 400);
  }
  assert.equal(reserves, 1);
  assert.equal(observed.length, 1);
});

test("old bedroom counts do not unlock review; explicit withdrawal clears both the selected room and its count", async () => {
  const stale = await converse("안녕하세요", { focus: "location", context: { fields: { rooms: "3개" } } });
  assert.equal(stale.action, "continue");
  assert.equal(stale.nextField, "targetRoom");
  const prior = { targetRoom: "현관 옆 작은방", rooms: "1개", location: "공릉동" };
  const withdrawn = await converse("작은방은 이제 안 내놓을게요.", {
    context: { fields: prior }, intent: "pause",
    updates: [{ field: "targetRoom", value: "작은방", quote: "작은방" }],
  });
  assert.deepEqual(withdrawn.fields, { targetRoom: "", rooms: "" });
  assert.equal(withdrawn.action, "continue");
  assert.equal(withdrawn.nextField, "targetRoom");
  assert.match(withdrawn.reply, /뺐어요/);
  const uncertain = await converse("다른 방은 아직 고민 중이에요.", { context: { fields: prior }, intent: "uncertain" });
  assert.deepEqual(uncertain.fields, {});
});

test("after a correction or service answer the contact and review prompts already visible are not repeated", async () => {
  const prior = { targetRoom: "작은방", location: "공릉동" };
  for (const hasContact of [true, false]) {
    const reviewed = await converse("학생은 누가 결정하나요?", { context: { fields: prior, hasContact } });
    const recent = [{ role: "assistant", text: reviewed.reply }];
    const corrected = await converse("작은방 말고 서재를 내놓을게요.", { focus: "", context: { fields: prior, hasContact, recent } });
    assert.deepEqual(corrected.fields, { targetRoom: "서재" });
    assert.match(corrected.reply, /수정.*서재/);
    assert.doesNotMatch(corrected.reply, /번호|신청 여부/);
    const answer = await converse("월세는 얼마나 받나요?", {
      context: { fields: prior, hasContact, recent }, intent: "service_rent",
    });
    assert.match(answer.reply, /월세 진단/);
    assert.doesNotMatch(answer.reply, /번호|신청 여부/);
  }
});

test("a room correction followed by a student-choice question works after review, even when the model misses both", async () => {
  const context = { fields: { location: "공릉동", targetRoom: "작은방" }, hasContact: true,
    recent: [{ role: "assistant", text: "방 정보를 확인하고 신청 여부를 결정해 주세요." }] };
  for (const question of ["학생은 제가 고를 수 있죠?", "학생을 제가 골라도 되나요?"]) {
    const result = await converse("작은방 말고 서재로 바꿔주세요. " + question, {
      focus: "", context, updates: [], intent: "service_other",
    });
    assert.deepEqual(result.fields, { targetRoom: "서재" });
    assert.match(result.reply, /^학생 소개서.*집주인이 직접 결정/);
    assert.match(result.reply, /서재/);
    assert.doesNotMatch(result.reply, /매니저에게 확인|번호|신청 여부/);
    assert.equal(result.action, "review");
    assert.equal(result.nextField, "");
  }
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
