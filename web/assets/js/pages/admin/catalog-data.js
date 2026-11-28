(() => {
  const topicStatuses = ["active", "open", "completed", "upcoming", "closed", "registered"];
  const unavailableMessage = "Chưa tải được dữ liệu đồng bộ. Hãy tải lại trang trên website.";
  const withTimezone = (value) =>
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? value + "+07:00" : value;

  function snapshot(remote) {
    if (!Array.isArray(remote?.topics) || !Array.isArray(remote?.requests)) return null;
    return {
      topics: remote.topics.map(topic => ({
        ...topic, members: topic.memberDetails ?? [], aliases: topic.code ? [topic.code] : [],
        dates: topic.dates?.map(withTimezone),
      })),
      requests: remote.requests.map(request => ({
        ...request, date: withTimezone(request.date),
        attachment: request.attachmentName, attachmentFile: Boolean(request.attachment),
      })),
    };
  }

  function watch(onUpdate) {
    const bootstrap = document.getElementById("ie104-admin-catalog-data");
    let data = bootstrap ? snapshot(JSON.parse(bootstrap.textContent)) : null;
    onUpdate(data);
    if (!/^https?:$/.test(location.protocol)) return;

    let refreshing = false;
    let refreshQueued = false;
    async function refresh() {
      if (refreshing) {
        refreshQueued = true;
        return;
      }
      refreshing = true;
      let errorMessage = "";
      try {
        const { authConfig, authRequest } = await import("../../auth-api.js");
        if (await authConfig()) {
          const updated = snapshot(await authRequest("admin/catalog", { role: "admin" }));
          if (updated) data = updated;
          else errorMessage = unavailableMessage;
        }
      } catch (error) {
        errorMessage = error.message;
      }
      refreshing = false;
      onUpdate(data, errorMessage);
      if (refreshQueued) {
        refreshQueued = false;
        void refresh();
      }
    }

    window.addEventListener("pageshow", (event) => { if (event.persisted) void refresh(); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) void refresh(); });
    if (typeof BroadcastChannel === "function") {
      const channel = new BroadcastChannel("ie104-proposals");
      channel.addEventListener("message", refresh);
    }
    if (!data) void refresh();
  }

  globalThis.IE104AdminCatalogData = { topicStatuses, unavailableMessage, watch };
})();
