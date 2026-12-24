import assert from 'node:assert/strict';
import test from 'node:test';
import { fromVietnamInputValue, toVietnamInputValue } from '../public/schedule-form.mjs';

test('schedule inputs always display Vietnam local time', () => {
  assert.equal(toVietnamInputValue('2026-12-11T02:00:00Z'), '2026-12-11T09:00');
  assert.equal(toVietnamInputValue('2026-12-11T09:00:00+07:00'), '2026-12-11T09:00');
  assert.equal(toVietnamInputValue('bad-time'), '');
});

test('schedule inputs always save an explicit Vietnam offset', () => {
  assert.equal(fromVietnamInputValue('2026-12-11T09:00'), '2026-12-11T09:00:00+07:00');
  assert.equal(fromVietnamInputValue('2026-12-11T09:00:30'), '2026-12-11T09:00:30+07:00');
  assert.equal(fromVietnamInputValue('bad-time'), 'bad-time');
});
