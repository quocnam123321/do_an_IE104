(() => {
  'use strict';
  const page = document.querySelector('.lecturer-overview-page');
  if (!page) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reduced.matches || typeof IntersectionObserver !== 'function') return;
  const duration = 700;
  const seenCounters = new WeakSet();
  const seenProgress = new Map();
  const pending = new Map();
  const jobs = new Set();
  let frame = null;
  let stopped = false;

  function numberSurface(node, source) {
    const wrapper = document.createElement('span');
    wrapper.className = 'overview-motion-number-container';
    // The font shorthand can be empty when tabular-nums is active.
    // Copy individual properties so the animated span keeps the source weight.
    const type = getComputedStyle(node);
    const fontProperties = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch',
      'fontVariantNumeric', 'fontFeatureSettings', 'fontVariationSettings', 'lineHeight', 'letterSpacing'];
    for (const property of fontProperties) wrapper.style[property] = type[property];
    const visual = document.createElement('span');
    visual.className = 'overview-motion-frame';
    for (const property of fontProperties) visual.style[property] = type[property];
    visual.setAttribute('aria-hidden', 'true');
    visual.setAttribute('data-overview-frame', source);
    node.before(wrapper);
    wrapper.append(node, visual);
    node.classList.add('overview-motion-number');
    return {
      update(value) { visual.setAttribute('data-overview-frame', source.replace(/^\d+/, String(value))); },
      clear() {
        node.classList.remove('overview-motion-number');
        if (node.parentNode === wrapper) wrapper.replaceWith(node);
      },
    };
  }
  function tick(now) {
    frame = null;
    for (const job of jobs) {
      if (stopped || !job.valid()) { job.clear(); jobs.delete(job); continue; }
      job.start ??= now;
      const fraction = Math.min(1, (now - job.start) / duration);
      job.update(fraction * (2 - fraction));
      if (fraction === 1) { job.clear(); jobs.delete(job); }
    }
    if (jobs.size) frame = requestAnimationFrame(tick);
  }
  function run(job) {
    job.update(0);
    jobs.add(job);
    if (frame === null) frame = requestAnimationFrame(tick);
  }
  function startCounter(node) {
    const source = node.textContent.trim();
    if (seenCounters.has(node) || !/^\d+$/.test(source)) return;
    const target = Number(source);
    if (!target) return;
    seenCounters.add(node);
    const surface = numberSurface(node, source);
    run({ valid: () => node.isConnected && node.textContent.trim() === source,
      update: eased => surface.update(Math.floor(target * eased)), clear: () => surface.clear() });
  }
  function startProgress(meter) {
    const target = meter.value;
    if (!Number.isFinite(target)) return;
    const card = meter.closest('.topic-progress-card');
    const key = card?.querySelector('a')?.getAttribute('href') || meter.id;
    if (seenProgress.get(key) === target) return;
    seenProgress.set(key, target);
    if (target <= 0) return;
    const label = card?.querySelector('label');
    const source = label?.textContent.trim() || '';
    const surface = /^\d+/.test(source) ? numberSurface(label, source) : null;
    meter.classList.add('overview-motion-progress');
    run({ valid: () => meter.isConnected && meter.value === target,
      update(eased) {
        meter.style.setProperty('--overview-motion-scale', String(eased));
        if (label?.textContent.trim() === source) surface?.update(Math.floor(target * eased));
        else surface?.clear();
      },
      clear() {
        meter.classList.remove('overview-motion-progress');
        meter.style.removeProperty('--overview-motion-scale');
        surface?.clear();
      } });
  }
  const visibility = new IntersectionObserver(entries => {
    if (stopped) return;
    for (const entry of entries) {
      if (!entry.isIntersecting || !entry.target.isConnected) continue;
      const kind = pending.get(entry.target);
      visibility.unobserve(entry.target);
      pending.delete(entry.target);
      if (kind === 'counter') startCounter(entry.target);
      else if (kind === 'progress') startProgress(entry.target);
    }
  }, { threshold: .12 });
  function scan() {
    if (stopped) return;
    for (const node of pending.keys()) {
      if (!node.isConnected) { visibility.unobserve(node); pending.delete(node); }
    }
    for (const node of page.querySelectorAll('.dashboard-summary .summary-card__value strong')) {
      if (seenCounters.has(node) || pending.has(node) || !/^\d+$/.test(node.textContent.trim()) || Number(node.textContent.trim()) === 0) continue;
      pending.set(node, 'counter'); visibility.observe(node);
    }
    for (const node of page.querySelectorAll('.supervised-progress .topic-progress-card progress')) {
      if (pending.has(node)) continue;
      const key = node.closest('.topic-progress-card')?.querySelector('a')?.getAttribute('href') || node.id;
      if (seenProgress.get(key) === node.value) continue;
      pending.set(node, 'progress'); visibility.observe(node);
    }
  }
  const changes = new MutationObserver(scan);
  changes.observe(page, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['value', 'max'] });
  reduced.addEventListener('change', () => {
    if (!reduced.matches) return;
    stopped = true;
    visibility.disconnect(); changes.disconnect(); pending.clear();
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    for (const job of jobs) job.clear();
    jobs.clear();
  });
  scan();
})();
