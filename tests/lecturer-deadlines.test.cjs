const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const scriptRoot = path.resolve('web/assets/js');

function load(context, modules) {
  for (const name of modules) vm.runInContext(fs.readFileSync(path.join(scriptRoot, name), 'utf8'), context, { filename: name });
  return context.IE104;
}

function seededCalendar() {
  const saved = new Map();
  const context = vm.createContext({ URL, URLSearchParams, location: { protocol: 'http:' },
    localStorage: { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) } });
  context.window = context;
  const app = load(context, [
    'data/mock-data.js', 'data/proposal-actors.js', 'data/student-projects.js', 'data/student-progress.js',
    'data/student-deadlines.js', 'data/student-evaluations.js', 'data/teaching-data.js',
    'services/storage.js', 'shared/validation.js', 'services/registration-service.js',
    'services/approved-project-service.js', 'services/project-team-service.js', 'services/project-progress-service.js',
    'services/teaching-service.js', 'services/student-submissions-service.js',
    'uit-lecturer-catalog.js', 'shared/topic-identity.js', 'data/lecturer-topics.js', 'data/lecturer-merge-catalog.js',
    'data/student-uit-catalog.js', 'data/student-web-submissions.js', 'services/lecturer-topic-service.js',
    'services/deadline-service.js', 'services/lecturer-deadline-service.js',
  ]);
  // This fixture has no IndexedDB; uploads are covered by the dedicated submission tests.
  app.services.studentSubmissions.readUploads = async () => [];
  return app;
}

test('lecturer calendar uses the supervised workspaces and the same deadlines as students', async () => {
  const app = seededCalendar();
  const { projects, warning } = await app.services.lecturerDeadlines.getCalendarState();
  assert.equal(warning, '');
  assert.ok(projects.length > 0);
  assert.equal(new Set(projects.map(project => project.id)).size, projects.length);
  const students = await app.services.deadlines.getActiveDeadlines();
  for (const project of projects) {
    const state = app.services.lecturerTopics.workspaceState(project.id);
    assert.equal(state.project.status, 'dang-thuc-hien');
    const student = students.find(item => item.id === project.id);
    for (const event of project.events) {
      assert.equal(new URL(event.detailUrl, 'http://example.test/').pathname, '/chi-tiet-de-tai-dang-huong-dan-giang-vien.html');
      assert.equal(new URL(event.detailUrl, 'http://example.test/').searchParams.get('project'), project.id);
      const sameEvent = student?.events.find(item => item.id === event.id);
      if (sameEvent) assert.equal(Date.parse(event.due), Date.parse(sameEvent.due));
      if (event.kind === 'submission') {
        const requirement = state.requirements.find(item => event.id === `${project.id}--${item.id}`);
        assert.ok(requirement);
        assert.equal(Date.parse(event.due), Date.parse(requirement.deadline));
        assert.equal(new URL(event.detailUrl, 'http://example.test/').hash, '#bai-nop');
      }
    }
  }
});

function controlledCalendar() {
  const active = { id: 'OWNED', workspaceId: 'OWNED', title: 'Đề tài đang hướng dẫn', status: 'dang-thuc-hien', finalReportDate: '2030-01-05' };
  const completed = { id: 'DONE', workspaceId: 'DONE', title: 'Đề tài hoàn thành', status: 'hoan-thanh' };
  const state = { project: active, team: { members: [] }, submissionsLocked: false, requirements: [], submissions: [] };
  const services = {
    lecturerTopics: { list: () => [active, completed], isListedInSupervisedTab: () => true,
      detailUrl: project => `chi-tiet-de-tai-dang-huong-dan-giang-vien.html?project=${project.id}`,
      workspaceState: () => state, supervisedParticipants: () => ({ label: 'Nhóm đang hướng dẫn' }) },
    teaching: { listSupervisedProjects: () => [{ project: active }, { project: completed }] },
    studentSubmissions: { readUploads: async () => [], visibleSubmissions: (_, saved, uploads) => [...uploads, ...saved] },
  };
  const app = load(vm.createContext({ IE104: { data: {}, services } }), ['services/lecturer-deadline-service.js']);
  return { app, state, services };
}

