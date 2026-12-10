import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import pg from "pg";

test("Calendar OAuth uses the stored role when student and lecturer sessions coexist", {
  skip: process.env.IE104_TEST_CALENDAR_DB !== "1",
}, async () => {
  const database = new URL(process.env.DATABASE_URL);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(database.hostname), "Use a local test database");
  const schema = "ie104_calendar_roles_" + randomBytes(8).toString("hex");
  const connection = new pg.Client({ connectionString: database.href });
  await connection.connect();
  let pool, server;
  const realFetch = globalThis.fetch;
  try {
    await connection.query(`CREATE SCHEMA ${schema}`);
    await connection.query(`SET search_path TO ${schema}`);
    await connection.query(`
      CREATE TABLE accounts (id uuid PRIMARY KEY, email text, role text, status text,
        is_demo boolean DEFAULT false, is_locked boolean DEFAULT false);
      CREATE TABLE sessions (token_hash text PRIMARY KEY, account_id uuid, expires_at timestamptz);
      CREATE TABLE google_identities (account_id uuid PRIMARY KEY, google_sub text, authoritative_email text);
      CREATE TABLE calendar_oauth_states (state_hash text PRIMARY KEY, account_id uuid, expires_at timestamptz);
      CREATE TABLE calendar_connections (account_id uuid PRIMARY KEY, google_sub text UNIQUE, email text, refresh_token text,
        discovery_page text, discovery_due_at timestamptz, reconnect_required boolean DEFAULT false);
      CREATE TABLE proposals (id uuid PRIMARY KEY, demo_directory_id text, title text, content jsonb);
      CREATE TABLE registrations (id uuid PRIMARY KEY, topic_code text, topic_snapshot jsonb);
      CREATE TABLE lecturer_topics (code text PRIMARY KEY, is_demo boolean);
      CREATE TABLE projects (id uuid PRIMARY KEY, proposal_id uuid, registration_id uuid, demo_catalog_id text,
        supervisor_account_id uuid, status text);
      CREATE TABLE project_members (project_id uuid, account_id uuid);
      CREATE TABLE supervision_invitations (project_id uuid, lecturer_account_id uuid, status text);
    `);
    const student = randomUUID(), lecturer = randomUUID(), admin = randomUUID(), demo = randomUUID();
    const studentToken = randomBytes(32).toString("base64url");
    const lecturerToken = randomBytes(32).toString("base64url");
    const adminToken = randomBytes(32).toString("base64url");
    const demoToken = randomBytes(32).toString("base64url");
    const hash = value => createHash("sha256").update(value).digest("hex");
    await connection.query(`INSERT INTO accounts (id,email,role,status,is_demo) VALUES
      ($1,'student@example.test','student','active',false),
      ($2,'lecturer@example.test','lecturer','active',false),
      ($3,'admin@example.test','admin','active',false),
      ($4,'demo@example.test','lecturer','active',true)`, [student, lecturer, admin, demo]);
    await connection.query(`INSERT INTO sessions VALUES
      ($1,$2,now()+interval '1 hour'),($3,$4,now()+interval '1 hour'),
      ($5,$6,now()+interval '1 hour'),($7,$8,now()+interval '1 hour')`,
    [hash(studentToken), student, hash(lecturerToken), lecturer, hash(adminToken), admin, hash(demoToken), demo]);
    const app = express();
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    database.searchParams.set("options", `-c search_path=${schema}`);
    Object.assign(process.env, {
      DATABASE_URL: database.href, IE104_DEMO_MODE: "1", APP_ORIGIN: origin,
      GOOGLE_CALENDAR_CLIENT_ID: "test-client", GOOGLE_CALENDAR_CLIENT_SECRET: "test-secret",
      GOOGLE_CALENDAR_REDIRECT_URI: origin + "/api/calendar/oauth/callback",
      CALENDAR_TOKEN_KEY: randomBytes(32).toString("hex"),
    });
    globalThis.fetch = async (resource, options = {}) => {
      const url = new URL(resource);
      if (url.origin === "https://oauth2.googleapis.com") return Response.json({
        access_token: "test-access", refresh_token: "test-refresh", scope: "https://www.googleapis.com/auth/calendar.events.owned",
      });
      if (url.origin === "https://openidconnect.googleapis.com") return Response.json({
        email: "lecturer@example.test", sub: "lecturer-google", email_verified: true,
      });
      return realFetch(resource, options);
    };
    ({ pool } = await import("../src/db.js"));
    const { calendarRouter } = await import("../src/calendar-routes.js");
    app.use("/api/calendar", calendarRouter);
    app.use((error, _request, response, _next) => response.status(error.status ?? 500).json({ error: error.message }));
    // The main cookie belongs to the student; the lecturer has a separate role cookie.
    const cookie = `ie104_session=${studentToken}; ie104_session_student=${studentToken}; ie104_session_lecturer=${lecturerToken}`;
    const connect = async (role, account, cookies = cookie) => fetch(origin + "/api/calendar/connect", {
      method: "POST", headers: { Origin: origin, "Content-Type": "application/json", Cookie: cookies,
        "X-IE104-Role": role, "X-IE104-Account": account }, body: "{}",
    });
    const authorize = await connect("lecturer", lecturer);
    assert.equal(authorize.status, 200);
    const state = new URL((await authorize.json()).url).searchParams.get("state");
    const callback = origin + "/api/calendar/oauth/callback?code=test&state=" + state;
    const wrongSession = await fetch(callback, { redirect: "manual", headers: { Cookie: `ie104_session=${studentToken}` } });
    assert.match(wrongSession.headers.get("location"), /giang-vien\/lich-han-nop.html\?calendar=expired$/);
    const success = await fetch(callback, { redirect: "manual", headers: { Cookie: cookie } });
    assert.match(success.headers.get("location"), /giang-vien\/lich-han-nop.html\?calendar=connected$/);
    const { rows } = await connection.query("SELECT account_id FROM calendar_connections");
    assert.deepEqual(rows.map(row => row.account_id), [lecturer]);
    assert.equal((await connection.query("SELECT * FROM calendar_oauth_states")).rows.length, 0);
    assert.equal((await connect("admin", admin, `ie104_session=${adminToken}`)).status, 403);
    assert.equal((await connect("lecturer", demo, `ie104_session=${demoToken}`)).status, 403);
    // Sample report dates come from the same catalogue used by the seed migration.
    const { loadCatalog } = await import("../src/demo-workspace-catalog.js");
    const { readLecturerCalendarReports } = await import("../src/calendar-data.js");
    const sample = (await loadCatalog()).myTopics.find(project => project.id === "UIT-SV-ISE-001");
    assert.ok(sample);
    await connection.query("INSERT INTO projects (id,demo_catalog_id,supervisor_account_id,status) VALUES ($1,$2,$3,'dang-thuc-hien')",
      [randomUUID(), sample.id, demo]);
    const reports = await readLecturerCalendarReports(pool, lecturer);
    assert.equal(reports.length, 2);
    assert.equal(reports.find(item => item.selectionId.endsWith("--progress-report")).due, sample.progressReportDate);
    assert.equal(reports.find(item => item.selectionId.endsWith("--deadline")).due, sample.finalReportDate);
    assert.equal((await readLecturerCalendarReports(pool, demo)).length, 0);
  } finally {
    globalThis.fetch = realFetch;
    if (server) await new Promise(resolve => server.close(resolve));
    await pool?.end();
    await connection.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await connection.end();
  }
});
