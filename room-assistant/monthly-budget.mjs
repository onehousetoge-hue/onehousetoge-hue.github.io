// All amounts are whole micro-US dollars. The Worker supplies the worst-case
// price of one call for its pinned model and token limits, before contacting it.
const ledgerKey = "openai-room-budget-v1";
const dailyLimit = 120;
const fiveDollarsInMicros = 5_000_000;
const nonnegativeInteger = value => Number.isSafeInteger(value) && value >= 0;

function cappedAllowance(value) {
  if (typeof value === "string" && /^\d+$/.test(value)) value = Number(value);
  return nonnegativeInteger(value) ? Math.min(value, fiveDollarsInMicros) : undefined;
}

function utcInstant(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return undefined;
  const millis = Date.parse(value);
  if (!Number.isFinite(millis)) return undefined;
  const canonical = value.includes(".") ? value : value.replace("Z", ".000Z");
  return new Date(millis).toISOString() === canonical ? millis : undefined;
}

function validLedger(ledger) {
  return ledger && Number.isSafeInteger(ledger.start) && Number.isSafeInteger(ledger.end) && ledger.start < ledger.end &&
    nonnegativeInteger(ledger.grantCap) && nonnegativeInteger(ledger.grantSpent) && ledger.grantSpent <= ledger.grantCap &&
    (ledger.grantBlocked === undefined || typeof ledger.grantBlocked === "boolean") &&
    /^\d{4}-(?:0[1-9]|1[0-2])$/.test(ledger.month) && nonnegativeInteger(ledger.monthSpent);
}

// Use the existing global DailyBudget object's storage. A confirmed, dedicated
// free grant is required; no clock rollover creates a new grant. A timeout or
// failed inference keeps its reservation because the upstream may still bill it.
export async function reserveRoomInference(storage, env, maxRequestCostMicroUsd, now = Date.now) {
  const monthCap = cappedAllowance(env?.OPENAI_ROOM_BUDGET_MICRO_USD);
  const grantCap = cappedAllowance(env?.OPENAI_FREE_GRANT_MICRO_USD);
  const start = utcInstant(env?.OPENAI_FREE_GRANT_START);
  const end = utcInstant(env?.OPENAI_FREE_GRANT_END);
  if (!monthCap || !grantCap || start === undefined || end === undefined || start >= end ||
      !nonnegativeInteger(maxRequestCostMicroUsd) || maxRequestCostMicroUsd === 0) return "unavailable";

  try {
    return await storage.transaction(async tx => {
      const daily = await tx.get("usage");
      const prior = await tx.get(ledgerKey);
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < start || timestamp >= end) return "unavailable";
      const day = new Date(timestamp).toISOString().slice(0, 10);
      const month = day.slice(0, 7);
      if (daily !== undefined && (!daily || !/^\d{4}-\d{2}-\d{2}$/.test(daily.day) ||
          daily.day > day || !nonnegativeInteger(daily.count))) return "unavailable";
      if (prior !== undefined && (!validLedger(prior) || prior.month > month || !daily)) return "unavailable";

      const dayCount = daily?.day === day ? daily.count : 0;
      const sameGrant = prior?.start === start && prior?.end === end;
      // Moving a date or replaying an overlapping window must not erase spending.
      if (prior && !sameGrant && start < prior.end) return "unavailable";
      const effectiveGrantCap = sameGrant ? Math.min(prior.grantCap, grantCap) : grantCap;
      const grantSpent = sameGrant ? prior.grantSpent : 0;
      const monthSpent = prior?.month === month ? prior.monthSpent : 0;
      if ((sameGrant && prior.grantBlocked) || maxRequestCostMicroUsd > effectiveGrantCap - grantSpent) return "free_credit_exhausted";
      if (maxRequestCostMicroUsd > monthCap - monthSpent) return "monthly_budget";
      if (dayCount >= dailyLimit) return "daily_limit";
      await tx.put("usage", { day, count: dayCount + 1 });
      await tx.put(ledgerKey, {
        start, end, grantCap: effectiveGrantCap, grantSpent: grantSpent + maxRequestCostMicroUsd,
        month, monthSpent: monthSpent + maxRequestCostMicroUsd,
      });
      return "allowed";
    });
  } catch {
    return "unavailable";
  }
}

// Use the grant dates from the reservation that produced the upstream error.
// Read the persisted identity even after UTC rollover or a configuration change.
export async function blockRoomFreeGrant(storage, grant) {
  const start = utcInstant(grant?.OPENAI_FREE_GRANT_START);
  const end = utcInstant(grant?.OPENAI_FREE_GRANT_END);
  if (start === undefined || end === undefined || start >= end) return false;
  return storage.transaction(async tx => {
    const prior = await tx.get(ledgerKey);
    if (!validLedger(prior) || prior.start !== start || prior.end !== end) return false;
    if (!prior.grantBlocked) await tx.put(ledgerKey, { ...prior, grantBlocked: true });
    return true;
  });
}
