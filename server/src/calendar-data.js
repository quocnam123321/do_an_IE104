import { pool } from "./db.js";
import { isUuid, systemDemoEnabled } from "./auth-security.js";
import { CalendarError, digest } from "./google-calendar.cjs";
import { loadCatalog } from "./demo-workspace-catalog.js";

const access = parameter => `(CASE WHEN ${parameter} THEN item.demo ELSE NOT item.demo AND EXISTS (
  SELECT 1 FROM projects project WHERE project.id = item.project_id AND (
    (account.role = 'student' AND EXISTS (SELECT 1 FROM project_members member
      WHERE member.project_id = project.id AND member.account_id = account.id))
    OR (account.role = 'lecturer' AND (project.supervisor_account_id = account.id OR EXISTS (
      SELECT 1 FROM supervision_invitations invitation WHERE invitation.project_id = project.id
        AND invitation.lecturer_account_id = account.id AND invitation.status = 'accepted'
    )))
  )
) END)`;
const eligible = `account.role IN ('student', 'lecturer') AND account.status = 'active' AND NOT account.is_locked AND NOT account.is_demo`;
const email = "lower(btrim(COALESCE(identity.authoritative_email, account.email)))";
const validConnection = `${eligible} AND ${email} = connection.email
  AND (identity.google_sub IS NULL OR identity.google_sub = connection.google_sub)
  AND NOT connection.reconnect_required`;
const calendarTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
});
const personalKey = id => "personal:" + digest(id);

export function calendarItem(row) {
  const aliases = row.requirement_id
    ? [personalKey(`${row.topic}--${row.requirement_id}`)]
    : [personalKey(row.id), personalKey(`${row.topic === "thu-vien" ? "DA001" : "DA002"}--${row.id.split("--")[1]}`)];
  return {
    id: row.id, topic: row.topic, name: row.title, description: row.description,
    path: row.calendar_role === "lecturer" && row.project_id
      ? `pages/giang-vien/chi-tiet-de-tai-dang-huong-dan-giang-vien.html?project=${encodeURIComponent(row.topic)}#bai-nop` : row.path,
    due: calendarTime.format(row.due).replace(" ", "T") + "+07:00", revision: row.revision, aliases,
  };
}

export async function readCalendarItems(client, accountId, ids = null) {
  const { rows } = await client.query(`
    SELECT item.*, account.role AS calendar_role FROM calendar_items item JOIN accounts account ON account.id = $1
    WHERE ${eligible} AND ${access("$2")} AND ($3::text[] IS NULL OR item.id = ANY($3))
  `, [accountId, systemDemoEnabled, ids]);
  return rows.map(calendarItem);
}

let sampleCatalog;
export async function readLecturerCalendarReports(client, accountId) {
  const { rows } = await client.query(`
    SELECT project.id, project.demo_catalog_id, project.proposal_id,
      proposal.title, proposal.content, registration.topic_snapshot
    FROM projects project
    LEFT JOIN proposals proposal ON proposal.id = project.proposal_id
    LEFT JOIN registrations registration ON registration.id = project.registration_id
    LEFT JOIN lecturer_topics lecturer_topic ON lecturer_topic.code = registration.topic_code
    CROSS JOIN LATERAL (SELECT project.id AS project_id,
      COALESCE(project.demo_catalog_id IS NOT NULL OR lecturer_topic.is_demo OR proposal.demo_directory_id IS NOT NULL, false) AS demo) item
    JOIN accounts account ON account.id = $1
    WHERE ${eligible} AND account.role = 'lecturer' AND project.status = 'dang-thuc-hien' AND ${access("$2")}
  `, [accountId, systemDemoEnabled]);
  const samples = systemDemoEnabled && rows.some(row => row.demo_catalog_id)
    ? (await (sampleCatalog ??= loadCatalog())).myTopics : [];
  return rows.flatMap(row => {
    const source = row.demo_catalog_id ? samples.find(project => project.id === row.demo_catalog_id)
      : row.proposal_id ? row.content : row.topic_snapshot;
    if (!source) return [];
    const topic = row.demo_catalog_id || `${row.proposal_id ? "DT-DX-" : "DT-DK-"}${row.id}`;
    const outline = source.outline;
    const title = row.demo_catalog_id ? source.title : row.title || source.title;
    const dates = [
      ["progress-report", "Hạn nộp báo cáo tiến độ", outline?.progressReportDate || source.progressReportDate],
      ["deadline", "Hạn nộp báo cáo cuối cùng", outline?.finalReportDate || outline?.endDate || source.finalReportDate || source.completesAt],
    ];
    return dates.flatMap(([key, name, due]) => {
      if (!due) return [];
      try {
        const { personal: [item] } = readCalendarSelection({ personalEvents: [{
          id: `${topic}--${key}`, name, project: title || "", due, kind: "topic",
        }] });
        return [{ ...item, topic,
          path: `pages/giang-vien/chi-tiet-de-tai-dang-huong-dan-giang-vien.html?project=${encodeURIComponent(topic)}#tong-quan` }];
      } catch (error) {
        if (error instanceof CalendarError) return [];
        throw error;
      }
    });
  });
}

export async function readCalendarIdentity(client, accountId) {
  const { rows: [identity] } = await client.query(`
    SELECT ${email} AS email, identity.google_sub
    FROM accounts account LEFT JOIN google_identities identity ON identity.account_id = account.id
    WHERE account.id = $1 AND ${eligible}
  `, [accountId]);
  return identity;
}

export async function readConnection(client, accountId) {
  const { rows: [connection] } = await client.query(`
    SELECT connection.* FROM calendar_connections connection
    JOIN accounts account ON account.id = connection.account_id
    LEFT JOIN google_identities identity ON identity.account_id = account.id
    WHERE account.id = $1 AND ${validConnection}
  `, [accountId]);
  return connection;
}

