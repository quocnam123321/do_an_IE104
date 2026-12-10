(() => {
  const month = document.getElementById('deadline-month');
  const topic = document.getElementById('deadline-topic');
  const calendar = document.querySelector('.calendar-table');
  if (!calendar || !month) return;
  const pendingRegions = calendar.closest('.deadline-calendar').querySelectorAll('[data-content-pending]');
  const loadStatus = document.getElementById('calendar-load-status');
  const lecturerCalendar = document.body.dataset.calendarRole === 'lecturer';
  const deadlineService = globalThis.IE104?.services?.[lecturerCalendar ? 'lecturerDeadlines' : 'deadlines'];
  const databaseCalendar = Boolean(globalThis.IE104?.proposalDatabase);

  let today = calendar.querySelector('time[aria-current="date"]')?.dateTime ?? deadlineService.today();
  if ((databaseCalendar || lecturerCalendar) && deadlineService) {
    today = deadlineService.today();
    month.value = today.slice(0, 7);
  }
  if (databaseCalendar && loadStatus) {
    loadStatus.textContent = 'Đang tải…';
    loadStatus.hidden = false;
  }
  const pickers = globalThis.IE104?.ui;
  const topicPicker = pickers?.proposalPickers?.enhanceSelect(topic);
  const monthPicker = pickers?.proposalDatePicker?.enhanceDate(month, { todayValue: () => today });
  const demoNow = Date.parse(`${today}T12:00:00+07:00`);
  const preview = document.getElementById('calendar-preview');
  const overflow = document.getElementById('calendar-overflow');
  const overflowList = overflow?.querySelector('.calendar-overflow__list');
  const overflowClose = overflow?.querySelector('.calendar-preview__close');
  const canPreview = typeof preview?.showPopover === 'function' && !!overflowList;
  const scrollArea = calendar.closest('.calendar-scroll');
  const narrowScreen = window.matchMedia('(max-width: 40rem)');
  const submissionStatuses = {
    pending: { label: 'Chưa nộp', action: 'Nộp bài', target: 'upload' },
    overdue: { label: 'Quá hạn', action: 'Nộp bài', target: 'upload' },
    locked: { label: 'Đã khóa nhận bài' },
    submitted: { label: 'Đã nộp', action: 'Xem bài đã nộp', target: 'submitted' },
    awaiting: { label: 'Chờ phản hồi', action: 'Xem bài đã nộp', target: 'submitted' },
    responded: { label: 'Đã phản hồi', action: 'Xem phản hồi', target: 'feedback' },
  };
  if (lecturerCalendar) {
    Object.assign(submissionStatuses, {
      pending: { label: 'Chưa có bài nộp', action: 'Xem bài nộp' },
      overdue: { label: 'Quá hạn · Chưa có bài nộp', action: 'Xem bài nộp' },
      locked: { label: 'Đã khóa nhận bài', action: 'Xem bài nộp' },
      awaiting: { label: 'Có bài nộp · Chờ phản hồi', action: 'Xem bài nộp' },
      responded: { label: 'Đã phản hồi', action: 'Xem bài nộp' },
      unknown: { label: 'Chưa xác định bài nộp', action: 'Xem bài nộp' },
    });
  }
  const topicStatuses = {
    'in-progress': 'Đang thực hiện',
    completed: 'Hoàn thành',
  };
  const eventsPerCell = 2;
  const maxAdditionalDeadlines = 4;
  const title = preview?.querySelector('h3');
  const closeButton = preview?.querySelector('.calendar-preview__close');
  const statusBadge = preview?.querySelector('.calendar-preview__status');
  const deadline = preview?.querySelector('.calendar-preview__deadline time');
  const deadlineLabel = document.getElementById('calendar-preview-deadline-label');
  const topicName = preview?.querySelector('.calendar-preview__topic');
  const submittedNote = preview?.querySelector('.calendar-preview__submitted');
  const detailsAction = preview?.querySelector('.calendar-preview__details');
  const primaryAction = preview?.querySelector('.calendar-preview__primary');
  const topics = new Map(Array.from(topic?.options ?? [], (option) => [option.value, option]));
  let detailTrigger;
  let overflowTrigger;
  let positionFrame = 0;
  let displayedMonth = month.value;
  let displayedTopic = topic?.value;
  let refreshExport;
  let refreshExportCatalog;

  const sampleEvents = Array.from(calendar.querySelectorAll('.calendar-event'), (element) => {
    const { topic: topicId, status, submitted, deadline: due } = element.dataset;
    const dueTime = Date.parse(due);
    return {
      id: `${topicId}--${element.classList.contains('calendar-event--submission') ? element.hash.slice(1) : 'deadline'}`,
      date: element.closest('td').querySelector('time').dateTime,
      topicId,
      status: status === 'pending' && dueTime < demoNow ? 'overdue' : status,
      due,
      dueTime,
      submitted,
      name: element.querySelector('.calendar-event__title').textContent.trim(),
      element,
    };
  }).sort((first, second) => first.dueTime - second.dueTime);
  let events = databaseCalendar ? [] : sampleEvents;
  let activeEvents = [];
  let activeProjects = [];
  let activeSnapshot;
  const eventsByDate = new Map();
  const projectPage = new URL(lecturerCalendar
    ? 'chi-tiet-de-tai-dang-huong-dan-giang-vien.html' : 'chi-tiet-de-tai-sinh-vien.html', location.href);

  function hasProjectLink(event, projectIds) {
    const link = event.detailUrl ?? event.element?.href;
    if (!link) return false;
    try {
      const url = new URL(link, projectPage);
      if (lecturerCalendar) {
        const expected = projectIds.get(event.topicId);
        return expected && url.origin === expected.origin && url.pathname === expected.pathname && url.search === expected.search;
      }
      const id = url.searchParams.get('project');
      return url.origin === projectPage.origin && url.pathname === projectPage.pathname &&
        projectIds.has(id) && (!event.detailUrl || id === event.topicId);
    } catch {
      return false;
    }
  }

  function indexEvents() {
    eventsByDate.clear();
    const projects = lecturerCalendar ? activeProjects : deadlineService?.listLinkedProjects() ?? [];
    const projectIds = lecturerCalendar
      ? new Map(projects.map(project => [project.id, new URL(project.detailUrl, projectPage)]))
      : new Set(projects.map(project => project.id));
    const merged = new Map([...events, ...activeEvents].filter(event => hasProjectLink(event, projectIds))
      .map(event => [event.id, event]));
    const topicsWithSubmissions = new Set();
    for (const event of [...merged.values()].sort((first, second) => first.due.localeCompare(second.due))) {
      if (!eventsByDate.has(event.date)) eventsByDate.set(event.date, []);
      eventsByDate.get(event.date).push(event);
      if (lecturerCalendar || event.kind === 'submission' || event.element?.classList.contains('calendar-event--submission')) {
        topicsWithSubmissions.add(event.topicId);
      }
    }
    for (const [id, option] of topics) {
      option.hidden = id !== '' && !topicsWithSubmissions.has(id);
    }
    topicPicker?.close();
  }
  indexEvents();

  function formatTime(dateTime) {
    const [year, monthNumber, day] = dateTime.slice(0, 10).split('-');
    const date = `${day}/${monthNumber}/${year}`;
    return dateTime.length > 10 ? `${dateTime.slice(11, 16)} · ${date}` : date;
  }

  function matchesTopic(event) {
    return !displayedTopic || event.topicId === displayedTopic;
  }

  function linkedPage(event, target) {
    const url = new URL(event.element.href);
    url.hash = target;
    return url.href;
  }

  function requirementPage(event, action) {
    const url = new URL(event.detailUrl, location.href);
    url.searchParams.set('requirement', event.requirementId);
    if (action) url.searchParams.set('submissionAction', action);
    if (action === 'feedback' && event.submissionId) url.searchParams.set('submission', event.submissionId);
    return url.href;
  }

  function closePreview(restoreFocus = false) {
    if (!detailTrigger) return;
    const trigger = detailTrigger;
    detailTrigger = null;
    trigger.setAttribute('aria-expanded', 'false');
    if (preview.matches(':popover-open')) preview.hidePopover();
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }

  function closeOverflow(restoreFocus = false) {
    if (!overflowTrigger) return;
    if (overflowList.contains(detailTrigger)) closePreview();
    const trigger = overflowTrigger;
    overflowTrigger = null;
    trigger.setAttribute('aria-expanded', 'false');
    if (overflow.matches(':popover-open')) overflow.hidePopover();
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }

  function anchorVisible(anchor, clippingArea) {
    const area = clippingArea.getBoundingClientRect();
    return anchor.right > Math.max(0, area.left)
      && anchor.left < Math.min(document.documentElement.clientWidth, area.right)
      && anchor.bottom > Math.max(0, area.top)
      && anchor.top < Math.min(window.innerHeight, area.bottom);
  }

  function placePopover(panel, anchor, preferLeft, parent) {
    const edge = 12;
    const gap = 12;
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = window.innerHeight;
    const bounds = parent ?? anchor;
    panel.dataset.side = narrowScreen.matches ? 'sheet' : 'right';
    const { width, height } = panel.getBoundingClientRect();
    const leftFits = bounds.left >= width + edge + gap;
    const rightFits = viewportWidth - bounds.right >= width + edge + gap;
    let left;
    let top;

    if (!narrowScreen.matches && (leftFits || rightFits)) {
      const side = leftFits && (preferLeft || !rightFits) ? 'left' : 'right';
      const midpoint = (anchor.top + anchor.bottom) / 2;
      left = side === 'left' ? bounds.left - width - gap : bounds.right + gap;
      top = Math.max(edge, Math.min(midpoint - height / 2, viewportHeight - height - edge));
      panel.dataset.side = side;
      panel.style.setProperty('--preview-caret', `${Math.max(18, Math.min(midpoint - top, height - 18))}px`);
    } else if (parent && (parent.top >= height + edge + gap || viewportHeight - parent.bottom >= height + edge + gap)) {
      left = Math.max(edge, Math.min(parent.left, viewportWidth - width - edge));
      top = parent.top >= height + edge + gap ? parent.top - height - gap : parent.bottom + gap;
      panel.dataset.side = 'stack';
    } else {
      panel.dataset.side = 'sheet';
      return;
    }

    panel.style.setProperty('--preview-x', `${left}px`);
    panel.style.setProperty('--preview-y', `${top}px`);
  }

  function placePopovers() {
    if (overflowTrigger && overflow.matches(':popover-open')) {
      const anchor = overflowTrigger.getBoundingClientRect();
      if (anchorVisible(anchor, scrollArea)) {
        overflow.style.setProperty('--calendar-event-width', `${anchor.width}px`);
        placePopover(overflow, anchor, overflowTrigger.closest('td').cellIndex >= 5);
      } else {
        closeOverflow();
      }
    }

    if (!detailTrigger || !preview.matches(':popover-open')) return;
    const anchor = detailTrigger.getBoundingClientRect();
    const nested = overflowList.contains(detailTrigger);
    if (!anchorVisible(anchor, nested ? overflowList : scrollArea)) {
      closePreview();
      return;
    }
    if (nested) {
      placePopover(preview, anchor, overflow.dataset.side === 'left', overflow.getBoundingClientRect());
    } else {
      placePopover(preview, anchor, detailTrigger.closest('td').cellIndex >= 5);
    }
  }

  function schedulePlacement() {
    if ((!detailTrigger && !overflowTrigger) || positionFrame) return;
    positionFrame = requestAnimationFrame(() => {
      positionFrame = 0;
      placePopovers();
    });
  }

  function openPreview(trigger, event) {
    if (detailTrigger === trigger && preview.matches(':popover-open')) {
      closePreview(true);
      return;
    }

    closePreview();
    if (overflowList.contains(trigger)) {
      // Keep the detail in the native popover tree for layered light dismissal.
      overflow.append(preview);
    } else {
      closeOverflow();
      overflow.after(preview);
    }
    detailTrigger = trigger;
    trigger.setAttribute('aria-expanded', 'true');

    const submission = submissionStatuses[event.status];
    const project = topics.get(event.topicId);
    const status = submission ? event.status : project?.dataset.topicStatus;
    const label = submission?.label ?? topicStatuses[status];
    title.textContent = event.name;
    statusBadge.hidden = !label;
    statusBadge.className = label ? `calendar-preview__status calendar-status--${status}` : 'calendar-preview__status';
    statusBadge.textContent = label ?? '';
    deadlineLabel.textContent = submission ? 'Hạn nộp' : 'Hạn đề tài';
    deadline.dateTime = event.due;
    deadline.textContent = formatTime(event.due);
    const projectTitle = submission || event.kind === 'topic' ? project?.textContent.trim() : '';
    const topicText = [projectTitle, project?.dataset.group].filter(Boolean).join(' · ');
    topicName.textContent = topicText;
    topicName.parentElement.hidden = !topicText;
    submittedNote.hidden = !event.submitted;
    if (event.submitted) {
      const lateLabel = Date.parse(event.submitted) > Date.parse(event.due) ? ' · Nộp sau hạn' : '';
      submittedNote.textContent = `${lecturerCalendar ? 'Bài nộp gần nhất lúc' : 'Đã nộp lúc'} ${formatTime(event.submitted)}${lateLabel}`;
    }

    detailsAction.href = event.requirementId ? requirementPage(event) :
      event.detailUrl ?? (submission ? linkedPage(event, event.element.dataset.details) : event.element.href);
    primaryAction.hidden = !submission?.action || (!lecturerCalendar && !event.requirementId && !event.element?.dataset.action);
    if (!primaryAction.hidden) {
      primaryAction.href = lecturerCalendar ? event.detailUrl : event.requirementId ? requirementPage(event, submission.target) :
        linkedPage(event, event.element.dataset.action);
      primaryAction.textContent = submission.action;
    }

    preview.showPopover({ source: trigger });
    placePopovers();
    if (detailTrigger) closeButton.focus({ preventScroll: true });
  }

  function eventNode(event) {
    const clone = event.element?.cloneNode(true) ?? document.createElement('a');
    if (!event.element) {
      clone.className = `calendar-event calendar-event--${event.kind}`;
      clone.href = event.requirementId ? requirementPage(event) : event.detailUrl;
      const projectTitle = topics.get(event.topicId)?.textContent;
      clone.title = event.kind === 'submission' && projectTitle
        ? `${event.name} · ${projectTitle}` : event.name;
      const title = document.createElement('span');
      title.className = 'calendar-event__title';
      clone.append(title);
      if (event.kind === 'topic' && projectTitle) {
        const project = document.createElement('span');
        project.className = 'calendar-event__project';
        project.textContent = projectTitle;
        clone.title = projectTitle;
        clone.append(project);
      }
    }
    clone.querySelector('.calendar-event__title').textContent = event.label ?? event.name;
    if (!canPreview || !event.due) return clone;

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = clone.className;
    if (clone.title) trigger.title = clone.title;
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-controls', preview.id);
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('popovertarget', preview.id);
    trigger.append(...clone.childNodes);
    trigger.addEventListener('click', (click) => {
      click.preventDefault();
      openPreview(trigger, event);
    });
    return trigger;
  }

  function chooseAdditionalDeadlines(events) {
    if (lecturerCalendar) return events;
    const reports = events.filter(event => event.kind === 'topic' || event.element?.classList.contains('calendar-event--topic'))
      .slice(0, maxAdditionalDeadlines);
    const submissionLimit = maxAdditionalDeadlines - reports.length;
    const candidates = events.filter(event => event.kind === 'submission' && event.detailUrl &&
      topics.get(event.topicId)?.hasAttribute('data-active-deadline-topic'));
    if (candidates.length <= submissionLimit) return [...reports, ...candidates];

    const shared = candidates.filter(event => event.isDatabaseRequirement);
    if (shared.length >= submissionLimit) return [...reports, ...shared.slice(0, submissionLimit)];
    const byStatus = new Map();
    for (const event of candidates) {
      if (!byStatus.has(event.status)) byStatus.set(event.status, event);
    }
    const selected = new Set(shared);
    for (const event of byStatus.values()) {
      if (selected.size === submissionLimit) break;
      selected.add(event);
    }
    const titles = new Set([...selected].map(event => event.name));
    for (const event of candidates) {
      if (selected.size === submissionLimit) break;
      if (titles.has(event.name)) continue;
      selected.add(event);
      titles.add(event.name);
    }
    for (const event of candidates) {
      if (selected.size === submissionLimit) break;
      selected.add(event);
    }
    return [...reports, ...candidates.filter(event => selected.has(event))];
  }

  function overflowNode(date, remaining) {
    const createItems = () => remaining.map((event) => {
      const item = document.createElement('li');
      item.append(eventNode(event));
      return item;
    });
    const label = `+${remaining.length} mốc khác`;
    const description = `Xem ${remaining.length} mốc khác ngày ${date.split('-').reverse().join('/')}`;
    if (!canPreview) {
      const group = document.createElement('details');
      const summary = document.createElement('summary');
      summary.className = 'calendar-overflow-trigger';
      summary.textContent = label;
      summary.setAttribute('aria-label', description);
      const list = document.createElement('ul');
      list.className = 'calendar-overflow__list';
      list.append(...createItems());
      group.append(summary, list);
      return group;
    }
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'calendar-overflow-trigger';
    trigger.textContent = label;
    trigger.setAttribute('aria-label', description);
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-controls', overflow.id);
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('popovertarget', overflow.id);
    trigger.addEventListener('click', (click) => {
      click.preventDefault();
      if (overflowTrigger === trigger && overflow.matches(':popover-open')) {
        closeOverflow(true);
        return;
      }
      closePreview();
      closeOverflow();
      overflowTrigger = trigger;
      trigger.setAttribute('aria-expanded', 'true');
      overflowList.replaceChildren(...createItems());
      overflow.showPopover({ source: trigger });
      overflowList.scrollTop = 0;
      placePopovers();
      if (overflowTrigger) overflowClose.focus({ preventScroll: true });
    });
    return trigger;
  }

  function renderCalendar() {
    if (!/^\d{4}-\d{2}$/.test(month.value)) return;
    if (topic && (!topic.selectedOptions.length || topic.selectedOptions[0].hidden)) topic.value = '';
    topicPicker?.sync();
    monthPicker?.sync();
    closePreview();
    closeOverflow();
    displayedMonth = month.value;
    displayedTopic = topic?.value;
    const [year, number] = month.value.split('-').map(Number);
    const start = (calendarDate(year, number - 1).getDay() + 6) % 7;
    const days = calendarDate(year, number, 0).getDate();
    const body = calendar.tBodies[0];
    body.replaceChildren();
    let row;
    for (let index = 0; index < Math.ceil((start + days) / 7) * 7; index++) {
      if (index % 7 === 0) row = body.insertRow();
      const cell = row.insertCell();
      const day = index - start + 1;
      if (day < 1 || day > days) { cell.className = 'calendar-table__empty'; continue; }
      const date = `${month.value}-${String(day).padStart(2, '0')}`;
      const time = document.createElement('time');
      time.dateTime = date;
      time.textContent = day;
      cell.append(time);
      if (date === today) {
        cell.className = 'calendar-table__today';
        time.setAttribute('aria-current', 'date');
        cell.append(' · Hôm nay');
      }
      const dayEvents = (eventsByDate.get(date) ?? []).filter(matchesTopic);
      cell.append(...dayEvents.slice(0, eventsPerCell).map(eventNode));
      const additional = chooseAdditionalDeadlines(dayEvents.slice(eventsPerCell));
      if (additional.length) cell.append(overflowNode(date, additional));
    }
    calendar.caption.textContent = `Tháng ${number}/${year} · Giờ Việt Nam (UTC+7)`;
    const empty = document.getElementById('calendar-empty');
    if (empty) empty.hidden = Boolean(loadStatus?.textContent) || [...eventsByDate].some(([date, day]) =>
      date.startsWith(`${displayedMonth}-`) && day.some(matchesTopic));
    refreshExport?.();
  }

  function calendarDate(year, monthIndex, day = 1) {
    const date = new Date(0);
    date.setFullYear(year, monthIndex, day);
    return date;
  }

  function shiftMonth(offset) {
    if (!month.value) month.value = today.slice(0, 7);
    const [year, number] = month.value.split('-').map(Number);
    const date = calendarDate(year, number - 1 + offset);
    if (date.getFullYear() < 1 || date.getFullYear() > 9999) return;
    month.value = `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    renderCalendar();
  }

  const defaultMonth = month.value;
  let refreshVersion = 0;
  let initialActiveDeadlines;

  async function refreshActiveDeadlines() {
    const version = ++refreshVersion;
    try {
      const state = lecturerCalendar ? await deadlineService.getCalendarState() : null;
      const active = state ? state.projects : await deadlineService.getActiveDeadlines();
      const currentDay = deadlineService.today();
      const snapshot = JSON.stringify([active, state?.warning, lecturerCalendar ? currentDay : deadlineService.listLinkedProjects().map(project => project.id)]);
      if (version !== refreshVersion || snapshot === activeSnapshot) return;
      const hadSnapshot = activeSnapshot !== undefined;
      if (activeSnapshot === undefined && active.length && month.value === defaultMonth) {
        today = deadlineService.today();
        month.value = today.slice(0, 7);
      }
      activeSnapshot = snapshot;
      if (lecturerCalendar) today = currentDay;
      const selected = topic.value;
      for (const option of topic.querySelectorAll('[data-active-deadline-topic]')) {
        topics.delete(option.value);
        option.remove();
      }
      for (const project of active) {
        const option = new Option(project.title, project.id);
        option.dataset.activeDeadlineTopic = '';
        option.dataset.topicStatus = 'in-progress';
        if (project.group) option.dataset.group = project.group;
        topics.set(project.id, option);
        topic.add(option);
      }
      topic.value = topics.has(selected) ? selected : '';
      activeEvents = active.flatMap(project => project.events);
      activeProjects = active;
      if (lecturerCalendar && loadStatus) {
        loadStatus.textContent = state.warning;
        loadStatus.hidden = !state.warning;
      }
      indexEvents();
      renderCalendar();
      if (lecturerCalendar && hadSnapshot) void refreshExportCatalog?.();
    } catch {
      if (version !== refreshVersion) return;
      if (lecturerCalendar && loadStatus) {
        loadStatus.textContent = 'Không tải được lịch hạn nộp. Tải lại trang để thử lại.';
        loadStatus.hidden = false;
        const empty = document.getElementById('calendar-empty');
        if (empty) empty.hidden = true;
      }
      // Keep the last calendar available when browser data cannot be read.
    }
  }

  function setupGoogleCalendarDialog() {
    const trigger = document.querySelector('.deadline-calendar__google');
    const dialog = document.getElementById('calendar-export');
    if (!trigger || typeof dialog?.showModal !== 'function') return;

    const search = document.getElementById('calendar-export-search');
    const selectAll = document.getElementById('calendar-export-select-all');
    const list = document.getElementById('calendar-export-events');
    const rowTemplate = document.getElementById('calendar-export-row');
    const monthLabel = dialog.querySelector('.calendar-export__month');
    const empty = dialog.querySelector('.calendar-export__empty');
    const count = dialog.querySelector('.calendar-export__count');
    const feedback = dialog.querySelector('.calendar-export__feedback');
    const add = dialog.querySelector('.calendar-export__add');
    const closeButtons = Array.from(dialog.querySelectorAll('[data-calendar-export-close]'));
    const storageKey = lecturerCalendar ? 'ie104-calendar-selection-express-lecturer' : 'ie104-calendar-selection-express';
    const client = location.protocol === 'file:' ? null : import('./calendar-client.js?v=20261210-lecturer-export');
    const request = client?.then(async (api) => {
      const user = await api.calendarSession(lecturerCalendar ? 'lecturer' : 'student');
      return { api, user };
    });
    let catalogNotice = request
      ? 'Đang tải các mốc có thể thêm vào Google Calendar…'
      : 'Mở website qua HTTP hoặc HTTPS để sử dụng Google Calendar.';
    let rows = [];
    let results = [];
    let busy = false;
    let lecturerExportIds = new Set();

    function normalize(value) {
      return value.toLocaleLowerCase('vi').normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').trim();
    }

    function createRow(event) {
      const element = rowTemplate.content.firstElementChild.cloneNode(true);
      const input = element.querySelector('input');
      const time = element.querySelector('time');
      const kind = element.querySelector('.calendar-export__kind');
      const isTopic = event.kind === 'topic' || Boolean(event.element?.classList.contains('calendar-event--topic'));
      element.querySelector('strong').textContent = event.name;
      time.dateTime = event.due;
      time.textContent = formatTime(event.due);
      kind.textContent = isTopic ? 'Hạn đề tài' : 'Bài nộp';
      kind.classList.toggle('calendar-export__kind--topic', isTopic);
      const projectName = topics.get(event.topicId)?.textContent ?? '';
      const project = element.querySelector('.calendar-export__project');
      project.textContent = projectName;
      project.hidden = !projectName;
      return { element, input, event, projectName, isTopic, terms: normalize(`${event.name} ${projectName}`) };
    }

    function updateSelection() {
      const selected = selectedIds().length;
      const selectedResults = results.filter(({ input }) => input.checked).length;
      search.disabled = busy || rows.length === 0;
      selectAll.disabled = busy || results.length === 0;
      selectAll.checked = results.length > 0 && selectedResults === results.length;
      selectAll.indeterminate = selectedResults > 0 && !selectAll.checked;
      add.disabled = busy || selected === 0;
      const countLabel = `Đã chọn ${selected} mốc`;
      if (count.textContent !== countLabel) count.textContent = countLabel;
      feedback.textContent = '';
    }

    function filterRows() {
      const terms = normalize(search.value).split(/\s+/).filter(Boolean);
      results = rows.filter((row) => {
        row.element.hidden = !terms.every((term) => row.terms.includes(term));
        return !row.element.hidden;
      });
      list.hidden = results.length === 0;
      empty.hidden = !list.hidden;
      if (!empty.hidden) {
        empty.textContent = rows.length
          ? 'Không tìm thấy mốc phù hợp.'
          : catalogNotice || 'Thử chọn tháng hoặc đề tài khác để tìm mốc có thể thêm vào Google Calendar.';
      }
      list.scrollTop = 0;
      updateSelection();
    }

    function showRows(selectedIds = []) {
      const [year, number] = displayedMonth.split('-');
      monthLabel.textContent = `Tháng ${Number(number)}/${year}`;
      rows = catalogNotice ? [] : [...eventsByDate]
        .filter(([date]) => date.startsWith(`${displayedMonth}-`))
        .flatMap(([, day]) => day.filter(event => matchesTopic(event) && Number.isFinite(Date.parse(event.due)) &&
          (!lecturerCalendar || lecturerExportIds.has(event.calendarId || event.id))))
        .map(createRow);
      const checkedIds = new Set(selectedIds);
      for (const row of rows) row.input.checked = checkedIds.has(row.event.id);
      list.replaceChildren(...rows.map(({ element }) => element));
      filterRows();
    }

    function openDialog(selectedIds = []) {
      closePreview();
      closeOverflow();
      search.value = '';
      showRows(selectedIds);
      dialog.showModal();
    }

    function selectedRows() {
      return rows.filter(({ input }) => input.checked);
    }

    function selectedIds() {
      return selectedRows().map(({ event }) => event.id);
    }

    function feedbackMessage(message) {
      feedback.textContent = message;
      if (message) feedback.scrollIntoView({ block: 'nearest' });
    }

    async function submit(allowConnect = true) {
      const selected = selectedRows();
      if (busy || !selected.length) return;
      const selection = selected.map(({ event, projectName, isTopic }) => lecturerCalendar && event.calendarId ? event.calendarId : event.fromCatalog ? event.id
        : event.isDatabaseRequirement ? `requirement:${event.requirementId}` : {
        id: event.id, name: event.name, project: projectName.trim(), due: event.due,
        kind: isTopic ? 'topic' : 'submission',
      });
      function setBusy(value) {
        busy = value;
        for (const control of [...closeButtons, ...rows.map(({ input }) => input)]) control.disabled = value;
        updateSelection();
        dialog.setAttribute('aria-busy', String(value));
      }
      let message;
      let api;
      setBusy(true);
      feedbackMessage('Đang gửi các mốc đã chọn đến Google Calendar…');
      try {
        const session = await request;
        api = session.api;
        const send = (path, body) => api.calendarRequest(session.user, path, body);
        let response;
        try {
          response = await api.addCalendarEvents(session.user, selection);
        } catch (error) {
          if (!allowConnect || error.code !== 'calendar-connect-required') throw error;
          const { url } = await send('connect');
          const authorize = new URL(url);
          if (authorize.origin !== 'https://accounts.google.com') throw new Error('Invalid authorization URL');
          sessionStorage.setItem(storageKey, JSON.stringify({
            ids: selected.map(({ event }) => event.id), month: displayedMonth, topic: displayedTopic, accountId: session.user.id,
          }));
          location.assign(authorize.href);
          message = 'Đang mở trang xác nhận quyền của Google…';
          return;
        }
        if (api.calendarSyncComplete(selection, response.results)) {
          dialog.close();
          const success = lecturerCalendar ? globalThis.IE104.ui.operationSuccess : globalThis.IE104.ui.studentSuccess;
          success('Đồng bộ Google Calendar thành công', 'Tất cả mốc đã chọn đã được thêm, cập nhật hoặc đã có trên Google Calendar.', { returnTo: trigger });
          return;
        }
        const statuses = ['added', 'existing', 'updated', 'failed'];
        const counts = statuses.map((status) => response.results.filter((result) => result.status === status).length);
        const labels = ['Đã thêm', 'Đã có', 'Đã cập nhật', 'Cần thử lại'];
        message = counts.map((number, index) => number ? `${labels[index]} ${number} mốc` : '').filter(Boolean).join(' · ');
        if (counts[3] === 0) message += ' · Chưa xác nhận đầy đủ các mốc đã chọn. Hãy thử lại.';
        if (counts[3]) {
          const retryIds = new Set(response.results.filter(({ status }) => status === 'failed').map(({ id }) => id));
          const selectedToRetry = new Set(selected.filter((_, index) => {
            const item = selection[index];
            return retryIds.has(typeof item === 'string' ? item : item.id);
          }).map(({ event }) => event.id));
          for (const { event, input } of rows) input.checked = selectedToRetry.has(event.id);
        }
      } catch (error) {
        message = api?.calendarMessage(error) ?? 'Không kết nối được dịch vụ lịch. Vui lòng thử lại.';
      } finally {
        setBusy(false);
        feedbackMessage(message);
      }
    }

    async function loadSavedCalendar() {
      if (!request) return;
      let api;
      try {
        const session = await request;
        api = session.api;
        const { user } = session;
        if (user) {
          const { events: saved, personalEvents = [], canExport } = await api.calendarRequest(user, 'events');
          if (lecturerCalendar) {
            lecturerExportIds = new Set([...saved.map(item => item.id), ...personalEvents.map(item => item.selectionId)]);
            catalogNotice = canExport ? '' : 'Đăng nhập bằng tài khoản IE104 có email để thêm lịch vào Google Calendar.';
            renderCalendar();
            return;
          }
          const now = Date.now();
          const samples = new Map(sampleEvents.map((event) => [event.id, event]));
          const siteRoot = new URL('../../', location.href);
          today = new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
          events = saved.map(({ id, topic: topicId, due, name, path }) => {
            if (typeof path !== 'string' || !path) return null;
            const sample = samples.get(id);
            const element = sample?.element.cloneNode(true) ?? document.createElement('a');
            try { element.href = new URL(path, siteRoot); }
            catch { return null; }
            if (!sample) {
              const number = id.split('--requirement-')[1];
              const label = document.createElement('span');
              label.className = 'calendar-event__title';
              element.className = 'calendar-event calendar-event--submission';
              element.dataset.details = `submission-requirements-${number}`;
              element.dataset.action = `submission-upload-${number}`;
              element.append(label);
            }
            const dueTime = Date.parse(due);
            const status = element.dataset.status ?? 'pending';
            return { id, element, name, topicId, due, dueTime, date: due.slice(0, 10), fromCatalog: true,
              submitted: sample?.submitted,
              status: status === 'pending' && dueTime < now ? 'overdue' : status };
          }).filter(Boolean);
          catalogNotice = canExport ? '' : 'Đăng nhập bằng tài khoản sinh viên có email để thêm lịch vào Google Calendar.';
          indexEvents();
          renderCalendar();
          return;
        }
        catalogNotice = lecturerCalendar ? 'Đăng nhập bằng tài khoản giảng viên IE104 để thêm lịch vào Google Calendar.'
          : 'Đăng nhập bằng tài khoản sinh viên IE104 để thêm lịch vào Google Calendar.';
      } catch (error) {
        catalogNotice = api && error?.code?.startsWith('calendar-')
          ? api.calendarMessage(error)
          : 'Không tải được danh sách mốc đồng bộ. Tải lại trang để thử lại.';
      }
      if (dialog.open) filterRows();
      return catalogNotice;
    }

    async function resumeAuthorization() {
      const url = new URL(location.href);
      const result = url.searchParams.get('calendar');
      if (!result) return;
      url.searchParams.delete('calendar');
      history.replaceState(history.state, '', url);
      let pending;
      try {
        pending = JSON.parse(sessionStorage.getItem(storageKey));
        sessionStorage.removeItem(storageKey);
      } catch {
        return;
      }
      if (!pending || !Array.isArray(pending.ids)) return;
      await Promise.all([calendarLoaded, initialActiveDeadlines]);
      const session = await request?.catch(() => null);
      if (!session?.user || pending.accountId !== session.user.id) return;
      month.value = pending.month;
      if (topic) topic.value = pending.topic ?? '';
      renderCalendar();
      if (dialog.open) showRows(pending.ids);
      else openDialog(pending.ids);
      if (result === 'connected') {
        if (!add.disabled) await submit(false);
        else feedbackMessage('Đã kết nối Google Calendar. Hãy chọn mốc muốn thêm.');
      } else {
        feedbackMessage(result === 'account-mismatch'
          ? 'Chọn tài khoản Google có cùng email với tài khoản IE104.'
          : 'Chưa kết nối được Google Calendar. Bạn có thể bấm Thêm lịch để thử lại.');
      }
    }

    trigger.addEventListener('click', () => openDialog());
    search.addEventListener('input', filterRows);
    list.addEventListener('change', updateSelection);
    selectAll.addEventListener('change', () => {
      for (const { input } of results) input.checked = selectAll.checked;
      updateSelection();
    });
    for (const button of closeButtons) {
      button.addEventListener('click', () => dialog.close());
    }
    dialog.addEventListener('cancel', (event) => {
      if (busy) event.preventDefault();
    });
    dialog.addEventListener('close', () => trigger.focus({ preventScroll: true }));
    add.addEventListener('click', () => submit());
    refreshExport = () => {
      if (dialog.open && !busy) showRows(selectedIds());
    };
    trigger.disabled = false;
    if (lecturerCalendar) refreshExportCatalog = async () => { if (!busy) await loadSavedCalendar(); };
    const calendarLoaded = loadSavedCalendar();
    void resumeAuthorization();
    return calendarLoaded;
  }

  if (canPreview) {
    overflow.hidden = false;
    preview.hidden = false;
    preview.addEventListener('toggle', () => {
      if (!preview.matches(':popover-open')) closePreview();
    });
    overflow.addEventListener('toggle', () => {
      if (!overflow.matches(':popover-open')) closeOverflow();
    });
    preview.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closePreview(true);
    });
    overflow.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (detailTrigger) closePreview(true);
      else closeOverflow(true);
    });
    closeButton.addEventListener('click', () => closePreview(true));
    overflowClose.addEventListener('click', () => closeOverflow(true));
    window.addEventListener('resize', schedulePlacement);
    window.addEventListener('scroll', schedulePlacement, { passive: true });
    scrollArea.addEventListener('scroll', schedulePlacement, { passive: true });
    overflowList.addEventListener('scroll', schedulePlacement, { passive: true });
  }

  document.querySelector('.deadline-calendar__previous')?.addEventListener('click', () => shiftMonth(-1));
  document.querySelector('.deadline-calendar__next')?.addEventListener('click', () => shiftMonth(1));
  document.querySelector('.deadline-calendar__today')?.addEventListener('click', () => {
    month.value = today.slice(0, 7);
    renderCalendar();
  });
  month.addEventListener('change', renderCalendar);
  topic?.addEventListener('change', renderCalendar);
  renderCalendar();
  if (deadlineService && topic && globalThis.IE104.services.studentSubmissions) {
    const { storage, services, proposalDatabase } = globalThis.IE104;
    const dataKeys = [storage.teachingKey, storage.teamKey, storage.proposalKey, storage.registrationKey, null];
    async function refreshOnFocus() {
      await proposalDatabase?.refresh?.();
      await refreshActiveDeadlines();
    }
    services.studentSubmissions.onUploadsChanged(refreshActiveDeadlines);
    window.addEventListener('pageshow', event => { if (event.persisted) void refreshActiveDeadlines(); });
    window.addEventListener('focus', refreshOnFocus);
    window.addEventListener('ie104:proposals-updated', refreshActiveDeadlines);
    if (lecturerCalendar) window.addEventListener('ie104:lecturer-topics-updated', refreshActiveDeadlines);
    window.addEventListener('storage', event => {
      if (dataKeys.includes(event.key)) void refreshActiveDeadlines();
    });
    initialActiveDeadlines = refreshActiveDeadlines();
  }
  void Promise.all([initialActiveDeadlines, setupGoogleCalendarDialog()]).then(([, calendarWarning]) => {
    if (loadStatus && !lecturerCalendar) {
      loadStatus.textContent = databaseCalendar ? calendarWarning || '' : '';
      loadStatus.hidden = !loadStatus.textContent;
    }
    pendingRegions.forEach(region => region.removeAttribute('data-content-pending'));
  });
})();
