import { roomChatPrivate } from "./room-description.js?v=8e83558a0559";

const locationLimit = 45;
export function validRoomLabel(value, limit = 80) {
  return typeof value === "string" && value.trim().length >= 2 && value.trim().length <= limit &&
    !roomChatPrivate(value) && !/[<>\r\n]/.test(value);
}
export function summarizeMarkedRooms(marks) {
  if (!Array.isArray(marks) || !marks.length || marks.length > 10) return null;
  if (!marks.every(mark => validRoomLabel(mark?.label, 40))) return null;
  const labels = marks.map(mark => mark.label.trim());
  const targetRoom = labels.join(", ");
  if (new Set(labels).size !== marks.length || targetRoom.length > 80) return null;
  return { targetRoom, rooms: marks.length + "개" };
}

export function mountRoomTools(form) {
  const root = form.querySelector("[data-room-tools]");
  if (!root) return;
  root.classList.add("registration-tools");
  root.innerHTML = `<details class="room-tool-drawer"><summary>다른 방법</summary>
    <div class="room-tool-buttons"><button type="button" data-open="location" aria-expanded="false" aria-controls="rr-location-tool">동네 검색</button><button type="button" data-open="floorplan" aria-expanded="false" aria-controls="rr-floorplan-tool">내 도면에서 방 고르기</button></div>
    <section data-panel="location" id="rr-location-tool" hidden><h3>어느 동네에 있는 집인가요?</h3><div data-search></div><p>동네나 단지 이름을 직접 적어도 돼요.</p>
      <label>동네 또는 단지<input data-place maxlength="${locationLimit}" autocomplete="off" placeholder="예: 서울 노원구 공릉동"></label><p role="status" data-place-status></p><button type="button" data-use-place>이 위치로 확인</button></section>
    <section data-panel="floorplan" id="rr-floorplan-tool" hidden><h3>내놓을 방을 골라 주세요</h3><p>우리 집 도면을 올리고 방을 눌러 이름을 붙여 주세요. 도면은 이 기기에서만 열립니다.</p>
      <label>우리 집 도면<input data-plan type="file" accept="image/jpeg,image/png,image/webp"></label>
      <div data-plan-editor hidden><button type="button" data-zoom aria-pressed="false">도면 확대</button><p id="room-plan-keys">방을 누르거나, 도면에서 방향키로 자리를 옮긴 뒤 Enter를 눌러 주세요.</p><div class="room-diagram-scroll"><div class="room-diagram" data-diagram tabindex="0" role="group" aria-label="도면에서 방 위치 선택" aria-describedby="room-plan-keys"><img alt="집주인이 선택한 우리 집 도면"><div data-pins></div><span class="room-plan-cursor" data-plan-cursor hidden aria-hidden="true">＋</span></div></div></div>
      <label>방 이름<input data-label maxlength="40" placeholder="예: 현관 옆 작은방"></label><button type="button" data-add>방 목록에 추가</button>
      <ol data-list aria-label="선택한 방"></ol><p role="status" data-plan-status></p><button type="button" data-use-rooms disabled>선택한 방으로 확인</button></section></details>`;
  const find = selector => root.querySelector(selector);
  const drawer = find(".room-tool-drawer");
  const place = find("[data-place]"), placeStatus = find("[data-place-status]");
  const plan = find("[data-plan]"), diagram = find("[data-diagram]"), img = diagram.querySelector("img");
  const editor = find("[data-plan-editor]"), label = find("[data-label]"), notice = find("[data-plan-status]");
  const cursor = find("[data-plan-cursor]");
  const zoom = find("[data-zoom]"), useRooms = find("[data-use-rooms]");
  const lookupUrl = new URL("/location-search", form.dataset.assistant);
  let frame, objectUrl = "", pending = null, accepted = "", knownPlace = "", knownRoom = "", marks = [];
  const update = detail => form.dispatchEvent(new CustomEvent("room-tools-update", { detail }));
  function open(tool) {
    if (!["location","floorplan",""].includes(tool)) return;
    if (tool) drawer.open = true;
    for (const panel of root.querySelectorAll("[data-panel]")) panel.hidden = panel.dataset.panel !== tool;
    for (const button of root.querySelectorAll("[data-open]")) button.setAttribute("aria-expanded", String(button.dataset.open === tool));
    if (tool === "location" && !frame && lookupUrl.protocol === "https:" && lookupUrl.origin !== location.origin) {
      frame = document.createElement("iframe");
      frame.title = "카카오 동네·단지 검색";
      frame.sandbox = "allow-scripts allow-same-origin allow-forms allow-popups";
      frame.referrerPolicy = "origin";
      frame.src = lookupUrl.href;
      find("[data-search]").replaceChildren(frame);
    }
    if (tool === "location") place.value ||= knownPlace;
  }
  for (const button of root.querySelectorAll("[data-open]")) button.addEventListener("click", () =>
    open(button.getAttribute("aria-expanded") === "true" ? "" : button.dataset.open));
  form.addEventListener("room-tools-open", e => {
    open(e.detail?.tool);
    if (e.detail?.tool === "location") place.focus();
    if (e.detail?.tool === "floorplan") plan.focus();
  });
  window.addEventListener("message", e => {
    if (!frame || e.source !== frame.contentWindow || e.origin !== lookupUrl.origin || e.data?.type !== "hanjibung-location") return;
    if (!validRoomLabel(e.data.place, locationLimit)) return;
    place.value = e.data.place.trim();
    placeStatus.textContent = "이 위치가 맞나요? 확인하거나 이름을 수정해 주세요.";
    find("[data-use-place]").focus();
  });
  find("[data-use-place]").addEventListener("click", () => {
    if (!validRoomLabel(place.value, locationLimit)) { placeStatus.textContent = "동네나 단지 이름을 2~45자로 적어 주세요."; place.focus(); return; }
    update({location:place.value.trim()}); closeDrawer();
  });
  function renderMarks() {
    const pins = find("[data-pins]"), list = find("[data-list]");
    pins.replaceChildren(); list.replaceChildren();
    marks.forEach(({label: name, point}, i) => {
      const li = document.createElement("li"), remove = document.createElement("button");
      li.append(name + " "); remove.type = "button"; remove.textContent = "제거";
      remove.setAttribute("aria-label", name + " 제거");
      remove.addEventListener("click", () => { invalidateAccepted(); marks.splice(i, 1); renderMarks(); label.focus(); });
      li.append(remove); list.append(li);
      if (point) {
        const pin = document.createElement("span"); pin.className = "room-diagram-pin"; pin.textContent = String(i + 1);
        pin.style.left = point.x + "%"; pin.style.top = point.y + "%"; pins.append(pin);
      }
    });
    useRooms.disabled = !summarizeMarkedRooms(marks);
  }
  function clearPlan() {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = ""; pending = null; accepted = ""; marks = []; label.value = ""; plan.value = "";
    img.removeAttribute("src"); editor.hidden = true; cursor.hidden = true; diagram.classList.remove("is-zoomed");
    zoom.setAttribute("aria-pressed", "false"); zoom.textContent = "도면 확대"; renderMarks();
  }
  function invalidateAccepted() {
    const previous = accepted;
    accepted = "";
    if (previous && knownRoom === previous) update({targetRoom:"", rooms:""});
  }
  function forgetSelection() { invalidateAccepted(); clearPlan(); }
  form.addEventListener("room-draft-change", e => {
    const next = String(e.detail?.location || "").trim(), room = String(e.detail?.targetRoom || "");
    const moved = knownPlace && next !== knownPlace;
    knownPlace = next; knownRoom = room;
    if (moved && (marks.length || objectUrl)) {
      forgetSelection(); notice.textContent = "위치가 바뀌었어요. 이 집에서 내놓을 방을 다시 골라 주세요.";
    }
    place.value = next;
  });
  plan.addEventListener("change", () => {
    const file = plan.files[0]; if (!file) return;
    if (!["image/png","image/jpeg","image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) {
      notice.textContent = "8MB 이하 JPG, PNG 또는 WebP 도면을 선택해 주세요."; plan.value = ""; return;
    }
    forgetSelection(); objectUrl = URL.createObjectURL(file); img.src = objectUrl;
    notice.textContent = "도면에서 방을 누르거나 아래에 방 이름을 직접 적어 주세요.";
  });
  img.addEventListener("load", () => { editor.hidden = false; });
  img.addEventListener("error", () => { clearPlan(); notice.textContent = "도면을 열 수 없어요. 방 이름을 직접 적어 주세요."; });
  zoom.addEventListener("click", () => {
    const active = diagram.classList.toggle("is-zoomed");
    zoom.setAttribute("aria-pressed", String(active)); zoom.textContent = active ? "기본 크기로" : "도면 확대";
  });
  function atPoint(x, y) {
    pending = {x:Math.min(100,Math.max(0,x)), y:Math.min(100,Math.max(0,y))};
    cursor.style.left = pending.x + "%"; cursor.style.top = pending.y + "%"; cursor.hidden = false;
  }
  function namePoint() { notice.textContent = "고른 방의 이름을 적고 목록에 추가해 주세요."; label.focus(); }
  diagram.addEventListener("click", e => {
    const rect = img.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    atPoint(100*(e.clientX-rect.left)/rect.width,100*(e.clientY-rect.top)/rect.height); namePoint();
  });
  diagram.addEventListener("keydown", e => {
    const delta = {ArrowLeft:[-5,0],ArrowRight:[5,0],ArrowUp:[0,-5],ArrowDown:[0,5]};
    if (!Object.hasOwn(delta,e.key) && e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    if (!pending) atPoint(50,50);
    if (Object.hasOwn(delta,e.key)) {
      atPoint(pending.x + delta[e.key][0],pending.y + delta[e.key][1]);
      notice.textContent = "가로 " + Math.round(pending.x) + "%, 세로 " + Math.round(pending.y) + "%";
    } else namePoint();
  });
  function add() {
    const item = {label:label.value.trim(), point:pending};
    if (!summarizeMarkedRooms([...marks, item])) { notice.textContent = "방을 구분할 수 있도록 짧고 서로 다른 이름을 적어 주세요."; label.focus(); return; }
    invalidateAccepted(); marks.push(item); label.value = ""; pending = null; cursor.hidden = true;
    notice.textContent = item.label + "을 목록에 추가했어요."; renderMarks();
  }
  find("[data-add]").addEventListener("click", add);
  label.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); add(); } });
  place.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); find("[data-use-place]").click(); } });
  useRooms.addEventListener("click", () => {
    const result = summarizeMarkedRooms(marks); if (!result) return;
    accepted = result.targetRoom; update(result); closeDrawer();
  });
  function closeDrawer() {
    open(""); drawer.open = false; drawer.querySelector("summary").focus();
  }
  form.addEventListener("reset", () => { clearPlan(); open(""); drawer.open = false; });
  window.addEventListener("pagehide", e => { if (!e.persisted) clearPlan(); });
}
