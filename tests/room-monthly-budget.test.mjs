import assert from "node:assert/strict";
import test from "node:test";
import { blockRoomFreeGrant, reserveRoomInference } from "../room-assistant/monthly-budget.mjs";

const config = {
  OPENAI_ROOM_BUDGET_MICRO_USD: "500", OPENAI_FREE_GRANT_MICRO_USD: "800",
  OPENAI_FREE_GRANT_START: "2026-11-20T00:00:00Z", OPENAI_FREE_GRANT_END: "2026-12-21T00:00:00Z",
};
const at = timestamp => () => Date.parse(timestamp);
const today = at("2026-11-29T06:00:00Z");

// Serialize and commit all staged writes just as a single Durable Object
// storage transaction does. A rejected transaction must leave no partial debit.
function store(seed = {}) {
  let records = new Map(Object.entries(seed)), queue = Promise.resolve();
  return {
    get: key => records.get(key),
    transaction(fn) {
      const pending = queue.then(async () => {
        const next = new Map(records);
        const result = await fn({ get: key => next.get(key), put: (key, value) => next.set(key, value) });
        records = next;
        return result;
      });
      queue = pending.catch(() => {});
      return pending;
    },
  };
}

test("unverified/zero/malformed grant and invalid or expired window block before any debit", async () => {
  const state = store();
  for (const key of Object.keys(config)) {
    const missing = { ...config };
    delete missing[key];
    assert.equal(await reserveRoomInference(state, missing, 50, today), "unavailable");
  }
  for (const value of ["0", "", "1e2", -1, 2.5, null, Infinity, "9007199254740992"]) {
    assert.equal(await reserveRoomInference(state, { ...config, OPENAI_FREE_GRANT_MICRO_USD: value }, 10, today), "unavailable");
    assert.equal(await reserveRoomInference(state, { ...config, OPENAI_ROOM_BUDGET_MICRO_USD: value }, 10, today), "unavailable");
  }
  for (const price of [0, NaN, -10, "50", 0.2]) {
    assert.equal(await reserveRoomInference(state, config, price, today), "unavailable");
  }
  for (const start of ["2026-11-01T12:00:00", "2026-02-30T00:00:00Z", config.OPENAI_FREE_GRANT_END]) {
    assert.equal(await reserveRoomInference(state, { ...config, OPENAI_FREE_GRANT_START: start }, 10, today), "unavailable");
  }
  for (const time of ["2026-11-19T23:59:59.999Z", config.OPENAI_FREE_GRANT_END, "2027-01-01T00:00:00Z"]) {
    assert.equal(await reserveRoomInference(state, config, 10, at(time)), "unavailable");
  }
  assert.equal(state.get("usage"), undefined);
  assert.equal(await reserveRoomInference(state, config, 10, at(config.OPENAI_FREE_GRANT_START)), "allowed");
});

test("concurrent worst-case reservations enforce the monthly cap, survive restart and retain failed calls", async () => {
  const state = store();
  const results = await Promise.all(Array.from({ length: 32 }, () => reserveRoomInference(state, config, 100, today)));
  assert.equal(results.filter(result => result === "allowed").length, 5);
  assert.equal(results.filter(result => result === "monthly_budget").length, 27);
  assert.deepEqual(state.get("usage"), { day: "2026-11-29", count: 5 });
  const restored = store({ usage: state.get("usage"), "openai-room-budget-v1": state.get("openai-room-budget-v1") });
  assert.equal(await reserveRoomInference(restored, config, 1, at("2026-11-30T00:00:00Z")), "monthly_budget");
  const december = at("2026-12-01T00:00:00Z");
  assert.equal(await reserveRoomInference(restored, config, 300, december), "allowed");
  assert.equal(await reserveRoomInference(restored, config, 1, december), "free_credit_exhausted");
  assert.equal(await reserveRoomInference(restored, { ...config, OPENAI_FREE_GRANT_MICRO_USD: "2000" }, 1, december), "free_credit_exhausted");
});

test("only a verified nonoverlapping grant renews credit and the monthly cap survives grant changes", async () => {
  const state = store();
  const first = { ...config, OPENAI_FREE_GRANT_END: "2026-11-28T00:00:00Z", OPENAI_FREE_GRANT_MICRO_USD: "300" };
  assert.equal(await reserveRoomInference(state, first, 300, at("2026-11-27T00:00:00Z")), "allowed");
  assert.equal(await reserveRoomInference(state, config, 1, today), "unavailable");
  const second = { ...config, OPENAI_FREE_GRANT_START: first.OPENAI_FREE_GRANT_END };
  assert.equal(await reserveRoomInference(state, second, 200, today), "allowed");
  assert.equal(await reserveRoomInference(state, second, 1, today), "monthly_budget");
  assert.equal(await reserveRoomInference(state, first, 1, at("2026-11-26T00:00:00Z")), "unavailable");
  assert.equal(await reserveRoomInference(state, second, 500, at("2026-12-01T00:00:00Z")), "allowed");
  assert.equal(await reserveRoomInference(state, second, 1, at("2026-12-22T00:00:00Z")), "unavailable");
});

