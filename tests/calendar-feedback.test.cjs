const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
test('Calendar reports completion only when every selected event has a unique successful result', async () => {
  const { calendarSyncComplete: complete } = await import(pathToFileURL(require('node:path').resolve('web/assets/js/calendar-client.js')).href);
  const selected = ['catalog-event', { id: 'personal-event' }, 'requirement:123'];
  const ok = [{ id: 'personal-event', status: 'added' }, { id: 'catalog-event', status: 'existing' }, { id: 'requirement:123', status: 'updated' }];
  assert.equal(complete(selected, ok), true);
  assert.equal(complete(selected, ok.slice(1)), false);
  assert.equal(complete(selected, [...ok.slice(0, 2), { id: 'requirement:123', status: 'failed' }]), false);
  assert.equal(complete(selected, [...ok.slice(0, 2), { id: 'requirement:123', status: 'unknown' }]), false);
  assert.equal(complete(selected, [ok[0], ok[0], ok[2]]), false);
  assert.equal(complete(selected, [...ok.slice(0, 2), { id: 'another-event', status: 'added' }]), false);
  assert.equal(complete(selected, undefined), false);
  assert.equal(complete([], []), false);
});
