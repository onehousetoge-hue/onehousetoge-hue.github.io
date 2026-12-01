import { offlineRoomTurn, requiredFields, roomChatPrivate, roomFields, splitRoomPrivateInput, visitAddressError } from "./room-description.js?v=8e83558a0559";
import { callbackAttempt, callbackPayload, submitCallback } from "./callback.js?v=59a081dd7c10";
import { validateInquiryInput } from "./inquiry.js?v=4c458da5dead";
import { mountRoomTools } from "./room-registration-tools.js?v=5ee64f794597";
import { formatContactPhone, parseContactPhone } from "./room-contact.js?v=6c91ed893c3b";
import { trackRegistrationProgress } from "./room-registration-progress.js?v=573565f98348";

const draftKey = "hanjibung.room-draft.v1";
const draftAge = 7 * 24 * 60 * 60 * 1000;
const photoLimit = 44000;
const prompts = { location: "어느 동네에 있는 방인가요? 동네나 가까운 역 이름이면 돼요.", targetRoom: "그 집에서 학생에게 내놓으실 방은 어디인가요?" };
const unknown = /^(?:아직\s*)?(?:미정|모르겠어요|(?:잘\s*)?몰라요|고민\s*중|나중에)(?:예요|이에요)?[.! ]*$/;
function fieldError(key, value) {
  if (requiredFields.includes(key) && (!value || unknown.test(value))) return "어느 곳인지 알아볼 수 있게 적어 주세요.";
  if (roomChatPrivate(value)) return "방 정보에는 동네나 방 조건만 적어주세요.";
  if (key === "rooms" && value && !/^(?:[1-9]|10)\s*(?:개|칸)?(?:\s*이상)?$/.test(value)) return "내놓을 방 개수를 1~10개 사이로 적어주세요.";
  return "";
}
function localAnswer(text) {
  if (/학생|입주자|누가.*결정/.test(text) && /고르|고를|골라|결정|선택|소개서|선발/.test(text)) return "학생 소개서를 받아본 뒤, 함께 지낼지는 직접 결정하세요.";
  if (/왜|이유|어디에|용도/.test(text) && /번호|연락|전화/.test(text)) return "매니저가 방 등록을 확인하고 연락드릴 때 사용해요.";
  if (/사진/.test(text) && /필수|나중|없|꼭|해야/.test(text)) return "사진은 선택 사항이에요. 나중에 매니저에게 전달하셔도 돼요.";
  if (/주소|위치|동네/.test(text) && /왜|어디까지|꼭|어디에|자세히/.test(text)) return "집이 있는 지역을 알아볼 수 있도록 동네나 가까운 역 이름만 적어주시면 돼요.";
  if (/월세|얼마/.test(text) && /얼마|어떻게|진단/.test(text)) return "예상 월세는 한지붕의 ‘우리 집 빈 방 월세 진단’에서 확인할 수 있어요.";
  if (/^(?:안녕(?:하세요)?|반가워요)[.! ]*$/.test(text)) return "안녕하세요. 방에 대해 편하게 이야기하거나 궁금한 점을 물어보세요.";
  return "";
}
export async function smallPhoto(file) {
  if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size > 15 * 1024 * 1024) throw Error("15MB 이하의 JPG, PNG, WebP 사진을 골라 주세요.");
  const url = URL.createObjectURL(file);
  try {
    const picture = new Image();
    picture.src = url;
    try { await picture.decode(); } catch { throw Error("사진을 읽지 못했어요. 다른 사진을 골라 주세요."); }
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { alpha: false });
    for (const longest of [960, 750, 590, 440, 320]) {
      const scale = Math.min(1, longest / Math.max(picture.naturalWidth, picture.naturalHeight));
      canvas.width = Math.max(1, Math.round(picture.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(picture.naturalHeight * scale));
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const jpeg = canvas.toDataURL("image/jpeg", .72);
      if (jpeg.startsWith("data:image/jpeg;base64,") && jpeg.length <= photoLimit) return jpeg;
    }
    throw Error("사진을 줄이지 못했어요. 다른 사진을 골라 주세요.");
  } finally { URL.revokeObjectURL(url); }
}

