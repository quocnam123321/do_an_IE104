const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function profile(student) {
  const nodes = new Map();
  function node() {
    return { value: '', textContent: '', disabled: false, open: false, handlers: {},
      setAttribute() {}, removeAttribute() {}, focus() { this.focused = true; },
      addEventListener(name, handler) { this.handlers[name] = handler; },
      querySelectorAll() { return []; },
      showModal() { this.open = true; }, close() { this.open = false; this.handlers.close?.(); }
    };
  }
  const find = id => { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id); };
  const passwordId = student ? 'profile-password-dialog' : 'change-password-dialog';
  const formId = student ? 'profile-password-form' : 'change-password-form';
  const ids = student ? ['profile-password-current', 'profile-password-new', 'profile-password-confirm']
    : ['current-password', 'new-password', 'confirm-new-password'];
  const form = find(formId);
  form.reset = () => ids.forEach(id => { find(id).value = ''; });
  form.querySelector = () => find('password-submit');
  const dialog = find(passwordId); dialog.id = passwordId;
  const feedback = node();
  feedback.querySelector = selector => find('feedback-' + selector);
  const opener = node();
  const context = { IE104: { services: { databaseProfile: {}, accountPassword: {} } },
    window: { addEventListener() {} }, Event: class {},
    document: { createElement: () => feedback, getElementById: find,
      body: { append() {}, classList: { contains: () => student } }, querySelector: () => opener,
      dispatchEvent() {} }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('web/assets/js/services/account-password.js', 'utf8'), context);
  let writes = 0;
  context.IE104.services.accountPassword.change = () => { writes++; throw new Error('Password writes are forbidden in this demo'); };
  vm.runInContext(fs.readFileSync('web/assets/js/pages/common/profile-feedback.js', 'utf8'), context);
  return { find, feedback, opener, form, dialog, ids, writes: () => writes };
}

for (const student of [true, false]) test(`${student ? 'student' : 'lecturer'} database profile validates the demo without changing any credentials`, async () => {
  const ui = profile(student);
  assert.equal(ui.opener.disabled, false);
  const submit = () => ui.form.handlers.submit({ preventDefault() {} });
  await submit();
  assert.equal(ui.feedback.open, false);
  ui.find(ui.ids[0]).value = 'illustration-current';
  ui.find(ui.ids[1]).value = 'illustration-new';
  ui.find(ui.ids[2]).value = 'mismatch';
  await submit();
  assert.equal(ui.feedback.open, false);
  ui.find(ui.ids[2]).value = 'illustration-new';
  await submit();
  assert.equal(ui.feedback.open, true);
  assert.match(ui.find('feedback-p').textContent, /bản demo.*chưa được thay đổi/u);
  assert.equal(ui.writes(), 0);
  assert.ok(ui.ids.every(id => ui.find(id).value === ''));
});
