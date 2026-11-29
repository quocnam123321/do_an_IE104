(() => {
  const { topicStatuses, unavailableMessage, watch } = globalThis.IE104AdminCatalogData;
  const {
    academic, arrow, badge, displayDate, escapeHtml, forTerm, labels,
    pageUrl, params, roundUrl, view,
  } = globalThis.IE104Admin;
  const warning = document.querySelector("#admin-overview-warning");
  const recentRequestLimit = 4;
  const vietnamDateTime = new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
    hourCycle: "h23", timeZone: "Asia/Ho_Chi_Minh",
  });
  const iconAttributes = 'aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"';
  const calendarClock = `<svg ${iconAttributes}>
    <path d="M8 3v4m8-4v4M3 10h18V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h6"/>
    <circle cx="17.5" cy="17.5" r="4.5"/><path d="M17.5 15v2.5L19 19"/>
  </svg>`;
  const person = `<svg ${iconAttributes}>
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
    <circle cx="12" cy="7" r="4"/>
  </svg>`;
  let catalog;

  function dateTimeMarkup(value) {
    const timestamp = Date.parse(value);
    if (!Number.isFinite(timestamp)) return "Chưa ghi nhận";

    let text = displayDate(value);
    if (value.includes("T")) {
      const { day, month, year, hour, minute } = Object.fromEntries(
        vietnamDateTime.formatToParts(timestamp).map(({ type, value }) => [type, value])
      );
      text = `${day}/${month}/${year} · ${hour}:${minute}`;
    }
    return `<time datetime="${escapeHtml(value)}">${escapeHtml(text)}</time>`;
  }

  function metric(label, count, href) {
    return `<article class="summary-card admin-metric">
      <h2><a href="${href}">${label}</a></h2>
      <p class="summary-card__value"><strong>${count}</strong></p>
    </article>`;
  }

  function topicChart(counts, total, topicsUrl) {
    const center = { x: 130, y: 108 };
    const radius = 78;
    let offset = 0;
    const slices = topicStatuses.map((status) => {
      const count = counts[status];
      const share = total ? count / total : 0;
      const angle = (offset + share / 2) * 2 * Math.PI;
      const slice = {
        status, count, share, offset,
        x: center.x + Math.sin(angle) * radius,
        y: center.y - Math.cos(angle) * radius,
      };
      offset += share;
      return slice;
    });

    return `<section class="topic-status" aria-labelledby="topics-heading">
      <h2 id="topics-heading">Trạng thái đề tài</h2>
      <div class="topic-status__content">
        <svg class="topic-status__chart admin-donut" viewBox="0 0 260 216" width="260" height="216" aria-hidden="true" focusable="false">
          ${slices.map((slice) => `<circle cx="${center.x}" cy="${center.y}" r="${radius}" fill="none"
            stroke-width="48" pathLength="100" stroke-dasharray="${100 * slice.share} 100"
            stroke-dashoffset="${-100 * slice.offset}" transform="rotate(-90 ${center.x} ${center.y})"/>`).join("")}
          <g text-anchor="middle">
            <text x="130" y="102" font-size="14">Tổng đề tài</text>
            <text x="130" y="134" font-size="28">${total}</text>
          </g>
          <g text-anchor="middle" dominant-baseline="central">
            ${slices.filter((slice) => slice.share >= 0.08).map((slice) => `<text class="topic-status__percent"
              x="${slice.x.toFixed(1)}" y="${slice.y.toFixed(1)}">${Math.round(slice.share * 100)}%</text>`).join("")}
          </g>
        </svg>
        <dl class="topic-status__legend">
          ${slices.map(({ status, count }) => `<div><dt><a href="${escapeHtml(topicsUrl(status))}">${labels[status]}</a></dt><dd>${count}</dd></div>`).join("")}
        </dl>
      </div>
    </section>`;
  }

  function renderOverview() {
    if (!catalog || !academic.connected) return;
    const { requests, topics } = catalog;
    const { terms, rounds } = academic.snapshot();
    const selectedTerm = params.get("term") ?? "";
    const knownTerms = new Set([...terms, ...topics.map((item) => item.term), ...requests.map((item) => item.term)]);
    const term = knownTerms.has(selectedTerm) ? selectedTerm : "";
    const roundsUrl = pageUrl("hoc-ky-va-dot-dang-ky.html", { status: "open", term });
    const requestsUrl = (status) => pageUrl("de-tai-va-ho-so.html", { tab: "ho-so", status, term });
    const topicsUrl = (status) => pageUrl("de-tai-va-ho-so.html", { status, term });
    const termRounds = forTerm(rounds, term).filter((item) => item.status === "open")
      .sort((a, b) => a.end.localeCompare(b.end));
    const termTopics = forTerm(topics, term);
    const topicCounts = Object.fromEntries(topicStatuses.map((status) =>
      [status, termTopics.filter((item) => item.status === status).length]));
    const termRequests = forTerm(requests, term);
    const recentRequests = termRequests.slice(0, recentRequestLimit);

    view.innerHTML = `
      <section class="dashboard-summary" aria-label="Số liệu tổng quan">
        <div class="dashboard-summary__list">
          ${metric("Đợt đang mở", termRounds.length, roundsUrl)}
          ${metric("Hồ sơ chờ duyệt", termRequests.filter((item) => item.status === "pending").length, requestsUrl("pending"))}
          ${metric("Đề tài đang thực hiện", topicCounts.active, topicsUrl("active"))}
          ${metric("Đề tài hoàn thành", topicCounts.completed, topicsUrl("completed"))}
        </div>
      </section>
      ${topicChart(topicCounts, termTopics.length, topicsUrl)}
      <section class="pending-requests" aria-labelledby="rounds-heading">
        <header class="section-header">
          <h2 id="rounds-heading">Đợt đăng ký đang mở</h2>
          <a href="${roundsUrl}"><span>Xem tất cả</span>${arrow}<span class="visually-hidden">đợt đăng ký đang mở</span></a>
        </header>
        ${termRounds.length ? `<ul class="admin-overview-list">
          ${termRounds.map((item) => `<li class="admin-overview-row">
            <div class="admin-overview-row__content">
              <h3 id="title-${item.id}" translate="no">${escapeHtml(item.name)}</h3>
              <p class="admin-overview-row__meta">${calendarClock}
                <span class="admin-overview-row__window">
                  <span><span>Mở</span> ${dateTimeMarkup(item.start + "+07:00")}</span>
                  <span class="admin-overview-row__separator" aria-hidden="true">–</span>
                  <span><span>Đóng</span> ${dateTimeMarkup(item.end + "+07:00")}</span>
                </span>
              </p>
            </div>
            <a class="admin-button admin-row-action" href="${roundUrl(item, term)}" aria-labelledby="action-${item.id} title-${item.id}">
              <span id="action-${item.id}">Xem chi tiết</span>${arrow}
            </a>
          </li>`).join("")}
        </ul>` : '<p class="admin-empty">Không có đợt đang mở.</p>'}
      </section>
      <section class="pending-requests" aria-labelledby="recent-heading">
        <header class="section-header">
          <h2 id="recent-heading">Hồ sơ gần đây</h2>
          <a href="${requestsUrl()}"><span>Xem tất cả</span>${arrow}<span class="visually-hidden">hồ sơ</span></a>
        </header>
        ${recentRequests.length ? `<ul class="admin-overview-list">
          ${recentRequests.map((item, index) => `<li class="admin-overview-row admin-overview-row--request">
            <div class="admin-overview-row__content">
              <h3 id="recent-title-${index}" translate="no">${escapeHtml(item.name)}</h3>
              <p class="admin-overview-row__meta">${person}
                <span><span class="visually-hidden">Giảng viên tiếp nhận</span>
                  ${item.lecturer ? `<span translate="no">${escapeHtml(item.lecturer)}</span>` : "Chưa ghi nhận"}
                </span>
              </p>
              <p class="admin-overview-row__meta">${calendarClock}
                <span><span class="visually-hidden">Ngày gửi</span> ${dateTimeMarkup(item.date)}</span>
              </p>
            </div>
            ${badge(labels[item.status], item.status)}
            <a class="admin-button admin-row-action" href="${escapeHtml(pageUrl("de-tai-va-ho-so.html", { tab: "ho-so", id: item.id, term }))}" aria-labelledby="recent-action-${index} recent-title-${index}">
              <span id="recent-action-${index}">Xem hồ sơ</span>${arrow}
            </a>
          </li>`).join("")}
        </ul>` : '<p class="admin-empty">Chưa có hồ sơ.</p>'}
      </section>`;
  }

  if (academic.connected) {
    academic.watch();
    window.addEventListener(academic.updateEvent, renderOverview);
  }
  watch((data, errorMessage) => {
    catalog = data;
    view.hidden = !catalog || !academic.connected;
    warning.textContent = errorMessage || (view.hidden ? unavailableMessage : "");
    warning.hidden = !warning.textContent;
    renderOverview();
  });
})();
