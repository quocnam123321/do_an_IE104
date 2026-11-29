const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const scripts = path.join(__dirname, "../web/assets/js");
const source = ["pages/admin/sample-data.js", "pages/admin/academic-store.js", "shared/registration-round-ui.js"]
  .map((file) => readFileSync(path.join(scripts, file), "utf8"))
  .join("\n");

test("the registration picker lists only the current term in admin order and keeps the selection on refresh", async () => {
  const time = class extends Date {
    static now() { return Date.parse("2026-11-29T02:36:00Z"); }
  };
  const registrationRound = {
    id: "DOT-06", term: "2026-1", type: "thesis", name: "Đợt do quản trị viên tạo",
    start: "2026-11-28T23:44", end: "2026-11-28T23:45", revision: 1,
  };
  const open = { ...registrationRound, id: "DOT-02", name: "Đợt đang mở",
    start: "2026-11-23T08:00", end: "2026-12-07T23:59" };
  const past = { ...open, id: "UIT-2025-1-DA", term: "2025-1", name: "Đợt học kỳ cũ" };
  const future = { ...open, id: "DOT-07", term: "2026-2", name: "Đợt học kỳ sau" };
  const bootstrap = { terms: ["2026-2", "2026-1", "2025-1"], rounds: [future, registrationRound, open, past] };
  let serverSchedule = bootstrap;
  let refresh;
  let requests = 0;
  let redraws = 0;
  const window = new EventTarget();
  const select = new class extends EventTarget {
    value = "";
    dataset = {};
    replaceChildren(...options) { this.options = options; }
    get selectedOptions() { return this.options.filter((option) => option.value === this.value); }
  }();
  const fields = {
    select, "[data-round-term]": {}, "[data-round-status]": { dataset: {} },
    "[data-round-start]": {}, "[data-round-end]": {},
  };
  const summary = { querySelector: (selector) => fields[selector] };
  const document = Object.assign(new EventTarget(), {
    body: { dataset: {} },
    hidden: false,
    getElementById: () => ({ textContent: JSON.stringify(bootstrap) }),
    querySelector: (selector) => selector.includes("[data-round-summary]") ? summary : null,
  });
  const context = {
    Date: time,
    Event,
    Option: class Option {
      constructor(text, value) { Object.assign(this, { text, value }); }
    },
    document,
    window,
    dispatchEvent: window.dispatchEvent.bind(window),
    localStorage: { getItem: () => null },
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: (callback, delay) => {
      assert.equal(delay, 30_000);
      refresh = callback;
    },
    fetch: async (url, options) => {
      assert.equal(url, "/api/academic");
      assert.equal(options.cache, "no-store");
      requests += 1;
      return { ok: true, json: async () => serverSchedule };
    },
  };
  vm.runInNewContext(source, context);
  window.addEventListener(context.IE104AdminAcademic.updateEvent, () => { redraws += 1; });
  assert.equal(context.IE104AdminAcademic.connected, true);
  assert.deepEqual(Array.from(select.options, (option) => option.value), ["DOT-06", "DOT-02"]);
  assert.equal(select.value, "DOT-02");
  assert.equal(fields["[data-round-term]"].textContent, "HK 1 · 2026–2027");
  assert.equal(context.IE104AdminAcademic.snapshot().rounds.length, 4);
  select.value = "DOT-06";
  select.dispatchEvent(new Event("change"));
  assert.equal(fields["[data-round-status]"].dataset.state, "closed");
  const tick = async () => {
    refresh();
    await new Promise(setImmediate);
  };

  await tick();
  assert.equal(redraws, 0);
  serverSchedule = {
    ...bootstrap,
    rounds: [future, { ...registrationRound, name: "Đợt đã đổi tên", end: "2026-12-02T18:30", revision: 2 }, open, past],
  };
  await tick();
  assert.equal(redraws, 1);
  assert.equal(select.value, "DOT-06");
  assert.deepEqual(Array.from(select.options, (option) => option.value), ["DOT-06", "DOT-02"]);
  const refreshedRound = context.IE104AdminAcademic.snapshot().rounds.find(({ id }) => id === "DOT-06");
  assert.equal(select.selectedOptions[0].text, `Đợt đã đổi tên (${refreshedRound.code ?? refreshedRound.id})`);
  assert.equal(fields["[data-round-end]"].textContent, "18:30 · 02/12/2026");
  assert.equal(fields["[data-round-status]"].dataset.state, "open");

  document.hidden = true;
  await tick();
  assert.equal(requests, 2);
});
