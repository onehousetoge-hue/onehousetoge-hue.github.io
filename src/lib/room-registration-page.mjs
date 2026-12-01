import { inquiries } from "../config/inquiries.mjs";
import { site } from "../config/site.mjs";
import { requiredFields, roomFields } from "../assets/room-description.js";
import { icon } from "./template.mjs";
import { headlineExperiment, registrationScriptUrl } from "./static-assets.mjs";
import { reservationFooter } from "./reservation-page.mjs";

const fields = [
  ["location", "예: 서울 노원구 공릉동 또는 공릉역 근처", 45], ["targetRoom", "예: 현관 옆 작은방 한 칸", 80],
  ["rooms", "예: 1개", 10], ["availability", "예: 다음 달 초 또는 미정", 35], ["rent", "예: 40만 원", 25],
  ["deposit", "예: 100만 원", 25], ["fee", "예: 관리비 포함", 25], ["homeType", "예: 아파트", 20],
  ["area", "예: 6평", 20], ["floor", "예: 2층", 12],
];
function editor([name, placeholder, length]) {
  return `<label>${roomFields[name]}<input name="${name}" maxlength="${length}" placeholder="${placeholder}"${requiredFields.includes(name) ? " required" : ""}></label>`;
}
export function roomRegistrationPage() {
  return `<div class="room-registration">${headlineExperiment}<div class="rr-wrap" data-active-step="story">
    <header class="rr-intro"><h1>우리 집 빈방 <br><strong>등록하기</strong></h1><p>방을 소개해 주시면 한지붕 매니저가 연락드려요. 학생 소개서를 보고 함께 지낼지 직접 결정하세요.</p>
      <figure class="rr-room-photo"><img src="/assets/host/process-after.webp" width="1024" height="768" alt="침대 옆 창가에 책상이 놓인 방" decoding="async"></figure></header>
    <form class="rr-card" novalidate data-callback-form data-room-registration data-intake="registration" data-endpoint="${inquiries.endpoint}" data-assistant="${inquiries.roomAssistant}" data-consent-version="${inquiries.registrationVersion}">
      <ol class="rr-progress" aria-label="방 등록 순서"><li data-progress-step="story" aria-current="step">방 이야기</li><li data-progress-step="phone">연락처</li><li data-progress-step="review">신청 확인</li></ol>
      <fieldset disabled><legend class="sr-only">방 등록 신청</legend>
        <section class="rr-panel rr-chat" data-room-step="story" aria-labelledby="rr-chat-title">
          <div class="rr-heading"><div class="rr-guide"><span class="rr-avatar">${icon("home")}</span><h2 id="rr-chat-title" tabindex="-1">방 이야기</h2></div><button type="button" class="rr-text" data-edit aria-controls="rr-manual" aria-expanded="false">항목으로 입력</button></div>
          <div class="rr-thread"><button type="button" class="rr-history" aria-controls="rr-history-log" aria-expanded="false" hidden>이전 대화 보기</button>
            <div class="rr-log" id="rr-history-log" role="log" aria-label="방 등록 대화" aria-live="polite" aria-relevant="additions" tabindex="0"><p class="rr-bot">어떤 방을 학생에게 내어주고 싶으세요?</p></div></div>
          <div class="rr-phone-choices" data-phone-candidates hidden></div>
          <button type="button" class="rr-primary rr-next" data-open-phone hidden>연락처 입력하기 ${icon("arrow")}</button>
          <div class="rr-composer"><label class="sr-only" for="room-chat-line">방 이야기 또는 궁금한 점</label><textarea id="room-chat-line" rows="2" maxlength="500" placeholder="예: 공릉동에 살아요. 현관 옆 작은방을 내놓고 싶어요."></textarea><div class="rr-compose-actions"><button type="button" class="rr-send" data-send>보내기 ${icon("arrow")}</button></div></div>
          <div data-room-tools></div>
          <p class="rr-status" role="status" data-chat-status aria-live="polite"></p>
          <div class="rr-paused" data-paused hidden><p>지금까지 적은 방 정보로 나중에 이어갈 수 있어요.</p><button type="button" class="rr-text" data-resume>대화 이어가기</button><a href="/consultation/">매니저에게 상담 신청</a></div>
          <details class="rr-chat-summary" data-chat-summary open hidden><summary>지금까지 적은 내용</summary><div class="rr-chat-facts" data-chat-facts></div><button type="button" class="rr-text" data-chat-undo hidden>방금 입력 되돌리기</button></details>
          <details class="rr-editor" id="rr-manual"><summary hidden>방 정보 직접 입력·수정</summary>
            <div class="rr-editor-fields"><div class="rr-heading"><h3>방 정보 입력</h3><button type="button" class="rr-text" data-manual-close>대화로 돌아가기</button></div>
            <div class="rr-edit-grid">${fields.filter(([name]) => requiredFields.includes(name)).map(editor).join("")}</div>
            <details class="rr-optional"><summary>월세·입주 시기·사진 추가 <small>선택</small></summary><div class="rr-edit-grid">${fields.filter(([name]) => !requiredFields.includes(name)).map(editor).join("")}</div>
            <div class="rr-photo"><label class="rr-photo-label" for="rr-photo">방 사진 한 장</label><input id="rr-photo" type="file" accept="image/jpeg,image/png,image/webp"><div data-photo-preview hidden><img alt="첨부할 방 사진"><button type="button" class="rr-text" data-remove-photo>사진 빼기</button></div></div></details>
            <button type="button" class="rr-action" data-manual-done>방 정보 확인</button></div>
          </details>
          <div class="rr-secondary" data-draft-tools hidden><button type="button" class="rr-text" data-save>기기에 임시저장</button><button type="button" class="rr-text" data-erase hidden>임시저장 삭제</button></div>
        </section>
        <section class="rr-panel rr-phone" data-room-step="phone" data-phone-card aria-labelledby="rr-phone-title" hidden>
          <button type="button" class="rr-back" data-phone-back>${icon("arrow")} 방 이야기로 돌아가기</button>
          <h2 id="rr-phone-title" tabindex="-1">어느 번호로 연락드릴까요?</h2>
          <p id="rr-phone-use">한지붕 매니저가 방 등록 내용을 확인할 때 이 번호로 전화드려요.</p>
          <p class="rr-room-context" data-phone-summary></p>
          <div class="rr-phone-entry" data-phone-entry><label for="rr-contact">연락받을 전화번호</label>
            <input id="rr-contact" name="contact" type="tel" inputmode="tel" enterkeyhint="next" autocomplete="tel" maxlength="32" aria-describedby="rr-phone-use rr-phone-error" placeholder="010-0000-0000">
            <p class="rr-field-error" id="rr-phone-error" data-phone-error role="status"></p>
          </div>
          <button type="button" class="rr-primary" data-confirm-phone>신청 내용 확인하기</button>
          <button type="button" class="rr-text rr-cancel" data-phone-cancel hidden>취소</button>
        </section>
        <section class="rr-panel rr-review" data-room-step="review" aria-labelledby="rr-review-title" data-review hidden>
            <button type="button" class="rr-back" data-review-back>${icon("arrow")} 방 이야기로 돌아가기</button>
            <h2 id="rr-review-title" tabindex="-1">이 내용으로 신청할까요?</h2>
            <dl class="rr-facts" data-final-facts></dl>
            <details class="rr-review-more" data-review-more hidden><summary>함께 적은 방 정보</summary><dl class="rr-facts" data-extra-facts></dl></details>
            <details class="rr-add-name"><summary>이름 남기기 <small>선택</small></summary><label>이름<input name="name" autocomplete="name" maxlength="60"></label></details>
            <label class="rr-visit-toggle"><input name="visitRequested" type="checkbox" aria-controls="rr-visit-fields"> 매니저 방문 상담도 신청할게요 <small>선택</small></label>
            <div class="rr-visit-fields" id="rr-visit-fields" hidden>
              <label>상세 주소를 작성해주세요!<input name="address" autocomplete="street-address" maxlength="180" placeholder="도로명과 건물번호 또는 지번" disabled></label>
              <label>방문 희망 시간 <small>선택</small><input name="visitTime" list="rr-visit-times" maxlength="80" placeholder="시간을 고르거나 직접 입력" disabled></label>
              <datalist id="rr-visit-times"><option value="평일 오전"></option><option value="평일 오후"></option><option value="주말"></option><option value="매니저와 상의"></option></datalist>
            </div>
            <details class="rr-privacy"><summary>${icon("shield")} 개인정보 수집·이용 안내</summary><p>한지붕은 비공개 방 등록 확인과 연락을 위해 동네, 내놓을 방, 전화번호와 동의 기록을 수집합니다. 이름, 그 밖의 방 조건과 사진은 선택 사항입니다. 방문 상담을 신청하면 일정 조율을 위해 상세주소와 선택한 희망 시간을 함께 받습니다. 상담 종료일로부터 최대 1년간 보관한 뒤 삭제합니다. 동의를 거부하면 온라인 신청이 어렵습니다. <a href="/reservation/privacy/">개인정보 처리방침</a></p></details>
            <label class="rr-consent"><input name="consent" type="checkbox" required> [필수] 개인정보 수집·이용에 동의합니다.</label>
            <div hidden><label>자동입력 방지<input name="website" autocomplete="off" tabindex="-1"></label></div>
            <button class="rr-primary" type="submit">방 등록 신청 ${icon("arrow")}</button>
        </section>
      </fieldset>
      <p class="rr-status rr-form-status" role="status" data-status aria-live="polite" tabindex="-1"></p>
      <div class="rr-retry" hidden data-retry><button type="button" class="rr-primary" data-retry-submit>접수 여부 다시 확인</button></div>
    </form>
    <section class="rr-done rr-card" data-success hidden><span class="rr-avatar">${icon("check")}</span><h2 tabindex="-1">방 등록 신청을 받았어요</h2><p data-receipt-contact>한지붕 매니저가 남겨 주신 번호로 연락드릴게요.</p>
      <div class="rr-receipt"><div><strong>접수번호</strong><p data-receipt></p></div><button type="button" class="rr-action" data-copy-receipt>접수번호 복사</button></div><p class="rr-status" data-copy-status role="status"></p>
      <a href="/">한지붕 홈으로 ${icon("arrow")}</a></section>
    <noscript><p>온라인 신청에는 자바스크립트가 필요합니다. <a href="${site.phoneHref}">전화로 방 등록 문의하기</a></p></noscript>
  </div>${reservationFooter()}<script type="module" src="${registrationScriptUrl}"></script></div>`;
}
