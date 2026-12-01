import assert from "node:assert/strict";
import test from "node:test";
import { offeredRoomFacts, offlineRoomTurn, splitRoomPrivateInput } from "../src/assets/room-description.js";
import { summarizeMarkedRooms } from "../src/assets/room-registration-tools.js";
import { parseContactPhone, formatContactPhone } from "../src/assets/room-contact.js";

test("callback editing accepts autofill and landlines while preserving the leading zero", () => {
  for (const [text, digits, pretty] of [
    ["+82 (0)10 0000 1234", "01000001234", "010-0000-1234"],
    ["０１０ １２３４ １２３４", "01012341234", "010-1234-1234"],
    ["(02) 000-1234", "020001234", "02-000-1234"],
    ["031 000 1234", "0310001234", "031-000-1234"],
    ["02-0000-1234", "0200001234", "02-0000-1234"],
  ]) {
    assert.deepEqual(parseContactPhone(text), {digits, error:""});
    assert.equal(formatContactPhone(text), pretty);
  }
  for (const [text, error] of [[" ", "empty"], ["010-1234", "short"], ["010-123-1234","short"], ["010-0000-1234x","format"], ["02-00000-1234","format"]]) {
    assert.equal(parseContactPhone(text).error, error);
  }
});

test("masked phone choices stay on the device even when two numbers share the same ending", () => {
  const message = "공릉동이에요, 010-0000-1234, +82 (0)10 0001 1234, 끝자리 1234예요";
  const turn = splitRoomPrivateInput(message, {includePhones:true});
  assert.deepEqual(turn.phones, ["01000001234", "01000011234"]);
  assert.equal(turn.phone, "");
  assert.equal(turn.message, "공릉동이에요");
  assert.equal(Object.hasOwn(splitRoomPrivateInput(message), "phones"), false);
});

test("only a room actually offered by the host enters the draft", () => {
  const focus = "targetRoom";
  for (const text of ["집에 방이 세 개예요", "작은방이 둘이에요", "작은방을 내놓을까 해요", "안방은 부모님이 쓰세요"]) {
    assert.deepEqual(offeredRoomFacts(text, focus), {}, text);
  }
  assert.deepEqual(offeredRoomFacts("집에 방이 세 개고 내놓을 건 하나예요", focus), {rooms:"1개", targetRoom:"방 1개"});
  assert.deepEqual(offeredRoomFacts("집에 방이 세 개인데 현관 옆 작은방을 내놓을게요", focus), {targetRoom:"현관 옆 작은방"});
  assert.deepEqual(offlineRoomTurn("작은방 말고 현관 옆방으로 해줘요", focus, ""), {targetRoom:"현관 옆방"});
});

test("mixed contact and room details separate before external interpretation", () => {
  assert.deepEqual(splitRoomPrivateInput("공릉동이에요. 작은방 하나만요, 전화번호는 010-0000-0000이에요"), {
    message:"공릉동이에요. 작은방 하나만요", phone:"01000000000", privateRemoved:true,
  });
  const filtered = splitRoomPrivateInput("제 이름은 김가람입니다, 공릉동이에요, 123동 1234호입니다");
  assert.equal(filtered.message, "공릉동이에요");
  assert.equal(filtered.privateRemoved, true);
  assert.equal(splitRoomPrivateInput("전화번호는 왜 필요해요?").message, "전화번호는 왜 필요해요?");
  assert.equal(splitRoomPrivateInput("010-0000-0000, 010-1111-1111").phone, "");
});

test("the submitted room selection contains only distinct host-provided labels and an offered count", () => {
  assert.deepEqual(summarizeMarkedRooms([{label:"창가 방", point:{x:23,y:14}}, {label:"거실 옆방"}]), {targetRoom:"창가 방, 거실 옆방", rooms:"2개"});
  for (const bad of [[], [{label:"창가 방"},{label:"창가 방"}], [{label:"010-0000-0000"}], [{label:"10동 1000호"}]]) assert.equal(summarizeMarkedRooms(bad), null);
});