test('lecturer statuses use the latest submission, exclude deleted requirements and update edited deadlines', async () => {
  const { app, state } = controlledCalendar();
  state.requirements = [
    { id: 'pending', title: 'Chưa nộp', deadline: '2099-01-01T23:59+07:00' },
    { id: 'late', title: 'Quá hạn', deadline: '2000-01-01T23:59+07:00' },
    { id: 'locked', title: 'Khóa', deadline: '2099-01-01T23:59+07:00', locked: true },
    { id: 'submitted', title: 'Có bài', deadline: '2099-01-01T23:59+07:00' },
    { id: 'deleted', title: 'Đã xóa', deadline: '2099-01-01T23:59+07:00', deletedAt: '2026-01-01' },
  ];
  state.submissions = [
    { requirementId: 'submitted', submittedAt: '2026-01-01T00:00Z', feedback: 'Bản cũ' },
    { requirementId: 'submitted', submittedAt: '2026-01-02T00:00Z' },
  ];
  const read = async () => (await app.services.lecturerDeadlines.getCalendarState()).projects[0].events;
  const events = await read();
  const byId = new Map(events.map(event => [event.id, event]));
  assert.equal(byId.get('OWNED--pending').status, 'pending');
  assert.equal(byId.get('OWNED--late').status, 'overdue');
  assert.equal(byId.get('OWNED--locked').status, 'locked');
  assert.equal(byId.get('OWNED--submitted').status, 'awaiting');
  assert.equal(byId.has('OWNED--deleted'), false);
  state.submissions[1].feedback = 'Phản hồi mới';
  state.requirements[0].deadline = '2099-01-02T01:30:00Z';
  const changed = await read();
  assert.equal(changed.find(event => event.id === 'OWNED--submitted').status, 'responded');
  assert.equal(changed.find(event => event.id === 'OWNED--pending').due, '2099-01-02T08:30:00+07:00');
  assert.equal((await app.services.lecturerDeadlines.getCalendarState()).projects.length, 1);
});

test('calendar shows partial-load warnings instead of claiming there are no deadlines', async () => {
  const { app, services } = controlledCalendar();
  services.lecturerTopics.workspaceState = () => { throw new Error('Source unavailable'); };
  const { projects, warning } = await app.services.lecturerDeadlines.getCalendarState();
  assert.equal(projects.length, 0);
  assert.match(warning, /Không tải được hạn của 1 đề tài/);
});

test('local file-read failure keeps known deadlines and reports the incomplete submission status', async () => {
  const { app, state, services } = controlledCalendar();
  state.requirements = [{ id: 'req', title: 'Yêu cầu từ dữ liệu dùng chung', deadline: '2099-01-01T23:59+07:00' }];
  services.studentSubmissions.readUploads = async () => { throw new Error('IndexedDB unavailable'); };
  const result = await app.services.lecturerDeadlines.getCalendarState();
  assert.equal(result.projects[0].events.length, 2);
  assert.equal(result.projects[0].events.find(event => event.kind === 'submission').status, 'unknown');
  assert.match(result.warning, /Không tải được hạn của 1 đề tài/);
});

test('calendar page assets, labels and local navigation targets resolve', () => {
  const { load } = require('../server/node_modules/cheerio');
  const filename = path.resolve('web/pages/giang-vien/lich-han-nop.html');
  const $ = load(fs.readFileSync(filename, 'utf8'));
  const ids = new Set();
  $('[id]').each((_, element) => {
    const id = $(element).attr('id');
    assert.equal(ids.has(id), false, `Duplicate id: ${id}`);
    ids.add(id);
  });
  $('script[src], link[href], img[src], a[href]').each((_, element) => {
    const target = $(element).attr('src') || $(element).attr('href');
    if (/^(https?:|mailto:|tel:)/.test(target)) return;
    const [relative] = target.split(/[?#]/);
    const file = relative ? path.resolve(path.dirname(filename), relative) : filename;
    assert.equal(fs.existsSync(file), true, target);
    if (target.startsWith('#')) assert.equal(ids.has(target.slice(1)), true, target);
  });
  $('label[for]').each((_, element) => assert.ok(ids.has($(element).attr('for'))));
  assert.equal($('[data-calendar-role="lecturer"]').length, 1);
  assert.equal($('.breadcrumb .main-nav__item').length, 0);
});

test('every lecturer header links to the calendar and only the calendar marks that link current', () => {
  const { load } = require('../server/node_modules/cheerio');
  const folder = path.resolve('web/pages/giang-vien');
  for (const filename of fs.readdirSync(folder).filter(name => name.endsWith('.html'))) {
    const $ = load(fs.readFileSync(path.join(folder, filename), 'utf8'));
    const link = $('.main-nav a[href="lich-han-nop.html"]');
    assert.equal(link.length, 1, filename);
    assert.equal(link.attr('aria-current'), filename === 'lich-han-nop.html' ? 'page' : undefined, filename);
  }
});
