import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { callbackAttempt, callbackPayload, submitCallback } from '../src/assets/callback.js';
import { inquiries } from '../src/config/inquiries.mjs';
import { completeRoomTurn, correctionPatch, detailedLocation, extractRoom, offlineRoomTurn, privateText, roomChatPrivate, visitAddressError } from '../src/assets/room-description.js';

const id = 'aa111111-2222-4333-8444-555555555555';
const values = {name:'오프라인 시험',contact:'010-0000-0000',message:'사진 없이 먼저 빈방 활용 상담을 받고 싶습니다.',consent:true,website:''};
const payload = callbackPayload(values, id, inquiries.consentVersion);
const receipt = {requestId:id,kind:'consultation',receivedAt:'2026-10-09 12:00:00'};

test('a host can describe, correct and review a room using a real sentence or a short follow-up',()=>{
  assert.deepEqual(extractRoom('노원구 공릉동 아파트 방 두 개, 12월 1일부터. 월세 45만원, 관리비 5만원, 보증금 500만원. 방 6평에 2층이에요.'),{
    location:'노원구 공릉동',rooms:'2개',availability:'12월 1일부터',rent:'45만원',deposit:'500만원',fee:'5만원',homeType:'아파트',area:'6평',floor:'2층'
  });
  assert.deepEqual(extractRoom('월세는 45만 원 말고 38만 원으로 바꿔줘'),{rent:'38만 원'});
  assert.deepEqual(extractRoom('3개 이상','rooms'),{rooms:'3개 이상'});
  assert.equal(extractRoom('방 두 개 중 하나만 빌려요').rooms,'1개');
  assert.equal(extractRoom('빈 방 두 개인데 하나만 내놓을게요').rooms,'1개');
  assert.equal(extractRoom('방 두 개가 아니라 한 개예요').rooms,'1개');
  assert.equal(extractRoom('월세 45만원, 보증금은 안 받을게요').deposit,'없음');
  assert.equal(extractRoom('일정은 서로 상의해서 정해요','availability').availability,'일정 협의');
  assert.equal(extractRoom('바로 가능하지 않아요','availability').availability,undefined);
  assert.equal(extractRoom('월세 50').rent,undefined);
  assert.deepEqual(extractRoom('공릉동 010-0000-0000'),{});
  assert.equal(extractRoom('월세는 아직 잘 모르겠어요','availability').availability,undefined);
  assert.equal(extractRoom('다가구주택이고 가구도 있어요').location,undefined);
});

test('selecting a room condition accepts short corrections and cannot overwrite unrelated fields',()=>{
  assert.deepEqual(correctionPatch('38만 원이요','rent',{deposit:'38만 원',rooms:'2개'}),{rent:'38만 원'});
  assert.deepEqual(correctionPatch('두 개','rooms',{rooms:'10개',floor:'2층'}),{rooms:'2개'});
  assert.deepEqual(correctionPatch('공릉동 말고 중계동','location',{rooms:'3개'}),{location:'중계동'});
  assert.deepEqual(correctionPatch('다음 달에는 입주가 안 돼요','availability',{},'다음 달부터'),{availability:''});
  assert.deepEqual(correctionPatch('설날이 지난 뒤요','availability',{availability:'설날 이후',fee:'2만 원'}),{availability:'설날 이후'});
  assert.deepEqual(correctionPatch('지워주세요','rent',{}),{rent:''});
  assert.deepEqual(correctionPatch('38','rent',{rent:'38만 원'}),{});
  assert.deepEqual(correctionPatch('보증금 100만 원','rent',{rent:'100만 원'}),{});
  assert.deepEqual(correctionPatch('월세 50','rent',{rent:'50만 원'}),{});
  assert.deepEqual(correctionPatch('월세 40만 원이면 될까요?','rent',{rent:'40만 원'}),{});
  assert.deepEqual(correctionPatch('상세주소 시험길 17','location',{location:'시험길'}),{});
});

test('an incomplete model response can keep clear facts without reviving rejected or hypothetical offers',()=>{
  const details = {location:'공릉동',rooms:'1개',availability:'다음 달',rent:'40만 원'};
  assert.deepEqual(completeRoomTurn('공릉동 아파트에 방 한 개가 있어요. 다음 달 입주 가능하고 월세는 40만 원이에요.','location','',details),{...details,homeType:'아파트'});
  assert.equal(completeRoomTurn('아파트 옆에 방 한 개가 있어요','location','',{}).homeType,undefined);
  assert.deepEqual(completeRoomTurn('공릉동에 방 한 개, 다음 달부터, 월세 40만 원','location','',{rooms:'1개'}),{
    location:'공릉동',rooms:'1개',availability:'다음 달부터',rent:'40만 원',
  });
  assert.deepEqual(completeRoomTurn('공릉동은 아니고 중계동에 방 두 개예요','location','',{location:'중계동'}),{location:'중계동'});
  assert.deepEqual(completeRoomTurn('방 하나에 월세 50만 원이라면 비쌀까요?','rooms','',{}),{});
  assert.deepEqual(completeRoomTurn('집은 방 세 개 중 침실 둘을 내놓아요','rooms','',{rooms:'2개'}),{rooms:'2개'});
  assert.deepEqual(completeRoomTurn('다음 달은 입주가 안 돼요','availability','다음 달부터',{}),{availability:''});
});

