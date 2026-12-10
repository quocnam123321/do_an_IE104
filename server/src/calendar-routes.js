import express from "express";
import { sameOrigin } from "./auth-routes.js";
import { activeAccount, createToken, fingerprint, isToken, requiredRole, requireSameAccount,
  systemDemoEnabled, transaction } from "./auth-security.js";
import { pool } from "./db.js";
import { calendarItem, deferCalendarLink, discoveryConnection, forgetCalendarLink, pendingCalendarLinks, readCalendarIdentity,
  readCalendarItems, readCalendarSelection, readConnection, readLecturerCalendarReports, recordCalendarLink, saveCalendarConnection,
  suspendConnection, updateDiscovery } from "./calendar-data.js";
import { CalendarError, createGoogleCalendar, createTokenVault, eventId } from "./google-calendar.cjs";

const callbackPath = "/api/calendar/oauth/callback";
const deadlinePage = role => `/pages/${role === "lecturer" ? "giang-vien" : "sinh-vien"}/lich-han-nop.html`;

function calendarConfig() {
  const clientId = process.env.GOOGLE_CALENDAR_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CALENDAR_CLIENT_SECRET?.trim();
  const redirect = URL.parse(process.env.GOOGLE_CALENDAR_REDIRECT_URI?.trim() ?? "");
  const loopback = redirect?.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(redirect.hostname);
  const origin = process.env.APP_ORIGIN?.trim();
  if (!clientId || !clientSecret || !redirect || (!loopback && redirect.protocol !== "https:")
      || redirect.pathname !== callbackPath || redirect.search || redirect.hash || redirect.username || redirect.password
      || (origin && redirect.origin !== origin)) throw new CalendarError(503, "calendar-unconfigured");
  const vault = createTokenVault(process.env.CALENDAR_TOKEN_KEY?.trim());
  const google = createGoogleCalendar({ clientId, clientSecret, redirectUri: redirect.href, site: redirect.origin });
  return { google, vault, origin: redirect.origin };
}

async function accessToken(client, config, connection) {
  try {
    return await config.google.accessToken(config.vault.open(connection.account_id, connection.refresh_token));
  } catch (error) {
    if (error.code === "calendar-connect-required") {
      await suspendConnection(client, connection);
      throw new CalendarError(409, error.code);
    }
    throw error;
  }
}

async function finishAuthorization(request) {
  const { state, code, error } = request.query;
  if (!isToken(state)) return { role: "student", result: "expired" };
  const { rows: [pending] } = await pool.query(`
    SELECT oauth.account_id, account.role FROM calendar_oauth_states oauth
    JOIN accounts account ON account.id = oauth.account_id
    WHERE oauth.state_hash = $1 AND oauth.expires_at > now()
  `, [fingerprint(state)]);
  const role = pending?.role === "lecturer" ? "lecturer" : "student";
  const outcome = result => ({ role, result });
  const account = await activeAccount(request, role);
  if (!pending || account?.id !== pending.account_id || account.role !== role) return outcome("expired");
  const { rowCount } = await pool.query(`
    DELETE FROM calendar_oauth_states WHERE state_hash = $1 AND account_id = $2 AND expires_at > now()
  `, [fingerprint(state), account.id]);
  if (!rowCount) return outcome("expired");
  if (error || typeof code !== "string" || !code || code.length > 2048) return outcome("denied");
  try {
    const identity = await readCalendarIdentity(pool, account.id);
    if (!identity?.email) return outcome("denied");
    const { google, vault } = calendarConfig();
    const { profile, refreshToken } = await google.exchange(code);
    if (profile.email_verified !== true || profile.email?.trim().toLowerCase() !== identity.email
        || typeof profile.sub !== "string" || !profile.sub
        || (identity.google_sub && profile.sub !== identity.google_sub)) return outcome("account-mismatch");
    const connected = await saveCalendarConnection(account.id, profile.sub, identity.email, vault.seal(account.id, refreshToken));
    return outcome(connected ? "connected" : "account-mismatch");
  } catch (error) {
    if (error.code === "23505") return outcome("account-mismatch");
    console.warn("Kết nối Google Calendar thất bại:", error.code ?? error.name);
    return outcome("failed");
  }
}

export const calendarRouter = express.Router();
calendarRouter.use((_request, response, next) => {
  response.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  next();
});
calendarRouter.get("/oauth/callback", async (request, response) => {
  const { role, result } = await finishAuthorization(request);
  response.redirect(303, deadlinePage(role) + "?calendar=" + result);
});
calendarRouter.use(sameOrigin, express.json({ limit: "16kb" }));

