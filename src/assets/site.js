(() => {
  "use strict";

  // Keep the first landing in this tab. A fresh external arrival or tagged
  // campaign starts a new visit. Only public route labels leave the browser.
  const key = "hanjibung.lead-visit.v1";
  const idleLimit = 30 * 60 * 1000;
  const publicPaths = ["/", "/about/", "/how-it-works/", "/consultation/", "/reservation/", "/rooms/register/", "/reservation/privacy/"];
  const current = new URL(location.href);
  const route = publicPaths.includes(current.pathname) ? current.pathname : "";
  const preview = /^[ABC]$/.test(current.searchParams.get("headline_preview") || "");
  function campaignValue(name) {
    const value = (current.searchParams.get(name) || "").trim();
    return value.length <= 100 && !/^[=+@-]|[\u0000-\u001f<>@]|01[016789][ -]?\d{3,4}[ -]?\d{4}|\d{6}[- ]?[1-8]\d{6}/.test(value) ? value : "";
  }
  function visitReferrer() {
    let ref;
    try { ref = new URL(document.referrer); } catch { /* Direct visit. */ }
    const bridgeKey = "hanjibung.redirect-referrer.v1";
    try {
      const saved = window.sessionStorage.getItem(bridgeKey);
      if (saved) {
        window.sessionStorage.removeItem(bridgeKey);
        const handoff = JSON.parse(saved), age = Date.now() - handoff.at;
        if ((!ref || ref.origin === current.origin) && handoff.path === route && age >= 0 && age < 60000) {
          ref = new URL(handoff.origin);
        }
      }
    } catch { /* Fall back to the navigation's referrer. */ }
    return ref && ["https:", "http:"].includes(ref.protocol) ? ref : null;
  }
  if (route && !preview && !window.hanjibungRedirecting) {
    const referrer = visitReferrer();
    window.hanjibungReferrerOrigin = referrer?.origin || "";
    const hostname = referrer && referrer.origin !== current.origin && !["hanjibung.kr", "www.hanjibung.kr"].includes(referrer.hostname)
      ? referrer.hostname.slice(0, 180) : "";
    const campaign = Object.fromEntries(["source", "medium", "campaign", "id", "content", "term"]
      .map((name) => [name, campaignValue("utm_" + name)]));
    const tagged = Object.values(campaign).some(Boolean);
    const googleAd = ["gclid","gbraid","wbraid","dclid"].some((name) => current.searchParams.has(name));
    let visit;
    try { visit = JSON.parse(window.sessionStorage.getItem(key)); } catch { /* Memory-only visit. */ }
    const now = Date.now();
    const timedOut = () => !visit || Date.now() - visit.touched >= idleLimit;
    function newVisit() {
      return { landing: route, referrer: hostname, variant: "", ...campaign,
        source: campaign.source || (googleAd ? "google" : hostname || (tagged ? "(not set)" : "(direct)")),
        medium: campaign.medium || (googleAd ? "cpc" : hostname ? "referral" : (tagged ? "(not set)" : "(none)")), touched: now };
    }
    // A reload or back navigation retains the original visit, including on a tagged landing.
    const nav = window.performance?.getEntriesByType?.("navigation")[0]?.type;
    if (timedOut() || (!["reload", "back_forward"].includes(nav) && (tagged || hostname || googleAd))) visit = newVisit();
    function persist() {
      visit.touched = Date.now();
      try { window.sessionStorage.setItem(key, JSON.stringify(visit)); } catch { /* Still works on this page. */ }
    }
    persist();
    window.hanjibungLeadVisit = {
      markRegistrationStage(stage) {
        if (route !== "/rooms/register/" || !["start", "phone", "review", "phone_error_empty", "phone_error_short", "phone_error_format"].includes(stage)) return false;
        if (timedOut()) visit = newVisit();
        const seen = Array.isArray(visit.registrationStages) ? visit.registrationStages : [];
        const first = !seen.includes(stage);
        if (first) visit.registrationStages = [...seen, stage];
        persist();
        return first;
      },
      expose(variant) {
        if (route === "/" && /^[ABC]$/.test(variant)) {
          if (timedOut()) visit = newVisit();
          visit.variant = variant; persist();
        }
      },
      snapshot() {
        if (timedOut()) visit = newVisit();
        persist();
        const { touched, registrationStages, ...record } = visit;
        return { ...record, conversion: route };
      },
    };
  }

  const menu = document.querySelector?.(".public-menu-small");
  if (menu) {
    document.addEventListener("keydown", (event) => {
      if (menu.open && event.key === "Escape") {
        menu.open = false;
        menu.querySelector("summary").focus();
      }
    });
    document.addEventListener("click", (event) => {
      if (menu.open && !menu.contains(event.target)) menu.open = false;
    });
  }

  // Keep reading-position jumps usable under the sticky header, including with a keyboard.
  document.querySelectorAll('a[href^="#"]').forEach((link) => {
    link.addEventListener("click", () => {
      const target = document.getElementById(decodeURIComponent(link.hash.slice(1)));
      if (!target) return;
      if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
    });
  });
})();