test('offline interpretation distinguishes questions and rejected offers from confirmed room terms',()=>{
  assert.deepEqual(offlineRoomTurn('방 두 개는 내어줄 수 없어요.','rooms'),{});
  assert.deepEqual(correctionPatch('방 두 개는 내어줄 수 없어요.','rooms'),{});
  assert.deepEqual(offlineRoomTurn('월세 80만 원이면 될까요?','location'),{});
  assert.deepEqual(offlineRoomTurn('월세 45만 원 말고 38만 원','rent'),{rent:'38만 원'});
  assert.deepEqual(offlineRoomTurn('보증금은 안 받을게요','deposit'),{deposit:'없음'});
  assert.deepEqual(offlineRoomTurn('다음 달에는 입주가 안 돼요','availability','다음 달부터'),{availability:''});
  assert.equal(roomChatPrivate('공릉동, 연락처 공일공 일이삼사 오육칠팔'),true);
});

test('Korean telephone autofill and same-content retries work in both public intake forms',()=>{
  const seal=(contact,photo)=>callbackAttempt({...callbackPayload({...values,contact},undefined,inquiries.consentVersion),...(photo?{roomPhoto:photo}:{})});
  const first=seal('+82 (0)10 0000 0000');
  assert.equal(first.contact,'01000000000');
  assert.equal(seal('０１０．１２３４．５６７８').contact,'01012345678');
  assert.equal(seal('02) 000-0000').contact,'020000000');
  assert.equal(seal('+44 20 1234 5678').contact,'+44 20 1234 5678');
  const fresh=callbackPayload({...values,contact:'01000000000'},undefined,inquiries.consentVersion);
  assert.equal(callbackAttempt(fresh,first).requestId,first.requestId);
  assert.notEqual(callbackAttempt({...fresh,message:'다른 방을 소개할게요.'},first).requestId,first.requestId);
  const withPhoto=callbackAttempt({...fresh,roomPhoto:'photo-a'},first);
  assert.notEqual(withPhoto.requestId,first.requestId);
  assert.equal(callbackAttempt({...fresh,roomPhoto:'photo-a'},withPhoto).requestId,withPhoto.requestId);
  assert.notEqual(callbackAttempt(fresh,withPhoto).requestId,withPhoto.requestId);
});

test('a rejected or unrelated date is not offered as an available move-in date',()=>{
  const answer = (text, previous = '') => extractRoom(text, 'availability', previous).availability;
  assert.equal(answer('공릉동에 방 한 칸 있어요. 다음 달은 입주가 안 돼요. 입주일은 협의하고 싶어요.'), '일정 협의');
  assert.equal(answer('다음 달에는 입주가 안 돼요'), undefined);
  assert.equal(answer('다음 달에는 입주가 안 돼요', '다음 달부터'), '');
  assert.equal(answer('다음 달에는 입주가 안 돼요', '12월 12일'), undefined);
  assert.equal(answer('12월은 어렵고 1월부터 가능해요', '12월'), '1월부터');
  assert.equal(answer('5월 1일 말고 5월 20일부터 입주 가능해요'), '5월 20일부터');
  assert.equal(answer('입주는 협의하고 월세는 다음 달부터 받아요'), '일정 협의');
  assert.equal(answer('월세는 12월부터 40만 원이에요'), undefined);
  assert.equal(answer('10월에 수리하고 11월에 입주 가능해요'), '11월');
  assert.equal(answer('2월 30일에 입주해요'), undefined);
  assert.equal(answer('2027-02-29'), undefined);
  assert.equal(answer('2028.02.29'), '2028.02.29');
  assert.equal(answer('다음 달부터 가능하고 월세는 40만 원이에요'), '다음 달부터');
});

