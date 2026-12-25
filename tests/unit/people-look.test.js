import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATE, PART, ROLE, OPT, LOOK, HEAD, CUT, BITS, BODY, worn } from '../../src/shared/people-look.js';

const distinct = (table, from, to) => {
  const codes = Object.values(table);
  assert.equal(new Set(codes).size, codes.length, `distinct: ${codes}`);
  assert.ok(codes.every((c) => Number.isInteger(c) && c >= from && c <= to), `in range: ${codes}`);
};

test("the look table's codes are distinct and in range", () => {
  assert.deepEqual(STATE, { walk: 0, wait: 1, stand: 2, cross: 3, back: 4 });
  distinct(PART, 0, 11);
  assert.equal(Object.keys(PART).length, 12);
  distinct(ROLE, 0, 6);
  distinct(HEAD, 0, LOOK.head - 1);
  distinct(CUT, 0, LOOK.cut - 1);
  assert.deepEqual(LOOK, { skin: 8, hair: 6, head: 7, top: 8, trousers: 3, cut: 3 });
  assert.deepEqual(OPT, { always: 0, head: 1, backpack: 8, boot: 9, cut: 10 });
  const opts = [OPT.always, ...Object.values(HEAD).map((h) => OPT.head + h), OPT.backpack, OPT.boot, ...Object.values(CUT).map((c) => OPT.cut + c)];
  assert.deepEqual(opts, [...Array(13).keys()]);
});

test('each person wears one head, one cut and what its bits say', () => {
  const look = Uint8Array.of(0, 0, 0, 0, 0, 0, 3, 2, HEAD.cap, 1, 0, BITS.boots | (CUT.sweater << 2));
  const on = [...Array(13).keys()].filter((opt) => worn(opt, look, 6));
  assert.deepEqual(on, [OPT.always, OPT.head + HEAD.cap, OPT.boot, OPT.cut + CUT.sweater]);
});

test('the skeleton adds up', () => {
  assert.ok(Math.abs(BODY.hipY - BODY.kneeY - 0.245) < 1e-9, 'thigh');
  assert.ok(Math.abs(BODY.kneeY - BODY.ankleY - 0.246) < 1e-9, 'shank');
  assert.equal(BODY.hipY, 0.515);
  assert.ok(BODY.toeZ < 0 && BODY.heelZ > 0, 'faces -z');
  assert.ok(BODY.shoulderY > BODY.elbowY && BODY.elbowY > BODY.hipY);
});