function init(form) {
  trackRegistrationProgress(form);
  const find = selector => form.querySelector(selector);
  const input = name => form.elements.namedItem(name);
  const entries = Object.entries(roomFields);
  const editor = find(".rr-editor"), optional = find(".rr-optional");
  const composer = find("#room-chat-line"), log = find(".rr-log"), history = find(".rr-history"), send = find("[data-send]");
  const summary = find("[data-chat-summary]"), chips = find("[data-chat-facts]"), undo = find("[data-chat-undo]");
  const review = find("[data-review]"), contact = input("contact");
  const openPhone = find("[data-open-phone]"), candidatesBox = find("[data-phone-candidates]");
  const confirmPhone = find("[data-confirm-phone]"), phoneError = find("[data-phone-error]");
  const finalFacts = find("[data-final-facts]"), extraFacts = find("[data-extra-facts]");
  const visit = input("visitRequested"), address = input("address"), visitTime = input("visitTime");
  const retry = find("[data-retry]"), retryButton = find("[data-retry-submit]");
  const fileInput = find("#rr-photo"), preview = find("[data-photo-preview]"), erase = find("[data-erase]");
  const recent = [];
  let previous, pending, attempt, lastPrompt, toolsState, creditNotice = "", paused = false;
  let confirmedPhone = "", phoneDraft = "", candidates = [];
  let photo = "", imageVersion = 0, resizing = false, busy = false, uncertain = false, sent = false;
  const session = crypto.randomUUID();
  let view = {step:"story"}, backFocus = "", navigationPending = false;
  const status = find("[data-status]"), chatStatus = find("[data-chat-status]");
  const fields = () => Object.fromEntries(entries.map(([key]) => [key, input(key).value.trim()]));
  const missing = () => requiredFields.find(key => fieldError(key, input(key).value.trim()));
  const nextQuestion = () => fieldError("targetRoom", input("targetRoom").value.trim()) ? "targetRoom" : missing();
  const mask = number => "끝자리 " + number.slice(-4);
  const safeFields = () => Object.fromEntries(Object.entries(fields()).filter(([key, value]) => value && !fieldError(key, value)));
  function progress(stage) {
    form.dispatchEvent(new CustomEvent("room-registration-progress", {detail:{stage}}));
  }
  function applyView(next, focusKey) {
    if (view.step === "phone") {
      if (!confirmedPhone) phoneDraft = contact.value;
      contact.value = "";
    }
    if (next.step === "review" && (missing() || !confirmedPhone)) next = {step:"story"};
    view = next;
    status.textContent = ""; phoneError.textContent = "";
    contact.removeAttribute("aria-invalid");
    if (view.step === "phone") {
      contact.value = view.editPhone ? formatContactPhone(confirmedPhone) : phoneDraft;
      progress("phone");
    } else if (view.step === "review") progress("review");
    if (view.step !== "story") editor.open = false;
    render();
    if (view.step === "phone") contact.focus();
    else if (view.step === "review") (find('[data-review-field="' + (focusKey || "none") + '"]') || find("#rr-review-title")).focus();
    else if (view.field) openEditor(view.field);
    else (focusKey === "next" && !openPhone.hidden ? openPhone : composer).focus();
  }
  function setView(next, replace = false, focusKey = "") {
    const nav = window.history;
    const previous = replace ? nav.state?.hanjibungRoom?.previous : view.step;
    try {
      if (!replace && nav.state?.hanjibungRoom?.session !== session) {
        nav.replaceState({...nav.state, hanjibungRoom:{session,next:view}}, "");
      }
      nav[replace ? "replaceState" : "pushState"]({...nav.state, hanjibungRoom:{session,next,previous}}, "");
    } catch { /* Page controls also work when browser history is unavailable. */ }
    applyView(next, focusKey);
  }
  function backTo(step, focusKey = "") {
    if (navigationPending) return;
    const entry = window.history.state?.hanjibungRoom;
    if (entry?.session === session && entry.previous === step) {
      backFocus = focusKey;
      navigationPending = true;
      window.history.back();
    } else setView({step}, true, focusKey);
  }
  window.addEventListener("popstate", event => {
    navigationPending = false;
    const entry = event.state?.hanjibungRoom;
    if (sent || entry?.session !== session) return;
    if (busy || uncertain) {
      const message = status.textContent;
      setView({step:"review"}, true); status.textContent = message;
      return;
    }
    endPending();
    const key = backFocus || (view.editPhone ? "contact" : view.field);
    backFocus = ""; applyView(entry.next,key);
  });
  function storyReady() {
    if (pending || resizing || composer.value.trim()) {
      status.textContent = "작성 중인 설명을 보내거나 지우고, 대화와 사진 준비가 끝난 뒤 계속해 주세요.";
      if (composer.value.trim()) composer.focus(); else status.focus();
      return false;
    }
    return true;
  }
  function remember(role, text) {
    if (roomChatPrivate(text)) return;
    recent.push({ role, text: Array.from(text).slice(0, 150).join("") });
    if (recent.length > 4) recent.shift();
  }
  function bubble(text, role = "assistant", keep = true) {
    if (!text) return;
    const item = document.createElement("p");
    item.className = role === "user" ? "rr-user" : "rr-bot";
    item.textContent = text;
    log.append(item);
    history.hidden = log.childElementCount <= 3;
    log.scrollTop = log.scrollHeight;
    if (keep) remember(role, text);
    return item;
  }
  function followUp(key) {
    const question = prompts[key];
    if (!question || lastPrompt === key || paused) return "";
    lastPrompt = key;
    return question;
  }
  history.onclick = () => {
    const expanded = log.toggleAttribute("data-expanded");
    history.setAttribute("aria-expanded", String(expanded));
    history.textContent = expanded ? "이전 대화 접기" : "이전 대화 보기";
    log.scrollTop = expanded ? 0 : log.scrollHeight;
  };
  function openEditor(key = missing() || "location") {
    endPending();
    editor.open = true;
    if (!requiredFields.includes(key)) optional.open = true;
    (key === "photo" ? fileInput : input(key)).focus();
  }
  function edit(key = missing() || "location") {
    progress("start");
    if (view.step === "review") setView({step:"story",field:key});
    else openEditor(key);
  }
  function endPending() {
    if (pending) pending.abort();
    pending = null;
    send.disabled = false;
    composer.readOnly = false;
    log.setAttribute("aria-busy", "false");
    if (chatStatus.dataset.reading) { delete chatStatus.dataset.reading; chatStatus.textContent = ""; }
  }
  function render() {
    const data = fields(), active = Object.keys(safeFields());
    form.closest(".rr-wrap").dataset.activeStep = view.step;
    for (const panel of form.querySelectorAll("[data-room-step]")) panel.hidden = panel.dataset.roomStep !== view.step;
    for (const step of form.closest(".rr-wrap").querySelectorAll("[data-progress-step]")) {
      if (step.dataset.progressStep === view.step) step.setAttribute("aria-current","step");
      else step.removeAttribute("aria-current");
    }
    chips.replaceChildren();
    finalFacts.replaceChildren(); extraFacts.replaceChildren();
    function row(list, key, label, value) {
      const item = document.createElement("div"), dt = document.createElement("dt"), dd = document.createElement("dd");
      dt.textContent = label; dd.textContent = value;
      item.append(dt, dd);
      if (key) {
        const action = document.createElement("dd"), change = document.createElement("button");
        action.className = "rr-edit-action";
        change.type = "button"; change.dataset.reviewField = key; change.className = "rr-text";
        change.setAttribute("aria-label",label + " 수정"); change.textContent = "수정";
        action.append(change); item.append(action);
      }
      list.append(item);
    }
    for (const [key, label] of entries) {
      if (!active.includes(key)) continue;
      const chip = document.createElement("button"), title = document.createElement("span"), value = document.createElement("strong");
      chip.type = "button"; chip.className = "rr-fact-chip"; chip.dataset.field = key;
      chip.setAttribute("aria-label", label + " " + data[key] + " 수정");
      title.textContent = label; value.textContent = data[key]; chip.append(title, value); chips.append(chip);
      if (previous && Object.hasOwn(previous, key)) chip.dataset.updated = "";
      row(requiredFields.includes(key) ? finalFacts : extraFacts, key, label, data[key]);
    }
    if (confirmedPhone) row(finalFacts,"contact","연락받을 번호",mask(confirmedPhone));
    if (photo) row(extraFacts,"photo","첨부한 방 사진","1장");
    if (visit.checked) {
      row(extraFacts,"","방문 상담","함께 신청");
      if (address.value.trim()) row(extraFacts,"","방문할 주소",address.value.trim());
      if (visitTime.value.trim()) row(extraFacts,"","방문 희망 시간",visitTime.value.trim());
    }
    find("[data-review-more]").hidden = !extraFacts.children.length;
    summary.hidden = !active.length;
    undo.hidden = !previous;
    find("[data-draft-tools]").hidden = !active.length && erase.hidden;
    find("[data-paused]").hidden = !paused;
    openPhone.hidden = Boolean(paused || missing() || candidates.length || view.field || editor.open);
    openPhone.disabled = Boolean(pending);
    openPhone.textContent = confirmedPhone ? "신청 내용 확인하기" : "연락처 입력하기";
    find("[data-phone-summary]").textContent = [data.location, data.targetRoom].filter(Boolean).join(" · ");
    find("[data-phone-cancel]").hidden = !view.editPhone;
    find("[data-phone-back]").hidden = Boolean(view.editPhone);
    confirmPhone.textContent = view.editPhone ? "변경한 번호 사용" : missing() ? "이 번호로 계속하기" : "신청 내용 확인하기";
    find("[data-manual-done]").textContent = view.field ? "수정한 내용 확인" : "방 정보 확인";
    find("[data-edit]").setAttribute("aria-expanded",String(editor.open));
    candidatesBox.hidden = !candidates.length || paused || editor.open;
    for (const button of candidatesBox.querySelectorAll("button")) button.disabled = Boolean(pending);
    const tools = { location: data.location, targetRoom: data.targetRoom, rooms: data.rooms };
    const snapshot = JSON.stringify(tools);
    if (toolsState !== snapshot) {
      toolsState = snapshot;
      form.dispatchEvent(new CustomEvent("room-draft-change", { detail: tools }));
    }
  }
  function showCandidates(phones) {
    candidates = [...new Set(phones)];
    candidatesBox.replaceChildren();
    if (!candidates.length) return;
    const endings = candidates.map(number => number.slice(-4));
    const ambiguous = new Set(endings).size !== endings.length;
    const question = document.createElement("p");
    question.textContent = ambiguous ? "끝자리가 같은 번호가 있어요. 연락받을 번호 한 개를 직접 입력해 주세요." :
      candidates.length === 1 ? mask(candidates[0]) + "인 번호로 연락드릴까요?" : "어느 번호로 연락드릴까요?";
    candidatesBox.append(question);
    function choice(text, handler) {
      const button = document.createElement("button"); button.type = "button";
      button.className = "rr-action"; button.textContent = text; button.onclick = handler;
      candidatesBox.append(button);
    }
    if (!ambiguous) for (const number of candidates) {
      choice(candidates.length === 1 ? "이 번호 사용" : mask(number) + " 사용", () => {
        if (!storyReady()) return;
        progress("phone"); acceptNumber(number);
      });
    }
    choice(ambiguous ? "연락처 직접 입력" : "다른 번호 입력", () => {
      if (storyReady()) setView({step:"phone"});
    });
    if (confirmedPhone && !candidates.includes(confirmedPhone)) {
      choice("기존 번호 유지", () => { if (storyReady()) acceptNumber(confirmedPhone); });
    }
  }
  function acceptNumber(number) {
    if (number !== confirmedPhone) input("consent").checked = false;
    confirmedPhone = number; phoneDraft = ""; contact.value = ""; showCandidates([]);
    if (!missing()) {
      if (view.editPhone) backTo("review","contact");
      else setView({step:"review"}, view.step === "phone");
    } else {
      chatStatus.textContent = mask(number) + "인 번호를 사용할게요. 방 이야기를 이어가 주세요.";
      if (view.step === "phone") backTo("story");
      else { render(); composer.focus(); }
    }
  }
  function patch(values) {
    const before = {};
    for (const [key, value] of Object.entries(values || {})) {
      if (!Object.hasOwn(roomFields, key) || typeof value !== "string") continue;
      const field = input(key);
      const next = value.trim();
      if ((next && fieldError(key, next)) || next.length > field.maxLength || next === field.value) continue;
      before[key] = field.value;
      field.value = next; field.setCustomValidity("");
    }
    if (Object.keys(before).length) { previous = before; lastPrompt = undefined; input("consent").checked = false; }
    return Object.keys(before);
  }
  function validateFields() {
    for (const [key] of entries) {
      const field = input(key), error = fieldError(key, field.value.trim());
      field.setCustomValidity(error);
      if (error) { edit(key); field.reportValidity(); return false; }
    }
    return true;
  }
  async function addText() {
    if (pending || busy || uncertain || sent) return;
    const raw = composer.value.trim();
    if (!raw) { composer.focus(); return; }
    progress("start");
    const { message, phones, privateRemoved } = splitRoomPrivateInput(raw,{includePhones:true});
    const text = message && !roomChatPrivate(message) ? message : "";
    const knownAnswer = localAnswer(raw);
    let note = "";
    const numbers = phones.map(number => parseContactPhone(number).digits).filter(Boolean);
    if (numbers.length) showCandidates(numbers);
    else if (privateRemoved) note = "개인정보를 제외하고 방 이야기를 이어갈게요.";
    composer.value = ""; status.textContent = ""; chatStatus.textContent = "";
    if (!text) {
      bubble(knownAnswer || note || (numbers.length ? "" : "동네나 내놓을 방을 알려주세요."));
      render(); if (numbers.length) candidatesBox.querySelector("button")?.focus();
      return;
    }
    if (/^(?:일단\s*)?(?:임시\s*저장|저장)(?:해\s*(?:줘|주세요))?[.! ]*$/.test(text)) { find("[data-save]").click(); return; }
    if (/^(?:(?:오늘은|여기서|이번엔)\s*)?(?:그만|중단|나중에\s*(?:할게요|할래요|이어갈게요))(?:할게요|할래요)?[.! ]*$/.test(text)) {
      paused = true; bubble(text,"user"); bubble("여기서 멈출게요. 방 정보는 이 화면에 남아 있어요."); render(); return;
    }
    if (/^(?:이\s*내용으로\s*)?(?:신청|등록)(?:할게요|해\s*(?:줘|주세요))?[.! ]*$/.test(text)) {
      paused = false; render();
      if (missing()) edit();
      else if (candidates.length) candidatesBox.querySelector("button")?.focus();
      else openPhone.click();
      return;
    }
    if (/^(?:주소|위치|동네)\s*검색(?:하기)?[.! ]*$/.test(text) ||
        (!input("location").value.trim() && /^(?:여기|이곳|저희\s*집|우리\s*집)(?:예요|에요|요|이요|입니다)?[.! ]*$/.test(text))) {
      form.dispatchEvent(new CustomEvent("room-tools-open", {detail:{tool:"location"}})); return;
    }
    if (/^(?:도면|평면도)(?:으로|에서)?\s*(?:방\s*)?(?:선택|고르기|열기|보기)?[.! ]*$/.test(text)) {
      form.dispatchEvent(new CustomEvent("room-tools-open", {detail:{tool:"floorplan"}})); return;
    }
    paused = false;
    const focus = nextQuestion() || "", context = {fields:safeFields(), recent:recent.slice(), hasContact:Boolean(confirmedPhone)};
    const userBubble = bubble(text,"user",false); render();
    let updates, reply = "", action = "", nextField, fallback = false;
    const controller = new AbortController(); pending = controller;
    openPhone.disabled = true;
    for (const button of candidatesBox.querySelectorAll("button")) button.disabled = true;
    send.disabled = true; composer.readOnly = true;
    log.setAttribute("aria-busy", "true");
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      if (creditNotice) throw Error("CREDIT");
      chatStatus.dataset.reading = "true"; chatStatus.textContent = "방 이야기를 읽고 있어요…";
      const response = await fetch(form.dataset.assistant, {
        method:"POST", headers:{"Content-Type":"application/json"}, credentials:"omit", referrerPolicy:"no-referrer",
        signal:controller.signal, body:JSON.stringify({message:text,focus,context}),
      });
      if (pending !== controller) return;
      if (response.status === 422) {
        userBubble.remove();
        note = "개인정보를 제외하고 직접 입력할 수 있어요.";
        return;
      }
      if (response.status === 429) {
        const limit = await response.json().catch(() => null);
        if (pending !== controller) return;
        if (limit?.error === "monthly_budget") creditNotice = "이번 달 AI 이용 한도에 도달했어요.";
        if (limit?.error === "free_credit_exhausted") creditNotice = "AI 무료 이용분을 모두 사용했어요.";
        throw Error("LIMIT");
      }
      if (!response.ok) throw Error("UNAVAILABLE");
      const result = await response.json();
      if (pending !== controller) return;
      if (result.source !== "llm" || !result.fields || typeof result.fields !== "object" || Array.isArray(result.fields)) throw Error("FORMAT");
      updates = result.fields;
      reply = typeof result.reply === "string" ? result.reply.trim() : "";
      action = result.action; nextField = result.nextField;
    } catch (error) {
      if (pending !== controller) return;
      fallback = true;
      updates = offlineRoomTurn(text, focus, input("availability").value);
      if (knownAnswer && !Object.keys(updates).length) {
        const statement = text.split(/(?:그런데|근데)\s*|(?:학생|입주자)(?:은|는|을|를)\s*|[.!?]/)[0].trim();
        if (statement && statement !== text && !/(?:만약|라면|다면|예를\s*들)/.test(statement)) {
          updates = offlineRoomTurn(statement, focus, input("availability").value);
        }
      }
      const reason = creditNotice || (error.message === "LIMIT" ? "AI 이용이 잠시 제한됐어요." : "AI에 연결할 수 없어요.");
      note = [note, reason + " 기기에서 계속 작성하거나 ‘항목으로 입력’을 이용해 주세요."].filter(Boolean).join(" ");
    } finally {
      clearTimeout(timer);
      if (pending === controller) { endPending(); chatStatus.textContent = note; render(); }
    }
    remember("user", text);
    const changes = patch(updates);
    paused = action === "pause";
    render();
    if (fallback && knownAnswer) reply = knownAnswer;
    if (!reply && paused) reply = "지금 적은 내용을 남겨둘게요.";
    if (!reply) {
      const next = nextField === undefined ? nextQuestion() : nextField;
      const prompt = Object.hasOwn(prompts,next) && fieldError(next,input(next).value.trim()) ? followUp(next) : "";
      const acknowledgement = changes.length ? changes.map(key => roomFields[key] + " " + (input(key).value || "미정")).join(", ") + "으로 적었어요." : "";
      reply = [acknowledgement, prompt].filter(Boolean).join(" ") || (missing() ? "‘항목으로 입력’에서 방 정보를 적거나 궁금한 점을 물어보세요." : "지금까지 적은 내용을 아래에서 확인해 주세요.");
    }
    if (log.lastElementChild?.previousElementSibling?.textContent === reply && !changes.length) {
      reply = "‘항목으로 입력’에서 원하는 항목만 골라 적어도 돼요.";
    }
    bubble(reply);
    if (knownAnswer.includes("월세 진단") && !log.lastElementChild.querySelector("a")) {
      const link = document.createElement("a"); link.href = "/reservation/"; link.textContent = "우리 집 빈 방 월세 진단"; log.lastElementChild.append(" ", link);
    }
    if (paused) find("[data-resume]").focus();
  }
  chips.onclick = event => { const chip = event.target.closest("[data-field]"); if (chip) edit(chip.dataset.field); };
  find("[data-edit]").onclick = () => { if (editor.open) closeEditor(); else edit(); };
  function closeEditor() {
    editor.open = false;
    if (view.field) setView({step:"story"},true);
    else { render(); composer.focus(); }
  }
  editor.addEventListener("toggle", () => { if (view.step === "story") render(); });
  find("[data-manual-close]").onclick = closeEditor;
  form.addEventListener("click", event => {
    const key = event.target.closest("[data-review-field]")?.dataset.reviewField;
    if (!key || view.step !== "review" || busy || uncertain) return;
    if (key === "contact") setView({step:"phone",editPhone:true});
    else edit(key);
  });
  openPhone.onclick = () => {
    if (!storyReady() || !validateFields()) return;
    setView({step:confirmedPhone ? "review" : "phone"});
  };
  find("[data-phone-back]").onclick = () => backTo("story","next");
  find("[data-phone-cancel]").onclick = () => backTo("review","contact");
  find("[data-review-back]").onclick = () => backTo("story","next");
  find("[data-manual-done]").onclick = () => {
    if (!validateFields() || !storyReady()) return;
    editor.open = false; paused = false;
    if (view.field && confirmedPhone) backTo("review",view.field);
    else if (candidates.length) { render(); candidatesBox.querySelector("button")?.focus(); }
    else { render(); openPhone.focus(); }
  };
  undo.onclick = () => {
    if (!previous || busy) return;
    endPending();
    for (const [key,value] of Object.entries(previous)) { input(key).value = value; input(key).setCustomValidity(""); }
    previous = undefined; lastPrompt = undefined; input("consent").checked = false;
    render(); status.textContent = "방금 바꾼 방 정보를 되돌렸어요."; composer.focus();
  };
  form.addEventListener("room-tools-update", event => {
    if (busy || uncertain || sent) return;
    progress("start");
    const {location,targetRoom,rooms} = event.detail || {};
    endPending(); patch({location,targetRoom,rooms}); paused = false; render();
  });
  find("[data-resume]").onclick = () => { paused = false; render(); composer.focus(); };
  send.onclick = addText;
  composer.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); addText(); }
  });
  confirmPhone.onclick = () => {
    const {digits,error} = parseContactPhone(contact.value);
    if (error) {
      const messages = {empty:"연락받을 전화번호를 입력해 주세요.", short:"번호가 짧아요. 빠진 숫자가 있는지 확인해 주세요.", format:"지역번호나 010을 포함한 전화번호를 확인해 주세요."};
      progress("phone_error_" + error);
      phoneError.textContent = messages[error]; contact.setAttribute("aria-invalid","true"); contact.focus(); return;
    }
    acceptNumber(digits);
  };
  contact.addEventListener("blur", () => {
    if (!parseContactPhone(contact.value).error) contact.value = formatContactPhone(contact.value);
  });
  form.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.isComposing || event.keyCode === 229 || event.target.tagName !== "INPUT" || !["text","tel"].includes(event.target.type)) return;
    event.preventDefault();
    if (event.target === contact) confirmPhone.click();
  });
  form.addEventListener("input", event => {
    const field = event.target;
    if (busy || !field.name) return;
    if (field === contact) { phoneError.textContent = ""; contact.removeAttribute("aria-invalid"); return; }
    if (field === visit) {
      find("#rr-visit-fields").hidden = !visit.checked;
      address.disabled = visitTime.disabled = !visit.checked;
      address.required = visit.checked;
      if (!visit.checked) { address.value = ""; visitTime.value = ""; address.setCustomValidity(""); visitTime.setCustomValidity(""); }
      input("consent").checked = false; render();
      return;
    }
    if (field === address || field === visitTime) { field.setCustomValidity(""); input("consent").checked = false; render(); return; }
    if (field === input("name")) { input("consent").checked = false; return; }
    if (Object.hasOwn(roomFields, field.name)) {
      progress("start");
      endPending(); previous = undefined; lastPrompt = undefined; input("consent").checked = false;
      field.setCustomValidity(""); render();
    }
  });
  function clearPhoto() {
    imageVersion++; resizing = false; photo = ""; fileInput.value = ""; preview.hidden = true;
    preview.querySelector("img").removeAttribute("src");
  }
  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    if (!file) return;
    const version = ++imageVersion; resizing = true; status.textContent = "사진을 준비하고 있어요.";
    try {
      const jpeg = await smallPhoto(file);
      if (imageVersion !== version) return;
      if (jpeg !== photo) input("consent").checked = false;
      photo = jpeg; preview.querySelector("img").src = jpeg; preview.hidden = false; status.textContent = "";
    } catch(error) { if (imageVersion === version) { fileInput.value = ""; status.textContent = error.message; } }
    finally { if (imageVersion === version) { resizing = false; render(); } }
  };
  find("[data-remove-photo]").onclick = () => {
    input("consent").checked = false; clearPhoto(); render(); status.textContent = "방 사진을 뺐어요.";
  };
  find("[data-save]").onclick = () => {
    const data = safeFields();
    if (!Object.keys(data).length) return;
    try { localStorage.setItem(draftKey, JSON.stringify({at:Date.now(),fields:data})); erase.hidden = false; render(); status.textContent = "방 조건을 이 기기에 7일간 저장했어요. 번호와 사진은 다시 입력해 주세요."; }
    catch { status.textContent = "이 기기에서는 임시저장이 어려워요. 현재 화면에서 계속 작성할 수 있어요."; }
  };
  erase.onclick = () => {
    try { localStorage.removeItem(draftKey); erase.hidden = true; render(); status.textContent = "이 기기에 저장한 방 정보를 지웠어요."; }
    catch { status.textContent = "저장 공간에 접근할 수 없어요."; }
  };
  try {
    const draft = JSON.parse(localStorage.getItem(draftKey));
    if (draft && Number.isFinite(draft.at) && draft.at <= Date.now() && Date.now()-draft.at < draftAge && draft.fields && typeof draft.fields === "object") {
      patch(draft.fields); previous = undefined; erase.hidden = false;
      status.textContent = "이 기기에 저장한 방 조건을 불러왔어요.";
    } else if (draft) localStorage.removeItem(draftKey);
  } catch { /* Device storage is optional. */ }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (event.submitter !== find('[type="submit"]') || review.hidden || busy || uncertain || sent) return;
    if (pending || composer.value.trim() || resizing) { status.textContent = "작성 중인 설명을 보내거나 지우고, 사진과 대화가 끝난 뒤 신청해 주세요."; return; }
    if (!validateFields()) return;
    if (visit.checked) {
      address.setCustomValidity(visitAddressError(address.value));
      visitTime.setCustomValidity(roomChatPrivate(visitTime.value) ? "연락처나 주소 없이 희망 시간만 적어 주세요." : "");
      for (const field of [address,visitTime]) if (!field.reportValidity()) { field.focus(); return; }
    }
    const consent = input("consent");
    if (!consent.checked) { consent.reportValidity(); consent.focus(); return; }
    const values = {...fields(), name:input("name").value, contact:confirmedPhone, website:input("website").value, consent:true,
      visitRequested:visit.checked, address:visit.checked ? address.value : "", visitTime:visit.checked ? visitTime.value : ""};
    const payload = callbackPayload(values, undefined, form.dataset.consentVersion, true);
    if (photo) payload.roomPhoto = photo;
    const errors = validateInquiryInput(payload,"consultation");
    if (Object.keys(errors).length) { status.textContent = Object.values(errors)[0]; const key = Object.keys(errors)[0]; if (Object.hasOwn(roomFields,key)) edit(key); else input(key)?.focus(); return; }
    attempt = callbackAttempt(payload, attempt);
    await deliver();
  });
  async function deliver() {
    if (!attempt || busy || sent) return;
    retryButton.disabled = true;
    busy = true; form.setAttribute("aria-busy","true"); form.querySelector("fieldset").disabled = true; status.textContent = "신청을 접수하고 있어요.";
    try {
      const receipt = await submitCallback(form.dataset.endpoint, attempt);
      const ending = mask(confirmedPhone);
      sent = true; attempt = undefined; confirmedPhone = ""; phoneDraft = ""; contact.value = "";
      showCandidates([]); recent.length = 0;
      try { localStorage.removeItem(draftKey); } catch { /* Optional device storage. */ }
      form.reset(); clearPhoto(); log.replaceChildren(); form.hidden = true;
      const success = document.querySelector("[data-success]"); success.hidden = false;
      success.querySelector("[data-receipt]").textContent = receipt.requestId;
      success.querySelector("[data-receipt-contact]").textContent = "한지붕 매니저가 " + ending + "인 번호로 연락드려요.";
      success.querySelector("[data-copy-receipt]").onclick = async () => {
        const feedback = success.querySelector("[data-copy-status]");
        try {
          await navigator.clipboard.writeText(receipt.requestId);
          feedback.textContent = "접수번호를 복사했어요.";
        } catch {
          const range = document.createRange(); range.selectNodeContents(success.querySelector("[data-receipt]"));
          const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
          feedback.textContent = "접수번호를 선택했어요. 복사 메뉴를 이용해 주세요.";
        }
      };
      success.querySelector("h2").focus();
    } catch (error) {
      uncertain = !["INVALID","SENSITIVE"].includes(error.message);
      retry.hidden = !uncertain;
      if (!uncertain) attempt = undefined;
      status.textContent = uncertain ? "저장 결과를 확인하지 못했어요. 같은 신청으로 다시 확인해 주세요." :
        error.message === "SENSITIVE" ? "개인 식별정보를 지운 뒤 다시 신청해 주세요." : "입력 항목을 확인하고 다시 신청해 주세요.";
      status.focus();
    } finally {
      busy = false; form.removeAttribute("aria-busy"); form.querySelector("fieldset").disabled = sent || uncertain;
      retryButton.disabled = false; if (uncertain && !sent) retryButton.focus();
    }
  }
  retryButton.onclick = deliver;
  mountRoomTools(form); render(); form.querySelector("fieldset").disabled = false;
}
const form = typeof document === "undefined" ? null : document.querySelector("[data-room-registration]");
if (form) init(form);