test('addresses and contact details belong to the private confirmation step',()=>{
  for(const detail of ['시험길 17', '시험길 17이에요', '시험동 산 10-2', '108동 302호', '301호']) {
    assert.ok(detailedLocation(detail), detail);
    assert.deepEqual(extractRoom(detail, 'location'), {});
  }
  for(const phone of ['010-0000-0000','02-000-0000','+82 10 0000 0000','０１０－００００－００００']) {
    assert.ok(privateText(phone));
    assert.deepEqual(extractRoom('공릉동 '+phone), {});
    assert.ok(visitAddressError(phone));
  }
  for(const text of ['공릉동 12월 입주 가능', '공릉동 2개', '7호선 공릉역 2번 출구', '3층']) assert.equal(detailedLocation(text),false,text);
  assert.equal(extractRoom('공릉역 2번 출구').location,'공릉역');
  for(const text of ['', '공릉동','서울 노원구 상계1동','공릉역 2번 출구']) assert.ok(visitAddressError(text));
  for(const text of ['시험길 17', '시험동 산 10-2', '시험아파트 108동 302호']) assert.equal(visitAddressError(text),'');
});

test('callback is compatible with the existing server and requires real consent and contact',async()=>{
  const code = await readFile(new URL('../integrations/inquiries/Code.gs',import.meta.url),'utf8');
  const context = vm.createContext({}); vm.runInContext(code,context);
  const normalized = context.validateInquiry(payload);
  assert.equal(normalized.kind,'consultation');
  assert.equal(normalized.topic,'빈방·유휴공간 활용');
  assert.equal(normalized.message,values.message);
  assert.equal(normalized.contactMethod,'phone');
  assert.equal('photos' in payload,false);
  for(const patch of [{consent:false},{consentVersion:'wrong'},{contact:'invalid'},{message:'짧음'},{website:'robot'}]) {
    assert.throws(()=>context.validateInquiry({...payload,...patch}));
  }
});

test('optional name and visit use a structured retry-stable registration including Korean-formatted contacts',()=>{
  const values={location:'공릉동',targetRoom:'현관 옆 방',contact:'+82 (0)10 0000 0000',consent:true};
  const build=extra=>callbackPayload({...values,...extra},undefined,inquiries.registrationVersion,true);
  const first=callbackAttempt(build({}));
  assert.equal(first.contact,'01000000000');
  assert.equal(first.name,'');
  assert.deepEqual(first.room,{location:'공릉동',targetRoom:'현관 옆 방'});
  assert.equal(callbackAttempt(build({address:'시험길 4'}),first).requestId,first.requestId);
  assert.notEqual(callbackAttempt(build({availability:'바로 가능'}),first).requestId,first.requestId);
  const visit=callbackAttempt(build({visitRequested:true,address:'시험길 4',visitTime:'주말'}),first);
  assert.notEqual(visit.requestId,first.requestId);
  assert.equal(callbackAttempt(build({visitRequested:true,address:'시험길 4',visitTime:'주말'}),visit).requestId,visit.requestId);
  assert.notEqual(callbackAttempt(build({visitRequested:true,address:'시험길 4'}),visit).requestId,visit.requestId);
});

test('callback tracks only after a matching saved receipt, and retry preserves its ID',async(t)=>{
  const tracked=[]; const sent=[];
  globalThis.window={hanjibungTrackConsultationAdsConversion:async requestId=>tracked.push(requestId)};
  t.after(()=>{delete globalThis.window;});
  const fetchStub=t.mock.method(globalThis,'fetch',async(_url,options)=>{
    sent.push(JSON.parse(options.body));
    return {ok:true,type:'basic',json:async()=>({ok:false})};
  });
  await assert.rejects(submitCallback(inquiries.endpoint,payload));
  assert.deepEqual(tracked,[]);
  for(const bad of [{...receipt,requestId:'wrong'},{...receipt,kind:'partnership'},{...receipt,receivedAt:'invalid'}]) {
    fetchStub.mock.mockImplementation(async()=>({ok:true,type:'basic',json:async()=>({ok:true,...bad})}));
    await assert.rejects(submitCallback(inquiries.endpoint,payload));
    assert.deepEqual(tracked,[]);
  }
  fetchStub.mock.mockImplementation(async(_url,options)=>{
    sent.push(JSON.parse(options.body));
    return {ok:true,type:'basic',json:async()=>({ok:true,...receipt})};
  });
  assert.deepEqual(await submitCallback(inquiries.endpoint,payload),receipt);
  assert.deepEqual(tracked,[id]);
  assert.deepEqual(sent.map(p=>p.requestId),[id,id]);
  assert.deepEqual(sent[0],sent[1]);
  const calls=fetchStub.mock.callCount();
  await assert.rejects(submitCallback(inquiries.endpoint,{...payload,consent:false}));
  assert.equal(fetchStub.mock.callCount(),calls);
});