const calendarAccount = [requiredRole(), (request, response, next) => {
  if (!["student", "lecturer"].includes(response.locals.account.role)) throw new CalendarError(403, "calendar-access-denied");
  next();
}, requireSameAccount];

calendarRouter.post("/events", calendarAccount, async (_request, response) => {
  const account = response.locals.account;
  if (account.role === "lecturer") {
    const [identity, events, personalEvents] = await Promise.all([
      readCalendarIdentity(pool, account.id), readCalendarItems(pool, account.id), readLecturerCalendarReports(pool, account.id),
    ]);
    return response.json({ events, personalEvents, canExport: Boolean(identity?.email) });
  }
  const [identity, { rows }] = await Promise.all([
    readCalendarIdentity(pool, response.locals.account.id),
    pool.query("SELECT * FROM calendar_demo_items WHERE $1 ORDER BY due, id", [systemDemoEnabled]),
  ]);
  response.json({ events: rows.map(calendarItem), canExport: Boolean(identity?.email) });
});

calendarRouter.post("/connect", calendarAccount, async (request, response) => {
  const identity = await readCalendarIdentity(pool, response.locals.account.id);
  if (!identity?.email) throw new CalendarError(403, "calendar-account-required");
  const config = calendarConfig();
  if (request.get("origin") !== config.origin) throw new CalendarError(403, "calendar-origin-denied");
  const state = createToken();
  await pool.query(`
    INSERT INTO calendar_oauth_states (state_hash, account_id, expires_at)
    VALUES ($1, $2, now() + interval '10 minutes')
  `, [fingerprint(state), response.locals.account.id]);
  response.json({ url: config.google.authorizationUrl(state, identity.email) });
});

async function exportItem(client, google, token, item, connection, links) {
  const accountId = connection.account_id;
  const linkedId = links.get(item.id);
  const { id, status } = await google.upsert(token, eventId(connection.google_sub, item.id), item, linkedId);
  if (!item.selectionId) {
    if (linkedId && linkedId !== id) {
      await forgetCalendarLink(client, { account_id: accountId, id: item.id, google_event_id: linkedId });
    }
    await recordCalendarLink(client, accountId, item.id, id, item.revision);
  }
  return { id: item.selectionId ?? item.id, status };
}

calendarRouter.post("/add", calendarAccount, async (request, response) => {
  const account = response.locals.account;
  const identity = await readCalendarIdentity(pool, account.id);
  if (!identity?.email) throw new CalendarError(403, "calendar-account-required");
  const { ids, personal } = readCalendarSelection(request.body);
  const results = await transaction(async client => {
    // Cùng một tài khoản chỉ có một lượt tạo sự kiện tại một thời điểm.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text, 104))", [account.id]);
    const shared = await readCalendarItems(client, account.id, ids);
    if (shared.length !== ids.length) throw new CalendarError(403, "calendar-access-denied");
    let personalItems = personal;
    if (account.role === "lecturer" && personal.length) {
      const reports = new Map((await readLecturerCalendarReports(client, account.id)).map(item => [item.selectionId, item]));
      personalItems = personal.map(item => reports.get(item.selectionId));
      if (personalItems.some(item => !item)) throw new CalendarError(403, "calendar-access-denied");
    }
    const config = calendarConfig();
    const connection = await readConnection(client, account.id);
    if (!connection) return null;
    try {
      const token = await accessToken(client, config, connection);
      const { rows } = await client.query(`
        SELECT item_id, google_event_id FROM calendar_event_links WHERE account_id = $1 AND item_id = ANY($2)
      `, [account.id, ids]);
      const links = new Map(rows.map(row => [row.item_id, row.google_event_id]));
      const items = [...shared, ...personalItems];
      const outcomes = await Promise.allSettled(items.map(item => exportItem(client, config.google, token, item, connection, links)));
      if (outcomes.every(result => result.reason?.code === "calendar-connect-required")) {
        await suspendConnection(client, connection);
        return null;
      }
      return outcomes.map((result, index) => result.value ??
        { id: items[index].selectionId ?? items[index].id, status: "failed" });
    } catch (error) {
      if (error.code === "calendar-connect-required") return null;
      throw error;
    }
  });
  if (!results) throw new CalendarError(409, "calendar-connect-required");
  response.json({ results });
});

