(() => {
  const catalogData = globalThis.IE104AdminCatalogData;
  const {
    academic, arrow, badge, dataTable, displayDate, escapeHtml,
    forTerm, labels, normalizeSearch, pageUrl, params, rememberTerm, term, view,
  } = globalThis.IE104Admin;

  const catalogFile = "de-tai-va-ho-so.html";
  const topicStatuses = ["active", "completed", "open", "upcoming", "closed", "registered"];
  const requestStatuses = ["pending", "approved", "rejected", "withdrawn", "registered"];
  const topicTypes = ["course", "graduation", "thesis"];
  const requestTypes = { registration: "Đăng ký đề tài", proposal: "Đề xuất đề tài" };
  const topicLabels = { ...labels, registered: "Đã có nhóm đăng ký" };
  const requestLabels = { ...labels, registered: "Đã đăng ký" };
  const isRequest = params.get("tab") === "ho-so";
  const title = isRequest ? "Danh sách hồ sơ" : "Danh sách đề tài";
  const detailTitle = isRequest ? "Chi tiết hồ sơ" : "Chi tiết đề tài";
  const backLabel = isRequest ? "Quay lại danh sách hồ sơ" : "Quay lại danh sách đề tài";
  const topicStatus = topicStatuses.includes(params.get("status")) ? params.get("status") : null;
  const warning = document.querySelector("#admin-catalog-warning");
  const initialCatalog = document.querySelector("#ie104-admin-catalog-data");
  let remote = initialCatalog ? JSON.parse(initialCatalog.textContent) : null;
  let remoteError = "";
  let state = catalogData.snapshot(remote);

  const calendar = `<svg class="admin-action-icon" aria-hidden="true" viewBox="0 0 24 24">
    <path d="M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"/>
  </svg>`;

  function catalogUrl(values = {}) {
    return pageUrl(catalogFile, { tab: isRequest ? "ho-so" : null, ...values });
  }

  function performerCell(topic) {
    const member = topic.members.find(person => person.role === "nhom-truong") ?? topic.members[0];
    if (!topic.group && !member) return '<span class="admin-code">Chưa ghi nhận</span>';
    const group = topic.group ? `<strong>${escapeHtml(topic.group)}</strong>` : "";
    const performer = member ? `<span>${escapeHtml(member.name)}
      ${member.code ? `<span class="admin-code">· ${escapeHtml(member.code)}</span>` : ""}</span>` : "";
    return `<span class="admin-catalog-person" translate="no">${group}${performer}</span>`;
  }

  const dateAndTime = new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    timeZone: "Asia/Ho_Chi_Minh",
  });

  function dateMarkup(value) {
    if (!value) return "Chưa ghi nhận";
    const time = Date.parse(value);
    if (!Number.isFinite(time)) return "Chưa ghi nhận";
    const text = /^\d{4}-\d{2}-\d{2}$/.test(value) ? displayDate(value) : dateAndTime.format(time);
    return `<time datetime="${escapeHtml(value)}">${escapeHtml(text)}</time>`;
  }

  function showList() {
    const search = document.querySelector("#admin-search");
    const type = document.querySelector("#admin-filter-type");
    const extra = document.querySelector("#admin-catalog-filter");
    const results = document.querySelector("#admin-results");
    const count = document.querySelector("#admin-catalog-count");
    const topicTab = document.querySelector("#admin-catalog-topic-tab");
    const requestTab = document.querySelector("#admin-catalog-request-tab");
    const statusFilter = document.querySelector("#admin-catalog-status-filter");
    const filterControls = [term, type, extra];
    const fallbackPickers = CSS.supports("(appearance: base-select) and selector(select::picker(select))") ?
      null : globalThis.IE104?.ui?.proposalPickers;

    document.querySelector("#admin-catalog-list-title").textContent = title;
    document.querySelector("#admin-catalog-count-label").textContent = isRequest ? "hồ sơ" : "đề tài";
    document.querySelector("#admin-catalog-type-label").textContent = isRequest ? "Loại hồ sơ" : "Loại đề tài";
    document.querySelector("#admin-catalog-filter-label").textContent = isRequest ? "Trạng thái" : "Giảng viên phụ trách";
    search.placeholder = isRequest ? "Tìm theo tên hồ sơ, người gửi hoặc mã" : "Tìm theo tên hoặc mã đề tài";
    search.value = params.get("q") ?? "";
    (isRequest ? requestTab : topicTab).setAttribute("aria-current", "page");

    const typeOptions = isRequest ? Object.entries(requestTypes) : topicTypes.map((value) => [value, labels[value]]);
    type.append(new Option(isRequest ? "Tất cả loại hồ sơ" : "Tất cả loại đề tài", ""),
      ...typeOptions.map(([value, label]) => new Option(label, value)));
    type.value = typeOptions.some(([value]) => value === params.get("type")) ? params.get("type") : "";
    const filterPickers = filterControls.map((control) => fallbackPickers?.enhanceSelect(control)).filter(Boolean);

    const definition = isRequest ? {
      nameLabel: "Hồ sơ", typeLabel: "Loại hồ sơ", typeLabels: requestTypes,
      tableClass: "admin-catalog-table admin-catalog-table--requests",
      statusLabels: requestLabels,
      extra: [["sender", "Người gửi"], ["lecturer", "Giảng viên tiếp nhận"], ["date", "Ngày gửi", (item) => dateMarkup(item.date)]],
    } : {
      nameLabel: "Đề tài", tableClass: "admin-catalog-table",
      statusLabels: topicLabels,
      extra: [["lecturer", "Giảng viên phụ trách"], ["performer", "Người thực hiện", performerCell]],
    };

    function render() {
      filterPickers.forEach((picker) => picker.sync());
      const items = isRequest ? state.requests : state.topics;
      const query = normalizeSearch(search.value);
      const filters = {
        term: term.value, type: type.value || null, q: search.value.trim() || null,
        lecturer: isRequest ? null : extra.value || null,
        status: isRequest ? extra.value || null : topicStatus,
      };
      const matches = forTerm(items).filter((item) => {
        const searchable = [item.id, item.name, item.code ?? "", ...(item.aliases || [])];
        if (isRequest) searchable.push(item.sender, item.senderCode ?? "", item.topicId ?? "");
        return (!type.value || item.type === type.value) &&
          (!extra.value || (isRequest ? item.status : item.lecturer) === extra.value) &&
          (isRequest || !topicStatus || item.status === topicStatus) &&
          searchable.some((value) => normalizeSearch(value).includes(query));
      });
      count.textContent = matches.length;
      definition.detailUrl = (item) => catalogUrl({ ...filters, id: item.id });
      results.innerHTML = matches.length ? dataTable(definition, matches, title) :
        '<p class="admin-empty">Không có kết quả phù hợp. Hãy đổi từ khóa hoặc bộ lọc.</p>';
      topicTab.href = catalogUrl({ tab: null, term: term.value });
      requestTab.href = catalogUrl({ tab: "ho-so", term: term.value });

      if (!isRequest && topicStatus) {
        statusFilter.innerHTML = `${badge(topicLabels[topicStatus], topicStatus)}
          <a href="${escapeHtml(catalogUrl({ ...filters, status: null }))}">Xóa lọc trạng thái</a>`;
        statusFilter.hidden = false;
      }

      const current = catalogUrl(filters);
      if (location.protocol !== "file:" && current !== location.pathname.split("/").pop() + location.search) {
        history.replaceState(history.state, "", current + location.hash);
      }
    }

    term.addEventListener("change", rememberTerm);
    filterControls.forEach((control) => control.addEventListener("change", render));
    search.addEventListener("input", render);
    let firstRender = true;
    return () => {
      filterPickers.forEach((picker) => picker.close());
      const selected = firstRender ? params.get("term") ?? "" : term.value;
      const selectedExtra = firstRender ? params.get(isRequest ? "status" : "lecturer") : extra.value;
      const terms = [...new Set([...academic.snapshot().terms, ...[...state.topics, ...state.requests].map((item) => item.term).filter(Boolean)])].sort().reverse();
      term.replaceChildren(new Option("Tất cả học kỳ", ""), ...terms.map((id) => new Option(academic.termLabel(id), id)));
      term.value = terms.includes(selected) ? selected : "";
      const lecturers = [...new Set(state.topics.map(({ lecturer }) => lecturer).filter(Boolean))].sort((a, b) => a.localeCompare(b, "vi"));
      extra.replaceChildren(new Option(isRequest ? "Tất cả trạng thái" : "Tất cả giảng viên", ""),
        ...(isRequest ? requestStatuses.map((value) => new Option(requestLabels[value], value)) : lecturers.map((name) => {
          const option = new Option(name, name);
          option.translate = false;
          return option;
        })));
      extra.value = (isRequest ? requestStatuses : lecturers).includes(selectedExtra) ? selectedExtra : "";
      firstRender = false;
      rememberTerm();
      render();
    };
  }

  function field(label, value) {
    return `<div><dt>${label}</dt><dd>${value}</dd></div>`;
  }

  function identity(name, code) {
    const value = [name, code].filter(Boolean).join(" · ");
    return value ? `<span translate="no">${escapeHtml(value)}</span>` : "Chưa ghi nhận";
  }

  function panel(id, heading, content) {
    return `<section class="admin-panel admin-catalog-detail-panel" aria-labelledby="${id}">
      <h2 id="${id}">${heading}</h2>
      ${content}
    </section>`;
  }

  function person(name, information, role, code) {
    const initials = name.split(/\s+/u).slice(-2).map((part) => part[0]).join("").toUpperCase();
    return `<li class="admin-catalog-detail-person">
      <span class="admin-catalog-avatar" aria-hidden="true">${escapeHtml(initials)}</span>
      <div><strong translate="no">${escapeHtml(name)}</strong>${code ? ` <span class="admin-code" translate="no">· ${escapeHtml(code)}</span>` : ""}
        ${information ? `<p>${information}</p>` : ""}
      </div>
      ${role}
    </li>`;
  }

  function topCard(item, fields) {
    return `<section class="admin-panel admin-catalog-detail-top${isRequest ? " admin-catalog-detail-top--request" : ""}">
      <div class="admin-title-row">
        <h1 translate="no">${escapeHtml(item.name)}</h1>
        ${badge((isRequest ? requestLabels : topicLabels)[item.status], item.status)}
      </div>
      <dl class="admin-catalog-detail-fields">${fields}</dl>
    </section>`;
  }

  function showTopic(item) {
    const members = item.members;
    const groupName = item.group;
    const participants = panel("admin-catalog-performers", item.group ? "Nhóm thực hiện" : "Người thực hiện",
      `${groupName ? `<p class="admin-catalog-group-name" translate="no">${escapeHtml(groupName)}</p>` : ""}
      ${members.length ? `<ul>${members.map((member) => person(member.name,
        item.group ? (member.role === "nhom-truong" ? "Nhóm trưởng" : "Thành viên") : "Sinh viên thực hiện", "", member.code)).join("")}</ul>` :
        "<p>Chưa ghi nhận</p>"}`);
    const supervisor = panel("admin-catalog-supervisor", "Giảng viên hướng dẫn",
      item.lecturer ? `<ul>${person(item.lecturer, "", "")}</ul>` : "<p>Chưa ghi nhận</p>");
    const timeline = ["Ngày bắt đầu", "Hạn nộp báo cáo tiến độ", "Hạn nộp báo cáo cuối cùng"];
    const milestones = panel("admin-catalog-dates", "Mốc thời gian chính", `<dl class="admin-catalog-milestones">
      ${timeline.map((label, index) => `<div>${calendar}<div><dt>${label}</dt><dd>${dateMarkup(item.dates?.[index])}</dd></div></div>`).join("")}
    </dl>`);
    const completion = item.status === "completed" ? panel("admin-catalog-completed", "Thông tin hoàn thành", `<dl class="admin-catalog-completion">
      ${field("Ngày hoàn thành", dateMarkup(item.completedOn))}
      ${field("Kết quả đánh giá", item.publishedOn ? "Đã công bố" : "Chưa công bố")}
    </dl>`) : "";

    return topCard(item,
      field("Mã đề tài", identity(item.code || item.id)) +
      field("Loại đề tài", labels[item.type]) +
      (item.course ? field("Môn học", identity(item.course)) : "") +
      field("Học kỳ", item.term ? academic.termLabel(item.term) : "Chưa ghi nhận")
    ) + `<div class="admin-catalog-detail-grid">
      <div>${participants}${supervisor}</div>
      <div>${milestones}${completion}</div>
    </div>`;
  }

  function showRequest(item) {
    const registration = item.type === "registration";
    const topic = item.topicId && state.topics.find(({ id, aliases }) => id === item.topicId || aliases.includes(item.topicId));
    const rejection = item.status === "rejected" ?
      panel("admin-catalog-rejection", "Lý do từ chối", `<p>${item.reason ? identity(item.reason) : "Chưa ghi nhận"}</p>`) : "";
    const content = `<dl class="admin-catalog-completion">
      ${registration && item.topicId ? field("Đề tài đăng ký", identity(topic?.name || item.name, item.topicId)) : ""}
      ${field(registration ? "Lời nhắn của người gửi" : "Nội dung đề xuất", identity(item.message))}
    </dl>`;
    const attachment = item.attachment ? `<div class="admin-catalog-attachment">
      ${identity(item.attachment)}
      ${item.attachmentFile ? `<a class="admin-button" href="/api/auth/admin/catalog/proposals/${encodeURIComponent(item.id.slice(3))}/file" download>Tải xuống</a>` : ""}
    </div>` : "<p>Chưa có tệp đính kèm.</p>";

    return topCard(item,
      field("Mã hồ sơ", identity(item.id)) +
      field("Loại hồ sơ", requestTypes[item.type]) +
      field("Học kỳ", item.term ? academic.termLabel(item.term) : "Chưa ghi nhận") +
      field("Người gửi", identity(item.sender, item.senderCode)) +
      field("Giảng viên tiếp nhận", identity(item.lecturer)) +
      field("Ngày gửi", `<span class="admin-round-datetime">${calendar}${dateMarkup(item.date)}</span>`)
    ) + rejection + panel("admin-catalog-content", registration ? "Nội dung đăng ký" : "Nội dung đề xuất", content) +
      panel("admin-catalog-attachments", "Tệp đính kèm", attachment);
  }

  function showDetail(id) {
    const backUrl = escapeHtml(catalogUrl({
      term: params.get("term"), type: params.get("type"), status: params.get("status"),
      lecturer: params.get("lecturer"), q: params.get("q"),
    }));
    const breadcrumb = document.querySelector("#admin-catalog-breadcrumb");
    breadcrumb.innerHTML = `<a href="${backUrl}">Đề tài và hồ sơ</a>`;
    breadcrumb.insertAdjacentHTML("afterend", `<li class="breadcrumb__item"><span aria-current="page">${detailTitle}</span></li>`);
    document.title = detailTitle + " | Quản lý đồ án";
    document.querySelector("#admin-catalog-heading").hidden = true;
    view.classList.add("admin-catalog-detail");
    return () => {
      const items = isRequest ? state.requests : state.topics;
      const item = items.find(record => record.id === id) || items.find(record => record.aliases?.includes(id));
      view.innerHTML = `<a href="${backUrl}" class="admin-button admin-catalog-back">${arrow}<span>${backLabel}</span></a>
        ${item ? (isRequest ? showRequest(item) : showTopic(item)) :
          `<h1>${detailTitle}</h1><p class="admin-panel admin-empty">Không tìm thấy dữ liệu này.</p>`}`;
    };
  }

  const render = params.has("id") ? showDetail(params.get("id")) : showList();
  function refreshView() {
    state = catalogData.snapshot(remote);
    warning.textContent = remoteError || (remote ? "" : "Chưa tải được dữ liệu đồng bộ. Hãy tải lại trang trên website.");
    warning.hidden = !warning.textContent;
    view.hidden = !remote;
    if (remote) render();
  }
  refreshView();

  let refreshing;
  function refresh() {
    if (location.protocol === "file:") return;
    refreshing ||= (async () => {
      try {
        const { authConfig, authRequest } = await import("../../auth-api.js");
        if (!await authConfig()) return;
        remote = await authRequest("admin/catalog", { role: "admin" });
        remoteError = "";
      } catch (error) {
        remoteError = error.message;
      } finally {
        refreshing = undefined;
        refreshView();
      }
    })();
  }

  window.addEventListener("pageshow", (event) => { if (event.persisted) refresh(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  if (typeof BroadcastChannel === "function") {
    const channel = new BroadcastChannel("ie104-proposals");
    channel.addEventListener("message", refresh);
  }
  refresh();
})();
