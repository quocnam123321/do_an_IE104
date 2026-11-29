const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const webRoot = path.join(__dirname, "../web");
const page = fs.readFileSync(path.join(webRoot, "pages/quan-tri/tong-quan-quan-tri.html"), "utf8");
const scripts = [...page.matchAll(/src="\.\.\/\.\.\/(assets\/js\/pages\/admin\/[^?"]+)/g)];

function openOverview({ academic, catalog, search = "" }) {
  const view = { innerHTML: "" };
  const warning = {};
  const selectors = { "#admin-view": view, "#admin-overview-warning": warning, ".admin-navigation": {} };
  const bootstraps = { "ie104-academic-data": academic, "ie104-admin-catalog-data": catalog };
  const context = vm.createContext({
    URLSearchParams,
    location: { protocol: "file:", search },
    Date: class extends Date { static now() { return Date.parse("2026-11-29T10:00:00+07:00"); } },
    localStorage: { getItem: () => null },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    setTimeout() {},
    clearTimeout() {},
    addEventListener() {},
    document: {
      body: { dataset: { adminPage: "tong-quan" } },
      getElementById: (id) => bootstraps[id] && { textContent: JSON.stringify(bootstraps[id]) },
      querySelector: (selector) => selectors[selector] ?? null,
      querySelectorAll: () => [],
      addEventListener() {},
    },
  });
  context.window = context;
  for (const [, script] of scripts) {
    vm.runInContext(fs.readFileSync(path.join(webRoot, script), "utf8"), context, { filename: script });
  }
  return { view, warning };
}

const currentTerm = "2026-1";
const otherTerm = "2025-2";
const round = {
  id: "DOT-41", term: currentTerm, name: "Đợt từ PostgreSQL", type: "course",
  start: "2026-11-28T08:00", end: "2026-12-02T17:00", revision: 1,
};
const academic = {
  terms: [currentTerm, otherTerm],
  rounds: [round, { ...round, id: "DOT-42", term: otherTerm },
    { ...round, id: "UIT-2026-1-DA", name: "Nộp đề cương" }],
};
const catalog = {
  topics: ["active", "completed", "open"].map(status => ({ status, term: currentTerm }))
    .concat({ status: "active", term: otherTerm }),
  requests: [
    { id: "DK-123", name: "Hồ sơ mới từ PostgreSQL", date: "2026-11-29T09:30", lecturer: "Giảng viên", status: "registered", term: currentTerm },
    { id: "DX-124", name: "Đề xuất cùng học kỳ", status: "pending", date: "2026-11-28T02:30:00Z", term: currentTerm },
    { id: "DX-125", name: "Đề xuất khác học kỳ", status: "pending", date: "2026-11-28T09:00", term: otherTerm },
  ],
};

function metrics(view) {
  return [...view.innerHTML.matchAll(/<h2><a href="([^"]+)">[^<]+<\/a><\/h2>\s*<p[^>]+><strong>(\d+)<\/strong>/g)]
    .map(([, href, count]) => [href, Number(count)]);
}

test("admin overview builds its four totals and links from the connected page data", () => {
  assert.doesNotMatch(page, /<select\b/);
  const { view, warning } = openOverview({ academic, catalog });
  assert.equal(warning.hidden, true);
  assert.equal(view.hidden, false);
  assert.deepEqual(metrics(view), [
    ["hoc-ky-va-dot-dang-ky.html?status=open&term=2026-1", 2],
    ["de-tai-va-ho-so.html?tab=ho-so&status=pending&term=2026-1", 1],
    ["de-tai-va-ho-so.html?status=active&term=2026-1", 1],
    ["de-tai-va-ho-so.html?status=completed&term=2026-1", 1],
  ]);
  assert.match(view.innerHTML, /chi-tiet-dot-dang-ky\.html\?id=DOT-41&term=2026-1/);
  assert.doesNotMatch(view.innerHTML, /DOT-42/);
  assert.match(view.innerHTML, /id=UIT-2026-1-DA&term=2026-1/);
  assert.match(view.innerHTML, /Đang mở đăng ký<\/dt><dd>1<\/dd>/);
  assert.doesNotMatch(view.innerHTML, /Đã có nhóm đăng ký/);
  assert.match(view.innerHTML, /Hồ sơ mới từ PostgreSQL/);
  assert.match(view.innerHTML, /id=DK-123&amp;term=2026-1/);
  assert.match(view.innerHTML, /<span>Mở<\/span> <time datetime="2026-11-28T08:00\+07:00">28\/11\/2026 · 08:00<\/time>/);
  assert.match(view.innerHTML, /<span>Đóng<\/span> <time datetime="2026-12-02T17:00\+07:00">02\/12\/2026 · 17:00<\/time>/);
  assert.match(view.innerHTML, /datetime="2026-11-29T09:30\+07:00">29\/11\/2026 · 09:30/);
  assert.match(view.innerHTML, /datetime="2026-11-28T02:30:00Z">28\/11\/2026 · 09:30/);
});

test("admin overview links up to four recent requests from the selected term in catalog order", () => {
  const olderRequests = [126, 127, 128].map((id) => ({
    id: `DX-${id}`, name: `Đề xuất ${id}`, lecturer: "Giảng viên", status: "approved",
    date: "2026-11-27", term: currentTerm,
  }));
  const { view } = openOverview({ academic, catalog: { ...catalog, requests: [...catalog.requests, ...olderRequests] } });
  const links = [...view.innerHTML.matchAll(/tab=ho-so&amp;id=([^&]+)&amp;term=2026-1/g)].map(([, id]) => id);
  assert.deepEqual(links, ["DK-123", "DX-124", "DX-126", "DX-127"]);
  assert.match(view.innerHTML, /datetime="2026-11-27">27\/11\/2026<\/time>/);
  for (let index = 0; index < links.length; index++) {
    assert.ok(view.innerHTML.includes(`aria-labelledby="recent-action-${index} recent-title-${index}"`));
  }
});

test("admin overview preserves old term links and distinguishes real empty results from unavailable data", () => {
  const empty = openOverview({ academic, catalog: { topics: [], requests: [] }, search: "?term=2025-2" });
  assert.deepEqual(metrics(empty.view).map(([, total]) => total), [1, 0, 0, 0]);
  assert.ok(metrics(empty.view).every(([url]) => url.endsWith("term=2025-2")));
  assert.equal(empty.warning.hidden, true);

  for (const sources of [{ academic }, { catalog }, { academic, catalog: {} }]) {
    const { view, warning } = openOverview(sources);
    assert.equal(view.hidden, true);
    assert.deepEqual(metrics(view), []);
    assert.match(warning.textContent, /Chưa tải được dữ liệu đồng bộ/);
  }
});