calendarRouter.post("/demo-requirement", requiredRole("lecturer"), requireSameAccount, async (request, response) => {
  const { id, revision, due } = request.body ?? {};
  if (!systemDemoEnabled && due === undefined) return response.json({ event: null });
  if (!systemDemoEnabled || typeof id !== "string" || !/^(thu-vien|ban-sach)--requirement-\d+$/.test(id)) {
    throw new CalendarError(404, "calendar-unknown-event");
  }
  if (due === undefined) {
    const { rows: [row] } = await pool.query("SELECT * FROM calendar_demo_items WHERE id = $1", [id]);
    return response.json({ event: row ? calendarItem(row) : null });
  }
  const instant = typeof due === "string" ? Date.parse(due) : NaN;
  if (!Number.isInteger(revision) || revision < 0 || !Number.isFinite(instant)
      || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}\+07:00$/.test(due)
      || new Date(instant + 7 * 3_600_000).toISOString().slice(0, 16) !== due.slice(0, 16)) {
    throw new CalendarError(400, "calendar-invalid-edit");
  }
  const { rows: [row] } = await pool.query(`
    UPDATE calendar_demo_items SET due = $3, revision = revision + 1 WHERE id = $1 AND revision = $2 RETURNING *
  `, [id, revision, due]);
  if (!row) throw new CalendarError(409, "calendar-stale-edit");
  response.json({ event: calendarItem(row) });
});

calendarRouter.use((error, _request, response, next) => {
  if (!(error instanceof CalendarError)) return next(error);
  response.status(error.status).json({ code: error.code });
});

async function discoverEvents(client, config, connection) {
  try {
    const token = await accessToken(client, config, connection);
    const page = await config.google.list(token, connection.discovery_page ? { pageToken: connection.discovery_page } : {});
    const byKey = new Map();
    for (const item of await readCalendarItems(client, connection.account_id)) {
      for (const key of [item.id, ...item.aliases]) byKey.set(key, item.id);
    }
    for (const event of page.items ?? []) {
      const id = byKey.get(event.extendedProperties?.private?.ie104Key);
      if (id && event.status !== "cancelled" && /^[a-f0-9]{64}$/.test(event.id)) {
        await recordCalendarLink(client, connection.account_id, id, event.id, -1);
      }
    }
    await updateDiscovery(client, connection, page.nextPageToken);
  } catch (error) {
    if (error.code === "calendar-connect-required") await suspendConnection(client, connection);
    else await updateDiscovery(client, connection, [400, 410].includes(error.status) ? null : connection.discovery_page, true);
    console.warn("Chưa đối chiếu được lịch Google:", error.code ?? error.name);
  }
}

export async function syncCalendar() {
  let config;
  try { config = calendarConfig(); }
  catch { return; }
  await transaction(async client => {
    const { rows: [{ locked }] } = await client.query("SELECT pg_try_advisory_xact_lock(104, 2) AS locked");
    if (!locked) return;
    const lockedAccounts = new Map();
    async function lockAccount(id) {
      if (!lockedAccounts.has(id)) {
        const { rows: [row] } = await client.query("SELECT pg_try_advisory_xact_lock(hashtextextended($1::text, 104)) AS locked", [id]);
        lockedAccounts.set(id, row.locked);
      }
      return lockedAccounts.get(id);
    }
    await client.query("DELETE FROM calendar_oauth_states WHERE expires_at <= now()");
    const discovery = await discoveryConnection(client);
    if (discovery && await lockAccount(discovery.account_id)) await discoverEvents(client, config, discovery);
    const tokens = new Map();
    for (const row of await pendingCalendarLinks(client)) {
      if (!await lockAccount(row.account_id)) continue;
      try {
        if (!tokens.has(row.account_id)) tokens.set(row.account_id, accessToken(client, config, row));
        const token = await tokens.get(row.account_id);
        await config.google.patch(token, row.google_event_id, calendarItem(row));
        await recordCalendarLink(client, row.account_id, row.id, row.google_event_id, row.revision);
      } catch (error) {
        if (error.code === "calendar-connect-required") await suspendConnection(client, row);
        else await deferCalendarLink(client, row);
        console.warn("Dời lượt đồng bộ Google Calendar:", error.code ?? error.name);
      }
    }
  });
}

export function startCalendarSync() {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await syncCalendar(); }
    catch (error) { console.warn("Đồng bộ Google Calendar thất bại:", error.code ?? error.name); }
    finally { running = false; }
  };
  void run();
  const timer = setInterval(run, 15_000).unref();
  return () => clearInterval(timer);
}
