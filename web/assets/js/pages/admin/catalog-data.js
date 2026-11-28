(() => {
  const withTimezone = (value) =>
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? value + "+07:00" : value;

  function snapshot(remote) {
    return {
      topics: (remote?.topics ?? []).map(topic => ({
        ...topic, members: topic.memberDetails ?? [], aliases: topic.code ? [topic.code] : [],
        dates: topic.dates?.map(withTimezone),
      })),
      requests: (remote?.requests ?? []).map(request => ({
        ...request, date: withTimezone(request.date),
        attachment: request.attachmentName, attachmentFile: Boolean(request.attachment),
      })),
    };
  }

  globalThis.IE104AdminCatalogData = { snapshot };
})();
