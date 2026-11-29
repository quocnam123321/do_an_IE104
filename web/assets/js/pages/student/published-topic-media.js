(() => {
  const app = globalThis.IE104;
  if (!app?.services?.publishedTopics || !app.services.lecturerTopicFiles) return;
  let generation = 0;
  const detail = document.querySelector('[data-published-content]');
  const status = detail?.querySelector('[data-topic-image-status]');

  async function renderImage(id, image, current) {
    if (!image) return;
    image.hidden = true;
    image.removeAttribute('src');
    if (!id) return;

    let url;
    try {
      const topic = app.services.publishedTopics.get(id);
      if (!topic?.imageRef) return;
      const file = await app.services.lecturerTopicFiles.readPublished(id, 'image');
      if (current !== generation || !image.isConnected || !file) return;
      url = URL.createObjectURL(file.blob);
      image.src = url;
      await image.decode();
      if (current !== generation || !image.isConnected) return;
      image.alt = `Ảnh minh họa ${topic.title}`;
      image.hidden = false;
    } catch (failure) {
      if (status && current === generation) status.textContent = failure.message;
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  }

  function render() {
    const current = ++generation;
    if (detail) {
      if (status) status.textContent = '';
      void renderImage(document.body.dataset.publishedTopic, detail.querySelector('.student-topic-cover > img'), current);
      return;
    }

    document.querySelectorAll('[data-published-topic]').forEach(card => {
      void renderImage(card.dataset.publishedTopic, card.querySelector('.student-topic-cover > img'), current);
    });
  }

  document.addEventListener('ie104:student-topics-rendered', render);
  document.addEventListener('ie104:published-topic-rendered', render);
  let tick;
  const startClock = () => { clearInterval(tick); tick = setInterval(() => { if (!document.hidden) window.dispatchEvent(new Event('ie104:published-topics-updated')); },30000); };
  window.addEventListener('pageshow', startClock);
  window.addEventListener('pagehide', () => { generation++; clearInterval(tick); });
  startClock();
  render();
})();
