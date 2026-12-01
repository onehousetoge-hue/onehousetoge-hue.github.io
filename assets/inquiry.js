const receiptKey = (kind) => `hanjibung-receipt-${kind}`;
export const roomRegistrationVersion = '2026-12-02';

// Pure validation also runs in local tests; no contact data is persisted here.
export function validateInquiryInput(values, kind) {
  const errors = {};
  const name = String(values.name || '').trim();
  const organization = String(values.organization || '').trim();
  const contact = String(values.contact || '').trim();
  const message = String(values.message || '').trim();
  const registration = kind === 'consultation' && values.topic === '방 등록' && values.consentVersion === roomRegistrationVersion;
  if (kind === 'partnership' && (!organization || organization.length > 100)) errors.organization = '기관명을 1~100자로 입력해 주세요.';
  if ((!registration && !name) || name.length > 60) errors.name = '이름을 1~60자로 입력해 주세요.';
  if (!registration && values.contactMethod === 'email') {
    if (contact.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) errors.contact = '회신받을 이메일 전체 주소를 입력해 주세요. 예: name@example.org';
  } else if (values.contactMethod !== 'phone' || !/^0\d{8,10}$/.test(contact.replace(/[ -]/g,''))) {
    errors.contact = '전화번호를 다시 확인해 주세요. 예: 010-1234-5678';
  }
  if (!values.topic) errors.topic = '문의 유형 또는 희망 프로그램을 선택해 주세요.';
  if (registration) {
    const room = values.room || {};
    const unknown = /^(?:아직\s*)?(?:미정|모르겠어요|(?:잘\s*)?몰라요|고민\s*중|나중에)(?:예요|이에요)?[.! ]*$/;
    const missing = (value,max) => typeof value !== 'string' || !value.trim() || value.length > max || unknown.test(value.trim());
    if (missing(room.location,45)) errors.location = '방이 있는 동네를 입력해 주세요.';
    if (missing(room.targetRoom,80)) errors.targetRoom = '내놓을 방을 80자 이내로 알려주세요.';
    if (values.visitRequested === true && !values.visitAddress?.trim()) errors.address = '방문할 주소를 입력해 주세요.';
  } else if (message.length < 5 || message.length > 1000) errors.message = '궁금한 내용을 5~1,000자로 입력해 주세요. 공백만 입력할 수 없습니다.';
  if (values.consent !== true) errors.consent = '개인정보 수집·이용 안내를 확인한 뒤 동의에 체크해 주세요.';
  return errors;
}
export async function send(endpoint, payload) {
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endpoint)) throw new Error('UNAVAILABLE');
  const response = await fetch(endpoint, {method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(payload),redirect:'follow',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(55000)});
  if (!response.ok || response.type === 'opaque') throw new Error('UNAVAILABLE');
  const result = await response.json();
  if (payload.roomPhoto && result.ok && result.roomPhotoSaved !== true) throw new Error('UNAVAILABLE');
  if (!result.ok || result.requestId !== payload.requestId || result.kind !== payload.kind || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(result.receivedAt || '')) throw new Error(result.code || 'UNAVAILABLE');
  return {requestId:result.requestId, kind:result.kind, receivedAt:result.receivedAt};
}
// The caller must pass the receipt returned by send() after a verified submit.
// The selected topic is used locally and is never included in the Ads event.
export async function recordHostConsultationConversion(receipt, payload) {
  const hostTopics = new Set(['빈방·유휴공간 활용', '공동생활 준비', '가족과 생활규칙']);
  if (payload?.action !== 'submit' || receipt?.kind !== 'consultation'
    || payload.kind !== receipt.kind || payload.requestId !== receipt.requestId
    || !hostTopics.has(payload.topic)) return;
  try { await window.hanjibungTrackConsultationAdsConversion?.(receipt.requestId); }
  catch { /* Measurement must not interrupt a confirmed receipt. */ }
}
function showReceipt(target, receipt) {
  target.replaceChildren();
  const heading = document.createElement('h2'); heading.textContent = '문의가 접수되었습니다';
  const number = document.createElement('p'); number.textContent = `접수번호: ${receipt.requestId}`;
  const time = document.createElement('p'); time.textContent = `접수시각: ${receipt.receivedAt} (한국시간)`;
  target.append(heading, number, time); target.focus();
}
const form = typeof document === 'undefined' ? null : document.querySelector('[data-inquiry]');
if (form) {
  const endpoint = form.dataset.endpoint, kind = form.dataset.inquiry;
  const status = form.querySelector('[data-form-status]'), button = form.querySelector('[type="submit"]');
  const fieldset = form.querySelector('fieldset');
  const errorSummary = form.querySelector('[data-form-errors]');
  if (endpoint) fieldset.disabled = false;
  let requestId = crypto.randomUUID(), busy = false, submitted = false;
  const method = form.elements.contactMethod, contact = form.elements.contact;
  const drafts = {phone:'',email:''};
  let activeMethod = method.value;
  function values() {
    return {...Object.fromEntries(new FormData(form)), consent:form.elements.consent.checked};
  }
  function clearFieldError(name) {
    form.elements[name]?.removeAttribute('aria-invalid');
    const error = form.querySelector(`[data-field-error="${name}"]`);
    if (error) { error.hidden = true; error.textContent = ''; }
    errorSummary.querySelector(`[data-error-field="${name}"]`)?.parentElement.remove();
    if (!errorSummary.querySelector('a')) errorSummary.hidden = true;
  }
  errorSummary.addEventListener('click', event => {
    const link = event.target.closest('[data-error-field]');
    if (!link) return;
    event.preventDefault();
    const invalid = form.elements[link.dataset.errorField];
    invalid.focus(); invalid.scrollIntoView({block:'center',behavior:'instant'});
  });
  method.addEventListener('change', () => {
    drafts[activeMethod] = contact.value;
    const email = method.value === 'email'; contact.type = email ? 'email' : 'tel'; contact.inputMode = email ? 'email' : 'tel'; contact.autocomplete = email ? 'email' : 'tel';
    form.querySelector('[data-contact-label]').textContent = email ? '연락받을 이메일 (필수)' : '연락받을 전화번호 (필수)';
    form.querySelector('#contact-help').textContent = email ? '회신받을 이메일 전체 주소를 입력해 주세요. 전화번호는 입력하지 않아도 됩니다.' : '예: 010-1234-5678. 전화번호 또는 이메일 중 선택한 연락처 하나만 입력해 주세요.';
    activeMethod = method.value;
    contact.value = drafts[activeMethod] || ''; clearFieldError('contact');
  });
  form.addEventListener('input', (event) => {
    if (!busy) requestId = crypto.randomUUID();
    form.querySelector('[data-message-count]').textContent = `${form.elements.message.value.length.toLocaleString('ko-KR')} / 1,000자`;
    const name = event.target.name;
    if (name && event.target.hasAttribute('aria-invalid') && !validateInquiryInput(values(),kind)[name]) clearFieldError(name);
  });
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (busy || submitted || !endpoint) return;
    form.querySelectorAll('[aria-invalid]').forEach(el=>el.removeAttribute('aria-invalid'));
    const errors = validateInquiryInput(values(),kind);
    errorSummary.replaceChildren(); errorSummary.hidden = true;
    form.querySelectorAll('[data-field-error]').forEach(error => { error.hidden = true; error.textContent = ''; });
    status.textContent = '';
    if (Object.keys(errors).length) {
      const heading = document.createElement('h2'); heading.textContent = '아래 항목을 확인해 주세요';
      const hint = document.createElement('p'); hint.textContent = '항목을 누르면 입력할 곳으로 이동합니다. 적은 내용은 그대로 남아 있습니다.';
      const list = document.createElement('ul');
      for (const [name,message] of Object.entries(errors)) {
        const invalid = form.elements[name]; invalid.setAttribute('aria-invalid','true');
        const inline = form.querySelector(`[data-field-error="${name}"]`); inline.textContent = message; inline.hidden = false;
        const item = document.createElement('li'), link = document.createElement('a');
        link.href = `#${invalid.id}`; link.dataset.errorField = name; link.textContent = message;
        item.append(link); list.append(item);
      }
      errorSummary.append(heading,hint,list); errorSummary.hidden = false;
      errorSummary.focus(); errorSummary.scrollIntoView({block:'start',behavior:'instant'}); return;
    }
    const fields = new FormData(form);
    const payload = Object.fromEntries(fields); Object.assign(payload,{action:'submit',kind,requestId,consent:form.elements.consent.checked,consentVersion:form.dataset.consentVersion});
    busy = true; button.disabled = true; button.textContent = '접수 확인 중…'; fieldset.disabled = true; form.setAttribute('aria-busy','true'); status.textContent = '문의 내용을 저장하고 있습니다. 잠시만 기다려 주세요.';
    try {
      const receipt = await send(endpoint,payload); submitted = true; form.reset();
      status.textContent = '문의가 접수되었습니다. 완료 화면으로 이동합니다.';
      await recordHostConsultationConversion(receipt, payload);
      try { sessionStorage.setItem(receiptKey(kind),JSON.stringify(receipt)); }
      catch { showReceipt(status,receipt); return; }
      location.assign(`/${kind}/complete/`);
    } catch (error) {
      button.textContent = '같은 내용으로 다시 보내기';
      status.textContent = error.message === 'SENSITIVE' ? '주민등록번호처럼 보이는 내용은 보내실 수 없습니다. 민감정보를 지운 뒤 다시 보내 주세요.' : error.message === 'CONFLICT' ? '내용이 바뀐 문의입니다. 입력 내용을 한 번 수정한 뒤 다시 보내 주세요.' : '접수 여부를 확인하지 못했습니다. 입력 내용은 남아 있습니다. 다시 보내기를 눌러 확인하거나 전화·이메일로 문의해 주세요. 같은 내용을 그대로 다시 보내면 중복 접수를 방지합니다.';
      if (error.name === 'TimeoutError') status.textContent = '저장 확인 응답이 늦어지고 있습니다. 이미 저장됐을 수 있으니 입력 내용을 바꾸지 말고 다시 보내기를 눌러 접수 여부를 확인해 주세요.';
      status.focus(); status.scrollIntoView({block:'center',behavior:'instant'});
    } finally { busy = false; form.removeAttribute('aria-busy'); button.disabled = submitted; fieldset.disabled = submitted; }
  });
}
const complete = typeof document === 'undefined' ? null : document.querySelector('[data-inquiry-complete]');
if (complete) {
  const kind = complete.dataset.inquiryComplete, status = complete.querySelector('[data-receipt-status]');
  let receipt;
  try { receipt = JSON.parse(sessionStorage.getItem(receiptKey(kind)) || 'null'); } catch { /* private browsing may prohibit storage */ }
  if (receipt?.kind === kind && /^[a-f0-9-]{36}$/.test(receipt.requestId)) {
    status.textContent = '저장된 접수번호를 확인하고 있습니다.';
    send(complete.dataset.endpoint,{action:'status',kind,requestId:receipt.requestId}).then(saved => showReceipt(status,saved)).catch(() => { status.textContent = '현재 접수 확인 정보를 불러오지 못했습니다. 이미 보내셨다면 중복 작성 전에 전화·이메일로 확인해 주세요.'; });
  }
}
