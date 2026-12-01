import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export function assetText(file) {
  return readFileSync(new URL(`../assets/${file}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
}
function assetUrl(file, bytes = assetText(file)) {
  return `/assets/${file}?v=${createHash("sha256").update(bytes).digest("hex").slice(0, 12)}`;
}

// Build-time content versions: browsers fetch changed assets after deployment.
// Run the short assignment code as the heading is parsed so it applies before paint.
export const headlineExperiment = `<script>${assetText("headline-experiment.js").trim()}</script>`;
export const stylesheetUrl = assetUrl("site.css");
export const scriptUrl = assetUrl("site.js");
export const analyticsScriptUrl = assetUrl("analytics.js");
export const callbackSource = versionImport(assetText("callback.js"), "inquiry.js");
export const callbackScriptUrl = assetUrl("callback.js", callbackSource);
export const roomCheckStylesheetUrl = assetUrl("room-check.css");
export const rentFaqSearchUrl = assetUrl("rent-faq-search.js");
export const legacyEntryScript = `<script data-legacy-entry>${assetText("room-check.js").trim()}</script>`;
export const incomeCalculatorStylesheetUrl = assetUrl("income-calculator.css");
export const incomeCalculatorScriptUrl = assetUrl("income-calculator.js");
export const diagnosisPrefillScriptUrl = assetUrl("diagnosis-prefill.js");

export const reservationStylesheetUrl = assetUrl("reservation.css");
export const reservationScriptUrl = assetUrl("reservation.js");

export const aboutStylesheetUrl = assetUrl("about.css");
export const hostGuideStylesheetUrl = assetUrl("host-guide.css");
export const serviceStylesheetUrl = assetUrl("service-pages.css");
function versionImport(source, file, content = assetText(file)) {
  return source.replace(JSON.stringify("./" + file), JSON.stringify(assetUrl(file, content).replace("/assets/", "./")));
}
export const registrationToolsSource = versionImport(assetText("room-registration-tools.js"), "room-description.js");
export const registrationToolsStylesheetUrl = assetUrl("room-registration-tools.css");
const roomRegistrationImports = ["inquiry.js", "room-contact.js", "room-registration-progress.js", "room-description.js"];
export const registrationSource = roomRegistrationImports.reduce((source, file) => versionImport(source, file), assetText("room-registration.js"))
  .replace('"./room-registration-tools.js"', JSON.stringify(assetUrl("room-registration-tools.js", registrationToolsSource).replace("/assets/", "./")))
  .replace('"./callback.js"', JSON.stringify(callbackScriptUrl.replace("/assets/", "./")));
export const registrationScriptUrl = assetUrl("room-registration.js", registrationSource);
export const registrationStylesheetUrl = assetUrl("room-registration.css");
