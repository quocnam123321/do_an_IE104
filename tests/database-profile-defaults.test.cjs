const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const sourceRoot = process.env.IE104_TEST_ROOT || process.cwd();
async function readProfile(role, sample, profile) {
  const requests = [];
  const ctx = {
    document: { querySelector: () => ({ content: 'account-id', dataset: { role, sampleIdentity: String(sample) } }) },
    fetch: async (url, options) => { requests.push({ url, options }); return { ok: true, json: async () => ({ profile }) }; },
  };
  vm.createContext(ctx);
  for (const file of ['data/student-profile.js', 'services/profile-api.js']) {
    vm.runInContext(fs.readFileSync(require('node:path').join(sourceRoot, 'web/assets/js', file), 'utf8'), ctx);
  }
  return { state: await ctx.IE104.services.databaseProfile.read(), requests };
}
test('new student and lecturer demo profiles fill every displayed field without writing data', async () => {
  const blank = { name: 'Demo account', email: '', phone: '', expertise: '', revision: 0 };
  for (const [role, keys] of [
    ['student', ['name', 'code', 'email', 'phone', 'faculty', 'major', 'className', 'cohort']],
    ['lecturer', ['name', 'id', 'email', 'phone', 'faculty', 'department', 'degree', 'expertise']],
  ]) {
    const { state, requests } = await readProfile(role, true, blank);
    for (const key of keys) assert.ok(state[key], `${role}: ${key}`);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].options.method, undefined);
    assert.equal(blank.email, '');
  }
});
test('demo defaults preserve saved values and deliberately cleared contact fields', async () => {
  const saved = { name: 'Edited name', email: 'edited@example.com', phone: '', expertise: '', revision: 3, department: 'Edited department' };
  const { state } = await readProfile('lecturer', true, saved);
  for (const key of Object.keys(saved)) assert.equal(state[key], saved[key], key);
  assert.ok(state.faculty);
  const { state: unsaved } = await readProfile('student', true, { ...saved, revision: 0, phone: '0912345678' });
  assert.equal(unsaved.email, saved.email); assert.equal(unsaved.phone, '0912345678');
});
test('real accounts never receive demo contact or academic information', async () => {
  const original = { name: 'Real account', email: '', phone: '', expertise: '', revision: 0 };
  for (const role of ['student', 'lecturer']) {
    const { state } = await readProfile(role, false, original);
    assert.equal(JSON.stringify(state), JSON.stringify(original));
  }
});