test('the two intake forms have distinct fields and the existing diagnosis keeps its inputs',async()=>{
  const page = async path => readFile(new URL('../dist/' + path + '/index.html',import.meta.url),'utf8');
  const consultation=await page('consultation'), registration=await page('rooms/register'), diagnosis=await page('reservation');
  for(const [html,kind] of [[consultation,'consultation'],[registration,'registration']]){
    assert.equal((html.match(/<form\b/g)||[]).length,1);
    assert.ok(html.includes('data-intake="'+kind+'"'));
    assert.ok(html.includes(inquiries.endpoint));
    assert.match(html,/<fieldset disabled>/);
    assert.match(html,/상담 종료일로부터 최대 1년간/);
    if(kind==="consultation") assert.doesNotMatch(html,/type="file"/);
    else assert.match(html,/<input[^>]+type="file"[^>]+accept="image\/jpeg,image\/png,image\/webp"/);
  }
  assert.match(consultation,/<textarea[^>]+name="message"/);
  for(const field of ['location','rooms','availability']){
    assert.ok(registration.includes('name="'+field+'"'));
    assert.ok(!consultation.includes('name="'+field+'"'));
  }
  assert.doesNotMatch(diagnosis,/data-callback-form|data-open-callback|consultation-trigger/);
  assert.match(diagnosis,/class="inquiry-form"/);
  assert.match(diagnosis,/href="\/consultation\/"/);
  assert.match(diagnosis,/상담 완료 후 90일 이내/);
  const redirect=diagnosis.match(/<script data-legacy-entry>([\s\S]*?)<\/script>/)[1];
  let destination;
  vm.runInNewContext(redirect,{URL,window:{location:{href:'https://hanjibung.kr/reservation/?consultation=quick&utm_source=naver#quick-consultation',replace:url=>{destination=url;}}}});
  assert.equal(destination,'https://hanjibung.kr/consultation/?utm_source=naver#quick-consultation');
});

test('room registration has one explicit submission after the accessible phone and review steps', async () => {
  const html = await readFile(new URL('../dist/rooms/register/index.html', import.meta.url), 'utf8');
  const panels = [...html.matchAll(/<section\b([^>]*\bdata-room-step="([^"]+)"[^>]*)>([\s\S]*?)<\/section>/g)];
  assert.deepEqual(panels.map(panel => panel[2]), ['story', 'phone', 'review']);
  for (const [index, [, attributes, , body]] of panels.entries()) {
    assert.equal(/\bhidden\b/.test(attributes), index > 0);
    const label = attributes.match(/aria-labelledby="([^"]+)"/)[1];
    assert.ok(body.includes('id="' + label + '"'));
    assert.equal((body.match(/type="submit"/g) || []).length, index === 2 ? 1 : 0);
  }
  const phone = panels[1][3];
  assert.match(phone, /<label for="rr-contact">/);
  const numberInput = phone.match(/<input\b[^>]*\bname="contact"[^>]*>/)[0];
  for (const attribute of ['type="tel"', 'inputmode="tel"', 'autocomplete="tel"']) assert.ok(numberInput.includes(attribute));
  assert.match(panels[2][3], /name="consent"[^>]*required/);
});

test('registration accepts room details in the existing sheet contract and measures a separate confirmed event',async(t)=>{
  const form={...values,location:'공릉동',rooms:'1개',availability:'일정 협의'};
  const data=callbackPayload(form,id,inquiries.consentVersion,true);
  const ctx=vm.createContext({});
  vm.runInContext(await readFile(new URL('../integrations/inquiries/Code.gs',import.meta.url),'utf8'),ctx);
  const normalized=ctx.validateInquiry(data);
  assert.equal(normalized.topic,'방 등록');
  assert.equal(normalized.message,'동네: 공릉동\n남는 방: 1개\n입주 가능 시기: 일정 협의');
  assert.throws(()=>ctx.validateInquiry({...data,consent:false}));
  const events=[], ads=[];
  globalThis.document={querySelector:()=>({dataset:{analyticsId:'G-58PJ9VG8GC'}})};
  globalThis.window={gtag:(...args)=>events.push(args),hanjibungTrackConsultationAdsConversion:key=>ads.push(key)};
  t.after(()=>{delete globalThis.document; delete globalThis.window;});
  t.mock.method(globalThis,'fetch',async()=>({ok:true,type:'basic',json:async()=>({ok:true,...receipt})}));
  await submitCallback(inquiries.endpoint,data);
  assert.deepEqual(events,[['event','room_registration_complete',{send_to:'G-58PJ9VG8GC'}]]);
  assert.deepEqual(ads,[]);
});
