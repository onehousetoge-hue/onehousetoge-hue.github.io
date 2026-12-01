const events = new Map([
  ["start", "room_registration_start"],
  ["phone", "room_registration_phone"],
  ["phone_error_empty", "room_phone_error_empty"],
  ["phone_error_short", "room_phone_error_short"],
  ["phone_error_format", "room_phone_error_format"],
  ["review", "room_registration_review"],
]);

export function trackRegistrationProgress(form) {
  form.addEventListener("room-registration-progress", ({detail}) => {
    const eventName = events.get(detail?.stage);
    if (!eventName) return;
    try {
      const id = document.querySelector("script[data-analytics-id]")?.dataset.analyticsId;
      if (!/^G-[A-Z0-9]{6,20}$/.test(id || "") || typeof window.gtag !== "function") return;
      if (!window.hanjibungLeadVisit?.markRegistrationStage(detail.stage)) return;
      window.gtag("event", eventName, {send_to:id});
    } catch { /* Registration is usable when measurement is blocked. */ }
  });
}
