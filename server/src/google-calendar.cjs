const { createCipheriv, createDecipheriv, createHash, randomBytes } = require("node:crypto");

const scope = "https://www.googleapis.com/auth/calendar.events.owned";
const tokenUrl = "https://oauth2.googleapis.com/token";
const calendarUrl = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

class CalendarError extends Error {
  constructor(status, code, retryable = false) {
    super(code);
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

const digest = (value) => createHash("sha256").update(value).digest("hex");
const eventId = (uid, id) => digest("ie104:" + uid + ":" + id);
const escapeHtml = (value) => value.replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

function createTokenVault(secret) {
  const key = typeof secret === "string" && /^[0-9a-f]{64}$/i.test(secret) ? Buffer.from(secret, "hex") : null;
  if (!key) throw new CalendarError(503, "calendar-unconfigured");

  return {
    seal(uid, token) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(uid));
      const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
    },
    open(uid, sealed) {
      try {
        const payload = Buffer.from(sealed, "base64");
        const decipher = createDecipheriv("aes-256-gcm", key, payload.subarray(0, 12))
          .setAAD(Buffer.from(uid)).setAuthTag(payload.subarray(12, 28));
        return Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString("utf8");
      } catch {
        throw new CalendarError(409, "calendar-connect-required");
      }
    },
  };
}

const isTopic = (item) => item.kind === "topic" || item.id.endsWith("--deadline");

function buildEvent(item, site) {
  const link = new URL(item.path, site).href;
  const type = isTopic(item) ? "Hạn đề tài" : "Bài nộp";
  const deadline = new Date(item.due).getTime();
  const timeZone = "Asia/Ho_Chi_Minh";
  const allDay = item.due.length === 10;
  const start = allDay ? { date: item.due } : { dateTime: new Date(deadline).toISOString(), timeZone };
  const end = allDay ? { date: new Date(deadline + 86_400_000).toISOString().split("T")[0] }
    : { dateTime: new Date(deadline + 5 * 60_000).toISOString(), timeZone };
  return {
    summary: "[" + type + "] " + item.name,
    description: (item.description ? escapeHtml(item.description).replace(/\r?\n/g, "<br>") + "<br><br>" : "")
      + '<a href="' + escapeHtml(link) + '">Xem chi tiết trong hệ thống IE104</a>',
    start, end,
    source: { title: "Lịch hạn nộp IE104", url: link },
    extendedProperties: { private: { ie104Key: item.id, ie104ExpressRevision: String(item.revision) } },
  };
}

