(() => {
  const app = globalThis.IE104;
  if (!document.body.classList.contains('student-topic-registration-page') || !app?.ui?.initTopicList || !app.data?.openTopics) return;

  const timeZone = 'Asia/Ho_Chi_Minh';
  const dateFormat = new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit', month: '2-digit', year: 'numeric', timeZone,
  });
  const timeFormat = new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone,
  });

  function createCard(topic, index, cardTemplate) {
    const item = cardTemplate.cloneNode(true);
    const article = item.querySelector('.topic-card');
    const title = item.querySelector('.topic-card__title');
    const values = item.querySelectorAll('.topic-card__meta-row dd');
    const link = item.querySelector('.topic-card__link');
    title.id = `open-topic-${index}`;
    title.textContent = topic.title;
    article.setAttribute('aria-labelledby', title.id);
    article.dataset.topicId = topic.id;
    if (topic.source === 'lecturer-created') article.dataset.publishedTopic = topic.id;
    const displayId = app.services.studentTopicCodes.get(topic);
    values[0].textContent = displayId || 'Chưa có mã đề tài';
    values[1].textContent = app.ui.studentCourseLabel(topic);
    const deadline = Date.parse(topic.registration?.deadline);
    if (Number.isFinite(deadline)) {
      const time = document.createElement('time');
      time.dateTime = new Date(deadline).toISOString();
      time.textContent = `${dateFormat.format(deadline)} · ${timeFormat.format(deadline)}`;
      item.querySelector('[data-registration-deadline]').replaceChildren(time);
    }
    values[3].textContent = topic.lecturer;
    link.setAttribute('href', topic.detailUrl);
    link.setAttribute('aria-label', `Xem chi tiết ${topic.title}`);
    return item;
  }

  function refreshLecturers() {
    try {
      const select = document.getElementById('lecturer-filter');
      const value = select.value;
      const topics = app.services.topics.listOpenTopics({}, { pageSize: 10000 }).items;
      const names = [...new Set(topics.map(topic => topic.lecturer).filter(Boolean))];
      select.replaceChildren(new Option('Tất cả giảng viên', ''), ...names.map(name => new Option(name, name)));
      if (names.includes(value)) select.value = value;
    } catch {}
  }
  refreshLecturers();
  window.addEventListener('storage',event => { if ([app.services.lecturerTopicRepository?.key,null].includes(event.key)) refreshLecturers(); });
  window.addEventListener('ie104:published-topics-updated',refreshLecturers);

  app.ui.initTopicList({
    query: app.services.topics.listOpenTopics,
    createCard,
    hideResultSummary: true,
    storageKey: globalThis.TeacherTopicStore?.key,
    emptyTitle: 'Chưa có đề tài mở đăng ký',
    emptyDescription: 'Các đề tài sẽ xuất hiện ở đây khi được mở đăng ký.',
  });
})();