export async function saveCalendarConnection(accountId, googleSub, address, encrypted) {
  const result = await pool.query(`
    INSERT INTO calendar_connections (account_id, google_sub, email, refresh_token)
    VALUES ($1, $2, $3, $4)
    ON CONFLICT (account_id) DO UPDATE
      SET refresh_token = excluded.refresh_token, email = excluded.email,
        discovery_page = NULL, discovery_due_at = now(), reconnect_required = false
      WHERE calendar_connections.google_sub = excluded.google_sub
    RETURNING account_id
  `, [accountId, googleSub, address, encrypted]);
  return Boolean(result.rowCount);
}

export async function recordCalendarLink(client, accountId, itemId, eventId, revision) {
  await client.query(`
    WITH inserted AS (
      INSERT INTO calendar_event_links (account_id, item_id, google_event_id, synced_revision)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT DO NOTHING
      RETURNING item_id
    )
    UPDATE calendar_event_links
      SET synced_revision = GREATEST(synced_revision, $4), retry_at = now(), attempts = 0
      WHERE account_id = $1 AND item_id = $2 AND google_event_id = $3 AND $4 >= synced_revision
        AND NOT EXISTS (SELECT 1 FROM inserted)
  `, [accountId, itemId, eventId, revision]);
}

export async function suspendConnection(client, connection) {
  await client.query(`
    UPDATE calendar_connections SET reconnect_required = true
    WHERE account_id = $1 AND refresh_token = $2
  `, [connection.account_id, connection.refresh_token]);
}

export async function discoveryConnection(client) {
  const { rows: [connection] } = await client.query(`
    SELECT connection.* FROM calendar_connections connection
    JOIN accounts account ON account.id = connection.account_id
    LEFT JOIN google_identities identity ON identity.account_id = account.id
    WHERE ${validConnection} AND discovery_due_at <= now()
    ORDER BY discovery_due_at, account.id LIMIT 1
  `);
  return connection;
}

export async function updateDiscovery(client, connection, pageToken, failed = false) {
  const due = failed ? "now() + interval '2 minutes'" : pageToken ? "now()" : "NULL";
  await client.query(`
    UPDATE calendar_connections SET discovery_page = $3, discovery_due_at = ${due}
    WHERE account_id = $1 AND refresh_token = $2
  `, [connection.account_id, connection.refresh_token, pageToken ?? null]);
}

export async function pendingCalendarLinks(client) {
  const { rows } = await client.query(`
    SELECT item.*, account.role AS calendar_role, link.account_id, link.google_event_id, link.attempts,
      connection.refresh_token
    FROM calendar_event_links link
    JOIN calendar_connections connection ON connection.account_id = link.account_id
    JOIN accounts account ON account.id = link.account_id
    LEFT JOIN google_identities identity ON identity.account_id = account.id
    JOIN calendar_items item ON item.id = link.item_id
    WHERE ${validConnection} AND ${access("$1")}
      AND item.revision > link.synced_revision AND link.retry_at <= now()
    ORDER BY link.retry_at, link.account_id, link.item_id LIMIT 12
  `, [systemDemoEnabled]);
  return rows;
}

export async function deferCalendarLink(client, row) {
  const seconds = 60 * 2 ** Math.min(row.attempts, 6);
  await client.query(`
    UPDATE calendar_event_links SET attempts = attempts + 1, retry_at = now() + $5 * interval '1 second'
    WHERE account_id = $1 AND item_id = $2 AND google_event_id = $3 AND synced_revision < $4
  `, [row.account_id, row.id, row.google_event_id, row.revision, seconds]);
}

export async function forgetCalendarLink(client, row) {
  await client.query(`
    DELETE FROM calendar_event_links
    WHERE account_id = $1 AND item_id = $2 AND google_event_id = $3
  `, [row.account_id, row.id, row.google_event_id]);
}

export function readCalendarSelection(input) {
  const { ids = [], personalEvents = [] } = input ?? {};
  const invalid = () => new CalendarError(400, "calendar-invalid-events");
  if (!Array.isArray(ids) || !Array.isArray(personalEvents)
      || ids.length + personalEvents.length < 1 || ids.length + personalEvents.length > 5
      || ids.some(id => typeof id !== "string" || (
        !/^(?:thu-vien|ban-sach)--(?:deadline|requirement-\d+)$/.test(id)
        && !(id.startsWith("requirement:") && isUuid(id.slice(12)))
      ))) throw invalid();
  const personal = new Map();
  for (const raw of personalEvents) {
    const { id, name, project, due, kind } = raw ?? {};
    if (typeof id !== "string" || !id.trim() || id.length > 256
        || typeof name !== "string" || !name.trim() || name.length > 300
        || typeof project !== "string" || project.length > 300
        || !["topic", "submission"].includes(kind) || typeof due !== "string") throw invalid();
    const parts = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2})(?::(\d{2}))?\+07:00)?$/.exec(due);
    if (!parts || parts[1].startsWith("0000") || !Number.isFinite(Date.parse(due))) throw invalid();
    const [, date, time = "00:00", seconds = "00"] = parts;
    const normalized = `${date}T${time}:${seconds}`;
    if (new Date(normalized + "Z").toISOString().slice(0, 19) !== normalized) throw invalid();
    personal.set(id, {
      id: personalKey(id), selectionId: id, aliases: [], kind, name: name.trim(), due,
      description: project.trim(), path: "pages/sinh-vien/lich-han-nop.html",
      revision: digest(JSON.stringify([name.trim(), project.trim(), due, kind])),
    });
  }
  return { ids: [...new Set(ids)], personal: [...personal.values()] };
}