function createGoogleCalendar({ clientId, clientSecret, redirectUri, site, fetcher = globalThis.fetch }) {
  const client = { client_id: clientId, client_secret: clientSecret };

  async function request(url, options) {
    let response;
    try {
      response = await fetcher(url, { ...options, signal: AbortSignal.timeout(10_000) });
    } catch {
      throw new CalendarError(503, "calendar-network", true);
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const reason = data.error?.errors?.[0]?.reason;
      const retryable = response.status === 429 || response.status >= 500
        || ["rateLimitExceeded", "userRateLimitExceeded"].includes(reason);
      const reconnect = data.error === "invalid_grant" || response.status === 401
        || reason === "insufficientPermissions";
      throw new CalendarError(response.status, reconnect ? "calendar-connect-required" : "calendar-google-error", retryable);
    }
    return data;
  }

  function tokenRequest(values) {
    return request(tokenUrl, { method: "POST", body: new URLSearchParams({ ...client, ...values }) });
  }

  function authorized(url, token, method = "GET", body, etag) {
    const headers = { Authorization: "Bearer " + token };
    if (body) headers["Content-Type"] = "application/json";
    if (etag) headers["If-Match"] = etag;
    return request(url, { method, headers, body: body && JSON.stringify(body) });
  }

  function list(token, filters) {
    const url = new URL(calendarUrl);
    url.search = new URLSearchParams({
      maxResults: "250",
      fields: "nextPageToken,items(id,status,extendedProperties/private)",
      ...filters,
    });
    return authorized(url, token);
  }

  const eventKey = event => event.extendedProperties?.private?.ie104Key;

  async function patch(token, id, item) {
    const url = calendarUrl + "/" + encodeURIComponent(id);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      let stored;
      try {
        stored = await authorized(url, token);
      } catch (error) {
        if ([404, 410].includes(error.status)) return "removed";
        throw error;
      }
      if (stored.status === "cancelled") return "removed";
      const properties = stored.extendedProperties?.private;
      const key = eventKey(stored);
      if (!stored.etag || ![item.id, ...item.aliases].includes(key)) return "unlinked";
      const saved = properties.ie104ExpressRevision;
      const current = key === item.id && (item.selectionId
        ? saved === item.revision
        : Number(saved) >= item.revision);
      if (current) return "current";
      // An unedited sample has no authoritative deadline to replace an older export.
      if (item.revision === 0 && saved === undefined) return "current";

      const fields = buildEvent(item, site);
      fields.extendedProperties.private = { ...properties, ...fields.extendedProperties.private };
      try {
        await authorized(url, token, "PATCH", fields, stored.etag);
        return "updated";
      } catch (error) {
        if ([404, 410].includes(error.status)) return "removed";
        if (error.status !== 412) throw error;
      }
    }
    throw new CalendarError(503, "calendar-conflict", true);
  }

  async function reuseEvent(token, id, item) {
    const status = await patch(token, id, item);
    if (status === "removed" || status === "unlinked") return null;
    return { id, status: status === "current" ? "existing" : status };
  }

  async function findExisting(token, item) {
    for (const key of [item.id, ...item.aliases]) {
      let pageToken;
      do {
        const page = await list(token, {
          privateExtendedProperty: "ie104Key=" + key,
          ...(pageToken ? { pageToken } : {}),
        });
        for (const event of page.items ?? []) {
          if (event.status === "cancelled" || eventKey(event) !== key || !/^[a-f0-9]{64}$/.test(event.id)) continue;
          const existing = await reuseEvent(token, event.id, item);
          if (existing) return existing;
        }
        pageToken = page.nextPageToken;
      } while (pageToken);
    }
    return null;
  }

  return {
    list,
    authorizationUrl(state, email) {
      const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      url.search = new URLSearchParams({
        client_id: clientId, redirect_uri: redirectUri, response_type: "code",
        scope: "openid email " + scope, state, access_type: "offline",
        prompt: "consent", login_hint: email,
      });
      return url.href;
    },
    async exchange(code) {
      const credentials = await tokenRequest({ code, redirect_uri: redirectUri, grant_type: "authorization_code" });
      if (!credentials.access_token || !credentials.refresh_token || !credentials.scope?.split(/\s+/).includes(scope)) {
        throw new CalendarError(409, "calendar-consent-required");
      }
      const profile = await authorized("https://openidconnect.googleapis.com/v1/userinfo", credentials.access_token);
      return { profile, refreshToken: credentials.refresh_token };
    },
    async accessToken(refreshToken) {
      const data = await tokenRequest({ refresh_token: refreshToken, grant_type: "refresh_token" });
      if (!data.access_token) throw new CalendarError(409, "calendar-connect-required");
      return data.access_token;
    },
    async upsert(token, firstId, item, linkedId) {
      const existing = (linkedId && await reuseEvent(token, linkedId, item)) || await findExisting(token, item);
      if (existing) return existing;

      const fields = buildEvent(item, site);
      const body = {
        ...fields, transparency: "transparent", visibility: "private",
        colorId: isTopic(item) ? "6" : "9",
        reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 1440 }, { method: "popup", minutes: 60 }] },
      };
      let id = firstId;
      const recoveryDeadline = performance.now() + 30_000;
      do {
        try {
          await authorized(calendarUrl, token, "POST", { ...body, id });
          return { id, status: "added" };
        } catch (error) {
          if (error.status !== 409) throw error;
          const existing = await reuseEvent(token, id, item);
          if (existing) return existing;
          // Google can retain a deleted ID. Retries must try the same replacement IDs.
          id = digest("ie104:replacement:" + id);
        }
      } while (performance.now() < recoveryDeadline);
      throw new CalendarError(503, "calendar-conflict", true);
    },
    patch,
  };
}

module.exports = { CalendarError, buildEvent, createGoogleCalendar, createTokenVault, digest, eventId };