test("the existing 120/day quota is preserved across code migration and rolls over at UTC midnight", async () => {
  const state = store({ usage: { day: "2026-11-29", count: 119 } });
  assert.equal(await reserveRoomInference(state, config, 1, today), "allowed");
  assert.equal(await reserveRoomInference(state, config, 1, today), "daily_limit");
  assert.equal(await reserveRoomInference(state, config, 1, at("2026-11-30T00:00:00Z")), "allowed");
  assert.deepEqual(state.get("usage"), { day: "2026-11-30", count: 1 });
  assert.equal(await reserveRoomInference(store({ usage: { day: "2026-11-29", count: -1 } }), config, 1, today), "unavailable");
  assert.equal(await reserveRoomInference(store({ "openai-room-budget-v1": {} }), config, 1, today), "unavailable");
  assert.equal(await reserveRoomInference({ transaction: () => Promise.reject(Error("storage unavailable")) }, config, 1, today), "unavailable");
});

test("an oversized monthly setting still allows only five dollars across separate grants in one UTC month", async () => {
  const state = store();
  const first = { ...config, OPENAI_ROOM_BUDGET_MICRO_USD: "9000000", OPENAI_FREE_GRANT_MICRO_USD: "3000000",
    OPENAI_FREE_GRANT_END: "2026-11-28T00:00:00Z" };
  const second = { ...first, OPENAI_FREE_GRANT_START: first.OPENAI_FREE_GRANT_END, OPENAI_FREE_GRANT_END: config.OPENAI_FREE_GRANT_END };
  assert.equal(await reserveRoomInference(state, first, 3_000_000, at(first.OPENAI_FREE_GRANT_START)), "allowed");
  assert.equal(await reserveRoomInference(state, second, 2_000_000, today), "allowed");
  assert.equal(await reserveRoomInference(state, second, 1, today), "monthly_budget");
  assert.equal(await reserveRoomInference(state, second, 1_000_000, at("2026-12-01T00:00:00Z")), "allowed");
});

test("an oversized grant setting still allows only five dollars across two separate UTC months", async () => {
  const state = store();
  const first = { ...config, OPENAI_ROOM_BUDGET_MICRO_USD: "3000000", OPENAI_FREE_GRANT_MICRO_USD: "9000000" };
  const december = at("2026-12-01T00:00:00Z");
  assert.equal(await reserveRoomInference(state, first, 3_000_000, today), "allowed");
  assert.equal(await reserveRoomInference(state, first, 2_000_000, december), "allowed");
  assert.equal(await reserveRoomInference(state, first, 1, december), "free_credit_exhausted");
  const second = { ...first, OPENAI_FREE_GRANT_START: first.OPENAI_FREE_GRANT_END, OPENAI_FREE_GRANT_END: "2027-01-21T00:00:00Z" };
  assert.equal(await reserveRoomInference(state, second, 1_000_000, at(second.OPENAI_FREE_GRANT_START)), "allowed");
});

test("upstream credit exhaustion blocks the reserved grant without consuming more daily or monthly allowance", async () => {
  const state = store();
  assert.equal(await blockRoomFreeGrant(state, config), false);
  assert.equal(await reserveRoomInference(state, config, 100, today), "allowed");
  const decisions = await Promise.all([
    blockRoomFreeGrant(state, config), blockRoomFreeGrant(state, config),
    reserveRoomInference(state, config, 100, today),
    reserveRoomInference(state, config, 100, at("2026-12-01T01:00:00Z")),
  ]);
  assert.deepEqual(decisions, [true, true, "free_credit_exhausted", "free_credit_exhausted"]);
  assert.equal(state.get("usage").count, 1);
  const stored = state.get("openai-room-budget-v1");
  assert.equal(stored.grantSpent, 100);
  assert.equal(stored.monthSpent, 100);
  const restored = store({ usage: state.get("usage"), "openai-room-budget-v1": stored });
  assert.equal(await reserveRoomInference(restored, config, 100, today), "free_credit_exhausted");
});

test("a late upstream exhaustion reply cannot block a verified successor, in either transaction order", async () => {
  const next = { ...config, OPENAI_FREE_GRANT_START: config.OPENAI_FREE_GRANT_END, OPENAI_FREE_GRANT_END: "2027-01-21T00:00:00Z" };
  const nextTime = at(next.OPENAI_FREE_GRANT_START);
  for (const late of [false, true]) {
    const state = store();
    assert.equal(await reserveRoomInference(state, config, 100, today), "allowed");
    if (!late) assert.equal(await blockRoomFreeGrant(state, config), true);
    assert.equal(await reserveRoomInference(state, next, 100, nextTime), "allowed");
    assert.equal(await blockRoomFreeGrant(state, config), false);
    assert.equal(await blockRoomFreeGrant(state, { ...config, OPENAI_FREE_GRANT_END: next.OPENAI_FREE_GRANT_END }), false);
    assert.equal(await blockRoomFreeGrant(state, {}), false);
    assert.equal(await reserveRoomInference(state, next, 100, nextTime), "allowed");
  }
});
