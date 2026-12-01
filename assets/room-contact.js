// Both mobile and landline numbers are callback destinations. The final
// submission still uses the original domestic digits-only contact contract.
export function parseContactPhone(value) {
  const raw = String(value ?? "").normalize("NFKC").trim();
  if (!raw) return {digits:"", error:"empty"};
  const digits = raw.replace(/^\+82[.\s-]*(?:\(0\)[.\s-]*|0)?/, "0").replace(/[\s().-]/g, "");
  if (!/^0\d*$/.test(digits)) return {digits:"", error:"format"};
  const seoul = digits.startsWith("02");
  const fixedLength = /^(010|070)/.test(digits);
  const min = seoul ? 9 : fixedLength ? 11 : 10;
  const max = seoul ? 10 : 11;
  if (digits.length < min) return {digits:"", error:"short"};
  if (digits.length > max || digits.startsWith("00")) return {digits:"", error:"format"};
  return {digits, error:""};
}

export function formatContactPhone(value) {
  const {digits} = parseContactPhone(value);
  if (!digits) return String(value ?? "");
  const prefixLength = digits.startsWith("02") ? 2 : 3;
  return [digits.slice(0, prefixLength), digits.slice(prefixLength, -4), digits.slice(-4)].join("-");
}
