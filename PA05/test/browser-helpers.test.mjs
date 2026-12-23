import assert from 'node:assert/strict';
import test from 'node:test';
import { capSummary, inviteTokenFrom, inviteUrl, parseVnd } from '../public/group-view.mjs';
import { changeAction, formatPeriods, formatVnd, openPeriodLabel, placeHref, readSearchQuery, searchQuery, typeLabel } from '../public/place-search.mjs';
import { buildPlanRequest } from '../public/trip-request-form.mjs';

// The pure parts of the search, place and group pages. The pages only wire
// these to the DOM, and they write data with textContent, never as HTML.

test('the search form becomes a query string with the empty filters left out', () => {
  assert.deepEqual(searchQuery({ q: '  pho ', type: 'street_food', district: '', day: 'mon', time: '19:30', priceLevel: '1' }),
    { ok: true, query: 'q=pho&type=street_food&day=mon&time=19%3A30&priceLevel=1' });
  assert.deepEqual(searchQuery({}), { ok: true, query: '' });
  assert.equal(searchQuery({ day: 'mon' }).ok, false, 'a day needs a time');
  assert.equal(searchQuery({ time: '10:00' }).ok, false, 'a time needs a day');
});

test('a query string read back gives the same form fields, unknown keys dropped', () => {
  assert.deepEqual(readSearchQuery('?type=cafe&district=Qu%E1%BA%ADn%201&day=sat&time=08%3A00&evil=1'),
    { q: '', type: 'cafe', district: 'Quận 1', day: 'sat', time: '08:00', priceLevel: '' });
});

test('opening periods read as times, past midnight marked, a closed day said so', () => {
  assert.equal(formatPeriods([['07:30', '11:30'], ['13:30', '17:00']]), '07:30–11:30, 13:30–17:00');
  assert.equal(formatPeriods([['14:00', '26:00']]), '14:00–02:00 (next day)');
  assert.equal(formatPeriods([]), 'Closed');
});

test('prices, types and detail links', () => {
  assert.equal(formatVnd(60_000), '60.000 ₫');
  assert.equal(formatVnd(0), 'Free');
  assert.equal(typeLabel('religious_site'), 'Religious site');
  assert.equal(placeHref('p001'), '/place.html?id=p001');
});

test('an invite link carries its token in the fragment, which the browser never sends to the server', () => {
  const token = '3f2b8c1e-0d4a-4c55-9a51-7b3f0e2d9c11';
  assert.equal(inviteUrl('https://planner.example', token), `https://planner.example/groups.html#join=${token}`);
  assert.equal(inviteTokenFrom(`#join=${token}`), token);
  assert.equal(inviteTokenFrom('#join=<script>'), null);
  assert.equal(inviteTokenFrom(''), null);
});

test('a VND amount is a whole, non-negative number; thousands separators are allowed', () => {
  assert.equal(parseVnd('1.000.000'), 1_000_000);
  assert.equal(parseVnd('1,500,000'), 1_500_000);
  assert.equal(parseVnd(' 800000 '), 800_000);
  assert.equal(parseVnd('0'), 0);
  for (const bad of ['', '-1', '12.5', 'abc', '1e6', '99999999999999999']) assert.equal(parseVnd(bad), null, bad);
});

test('the cap summary counts set caps and warns when they add up to more than the total', () => {
  const group = { totalCapVnd: 2_000_000, members: [{ userId: 'a', spendingCapVnd: 1_200_000 }, { userId: 'b', spendingCapVnd: 900_000 }, { userId: 'c', spendingCapVnd: null }] };
  assert.deepEqual(capSummary(group), { members: 3, capsSet: 2, capsVnd: 2_100_000, overTotal: true });
});

test('a group trip names its group when the member chose one', () => {
  const fields = { startDate: '2026-12-18', days: '1', dayStart: '08:00', dayEnd: '21:00', interests: [], party: 'group', groupId: 'g-1' };
  assert.equal(buildPlanRequest(fields).body.groupId, 'g-1');
  assert.ok(!('groupId' in buildPlanRequest({ ...fields, groupId: '' }).body));
  assert.ok(!('groupId' in buildPlanRequest({ ...fields, party: 'solo', budgetVnd: '1000' }).body), 'a solo trip has no group');
});

test('a trip carries an optional checked starting place', () => {
  const fields = { startDate: '2027-01-02', days: '1', dayStart: '08:00', dayEnd: '21:00', startPlaceId: 'p014', interests: [], party: 'solo', budgetVnd: '500000' };
  assert.deepEqual(buildPlanRequest(fields).body.request.start, { placeId: 'p014' });
  assert.ok(!('start' in buildPlanRequest({ ...fields, startPlaceId: '  ' }).body.request));
});

test('the open period reads as the day it started, so a late period from the day before is not shown as today', () => {
  assert.equal(openPeriodLabel({ day: 'mon', opens: '13:30', closes: '17:00' }, 'mon'), 'Open Monday 13:30–17:00');
  assert.equal(openPeriodLabel({ day: 'mon', opens: '14:00', closes: '26:00' }, 'tue'), 'Open since Monday 14:00, until 02:00');
  assert.equal(openPeriodLabel({ day: 'fri', opens: '18:00', closes: '26:00' }, 'fri'), 'Open Friday 18:00–02:00 (next day)');
});

test('a list or the time searches at once; a day without a time, or a time without a day, asks for the other', () => {
  const values = { q: '', type: '', district: '', day: 'mon', time: '10:00', priceLevel: '' };
  assert.deepEqual(changeAction('type', values), { search: true });
  assert.deepEqual(changeAction('time', values), { search: true });
  assert.deepEqual(changeAction('day', { ...values, time: '' }), { search: false, hint: 'Choose a time to go with Monday.' });
  assert.deepEqual(changeAction('time', { ...values, day: '' }), { search: false, hint: 'Choose a day to go with the time.' });
  assert.deepEqual(changeAction('day', { ...values, day: '', time: '' }), { search: true }, 'clearing the day searches again');
  assert.deepEqual(changeAction('q', values), { search: false }, 'the name waits for Search or Enter');
});

test('a place open all day, or until midnight, reads that way, not as 00:00 the next day', () => {
  assert.equal(formatPeriods([['00:00', '24:00']]), 'Open 24 hours');
  assert.equal(formatPeriods([['18:00', '24:00']]), '18:00–midnight');
  assert.equal(openPeriodLabel({ day: 'tue', opens: '00:00', closes: '24:00' }, 'tue'), 'Open all day Tuesday');
  assert.equal(openPeriodLabel({ day: 'mon', opens: '18:00', closes: '24:00' }, 'mon'), 'Open Monday 18:00–midnight');
});
