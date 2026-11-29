const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const scripts = path.join(__dirname, "../web/assets/js/pages/admin");

function showRequest(request) {
  const view = { innerHTML: "", classList: { add() {} } };
  const fields = {
    "#admin-catalog-warning": {},
    "#admin-catalog-heading": {},
    "#admin-catalog-breadcrumb": { insertAdjacentHTML() {} },
  };
  const context = vm.createContext({
    document: {
      querySelector: (selector) => fields[selector],
      getElementById: () => ({ textContent: JSON.stringify({ topics: [], requests: [request] }) }),
    },
    location: { protocol: "file:" },
    IE104Admin: {
      params: new URLSearchParams({ tab: "ho-so", id: request.id }),
      academic: { termLabel: () => "HK 1 · 2026–2027" },
      badge: (label) => label,
      labels: { pending: "Chờ duyệt" },
      pageUrl: (file) => file,
      escapeHtml: String,
      view,
    },
  });
  for (const file of ["catalog-data.js", "catalog.js"]) {
    vm.runInContext(fs.readFileSync(path.join(scripts, file), "utf8"), context, { filename: file });
  }
  return view.innerHTML;
}

test("admin request details display the linked topic code when opened by a registration or proposal ID", () => {
  const shared = { name: "Đề tài kiểm thử", term: "2026-1", sender: "Sinh viên" };
  for (const request of [
    { ...shared, id: "DK-11111111-1111-4111-8111-111111111111", code: "ISEKTLN-001", type: "registration", status: "registered" },
    { ...shared, id: "DX-22222222-2222-4222-8222-222222222222", code: "ISEDAMH-001", type: "proposal", status: "pending" },
  ]) {
    const html = showRequest(request);
    assert.ok(html.includes(`<dt>Mã đề tài</dt><dd><span translate="no">${request.code}</span></dd>`));
    assert.ok(!html.includes(request.id));
  }
});
