import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import test from "node:test";
import express from "express";
import pg from "pg";

const integration = process.env.IE104_TEST_CALENDAR_DB === "1";
const hash = text => createHash("sha256").update(text).digest("hex");
const json = (data, status = 200) => Response.json(data, { status });
const scope = "https://www.googleapis.com/auth/calendar.events.owned";

test("Express reuses Google Calendar events, replaces deleted copies and updates deadlines", { skip: !integration }, async () => {
  const database = new URL(process.env.DATABASE_URL);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(database.hostname), "Use a local test database");
  const setup = new pg.Client({ connectionString: database.href });
  const schema = "ie104_calendar_test_" + randomBytes(8).toString("hex");
  await setup.connect();
  const realFetch = globalThis.fetch;
  let server;
  let pool;
  try {
    await setup.query(`CREATE SCHEMA ${schema}`);
    await setup.query(`SET search_path TO ${schema}`);
    await setup.query(`
      CREATE TABLE accounts (id uuid PRIMARY KEY, email text, role text, status text,
        is_demo boolean NOT NULL DEFAULT false, is_locked boolean NOT NULL DEFAULT false);
      CREATE TABLE sessions (token_hash text PRIMARY KEY, account_id uuid, expires_at timestamptz);
      CREATE TABLE google_identities (account_id uuid PRIMARY KEY, google_sub text, authoritative_email text);
      CREATE TABLE proposals (id uuid PRIMARY KEY, demo_directory_id text, title text, content jsonb);
      CREATE TABLE registrations (id uuid PRIMARY KEY, topic_code text, topic_snapshot jsonb);
      CREATE TABLE lecturer_topics (code text PRIMARY KEY, is_demo boolean);
      CREATE TABLE projects (id uuid PRIMARY KEY, proposal_id uuid, registration_id uuid, demo_catalog_id text,
        supervisor_account_id uuid, status text DEFAULT 'dang-thuc-hien');
      CREATE TABLE project_members (project_id uuid, account_id uuid);
      CREATE TABLE supervision_invitations (project_id uuid, lecturer_account_id uuid, status text);
      CREATE TABLE project_submission_requirements (id uuid PRIMARY KEY, project_id uuid, title text,
        content text, deadline timestamptz);
    `);
    await setup.query(await readFile(new URL("../migrations/036-google-calendar.sql", import.meta.url), "utf8"));
    const studentId = randomUUID();
    const lecturerId = randomUUID();
    const studentToken = randomBytes(32).toString("base64url");
    const lecturerToken = randomBytes(32).toString("base64url");
    const email = "student@example.test";
    const googleId = "google-student";
    await setup.query("INSERT INTO accounts VALUES ($1,$2,'student','active'), ($3,NULL,'lecturer','active')",
      [studentId, email, lecturerId]);
    await setup.query("INSERT INTO google_identities VALUES ($1,$2,$3)", [studentId, googleId, email]);
    await setup.query("INSERT INTO sessions VALUES ($1,$2,now() + interval '1 hour'), ($3,$4,now() + interval '1 hour')",
      [hash(studentToken), studentId, hash(lecturerToken), lecturerId]);
    const project = randomUUID();
    const outsiderProject = randomUUID();
    const oldRequirement = randomUUID();
    const newRequirement = randomUUID();
    const deniedRequirement = randomUUID();
    await setup.query("INSERT INTO projects (id,proposal_id,supervisor_account_id) VALUES ($1,$1,$3), ($2,$2,NULL)", [project, outsiderProject, lecturerId]);
    await setup.query("INSERT INTO proposals (id,title,content) VALUES ($1,'Đề tài đang hướng dẫn',$2)",
      [project, { outline: { progressReportDate: "2027-01-10", finalReportDate: "2027-02-10" } }]);
    await setup.query("INSERT INTO project_members VALUES ($1,$2)", [project, studentId]);
    const oldDue = "2027-01-01T19:30:00+07:00";
    await setup.query(`
      INSERT INTO project_submission_requirements VALUES
        ($1,$4,'Báo cáo','Tóm tắt',$6), ($2,$4,'Bài nộp mới','Nội dung',$6), ($3,$5,'Không có quyền','Nội dung',$6)
    `, [oldRequirement, newRequirement, deniedRequirement, project, outsiderProject, oldDue]);

    const oldKey = "personal:" + hash(`DT-DX-${project}--${oldRequirement}`);
    const oldEventId = hash("old-event-id");
    const newEventId = hash(`ie104:${googleId}:requirement:${newRequirement}`);
    const events = new Map([[oldEventId, { id: oldEventId, owner: googleId, etag: "old", status: "confirmed",
      extendedProperties: { private: { ie104Key: oldKey, ie104Revision: "old-hash" } } }]]);
    let insertions = 0;
    let failPatch = false;
    let loseNextInsertResponse = false;
    let hideNewEventFromList;
    let goneId;
    let oauthProfile = { email, email_verified: true, sub: googleId };
    globalThis.fetch = async (resource, options = {}) => {
      const url = new URL(resource);
      if (url.origin === "https://oauth2.googleapis.com") {
        const owner = options.body.get("refresh_token")?.slice("refresh:".length) || oauthProfile.sub;
        return json({ access_token: "access:" + owner, refresh_token: "refresh:" + owner, scope });
      }
      if (url.origin === "https://openidconnect.googleapis.com") return json(oauthProfile);
      if (url.origin !== "https://www.googleapis.com") return realFetch(resource, options);
      const owner = options.headers.Authorization.slice("Bearer access:".length);
      const id = url.pathname.split("/events/")[1];
      if (options.method === "GET" && !id) {
        const filter = url.searchParams.get("privateExtendedProperty");
        return json({ items: [...events.values()].filter(event => event.owner === owner && event.id !== hideNewEventFromList &&
          (!filter || filter === "ie104Key=" + event.extendedProperties.private.ie104Key)) });
      }
      if (options.method === "GET") {
        if (id === goneId) return json({}, 410);
        return events.get(id)?.owner === owner ? json(events.get(id)) : json({}, 404);
      }
      const body = JSON.parse(options.body);
      if (options.method === "POST") {
        if (events.has(body.id)) return json({}, 409);
        insertions++;
        events.set(body.id, { ...body, owner, etag: "new", status: "confirmed" });
        if (loseNextInsertResponse) {
          loseNextInsertResponse = false;
          hideNewEventFromList = body.id;
          return json({}, 503);
        }
        return json(body);
      }
      if (options.method === "PATCH") {
        if (failPatch) return json({}, 503);
        assert.equal(options.headers["If-Match"], events.get(id).etag);
        events.set(id, { ...events.get(id), ...body, etag: randomUUID() });
        return json(events.get(id));
      }
      throw new Error("Unexpected Google request");
    };

    const app = express();
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const callback = origin + "/api/calendar/oauth/callback";
    database.searchParams.set("options", `-c search_path=${schema}`);
    Object.assign(process.env, {
      DATABASE_URL: database.href, APP_ORIGIN: origin, IE104_DEMO_MODE: "0",
      GOOGLE_CALENDAR_CLIENT_ID: "calendar-id", GOOGLE_CALENDAR_CLIENT_SECRET: "calendar-secret",
      GOOGLE_CALENDAR_REDIRECT_URI: callback, CALENDAR_TOKEN_KEY: randomBytes(32).toString("hex"),
    });
    ({ pool } = await import("../src/db.js"));
    const { calendarRouter, syncCalendar } = await import("../src/calendar-routes.js");
    app.use("/api/calendar", calendarRouter);
    app.use((error, _request, response, _next) => response.status(error.status ?? 500).json({ error: error.message }));
    const headers = { Origin: origin, "Content-Type": "application/json", Cookie: "ie104_session=" + studentToken };
    const post = (route, body = {}, overrides = {}) => fetch(origin + "/api/calendar/" + route, {
      method: "POST", headers: { ...headers, ...overrides }, body: JSON.stringify(body),
    });
    const authorize = async (overrides = {}) => {
      const response = await post("connect", {}, overrides);
      assert.equal(response.status, 200);
      const url = new URL((await response.json()).url);
      assert.equal(url.searchParams.get("redirect_uri"), callback);
      assert.equal(url.searchParams.get("access_type"), "offline");
      return callback + "?code=test&state=" + url.searchParams.get("state");
    };
    const finish = async (url, cookie = headers.Cookie) => {
      const response = await fetch(url, { headers: { Cookie: cookie }, redirect: "manual" });
      assert.equal(response.status, 303);
      return response.headers.get("location");
    };

    assert.equal((await post("events", {}, { Cookie: "" })).status, 401);
    assert.equal((await post("connect", {}, { Origin: "https://other.example.test" })).status, 403);
    assert.equal((await post("connect", {}, { Cookie: "ie104_session=" + lecturerToken })).status, 403);
    assert.equal((await post("add", { ids: [`requirement:${deniedRequirement}`] })).status, 403);
    assert.equal((await post("add", { ids: [`requirement:${newRequirement}`] })).status, 409);

    oauthProfile = { ...oauthProfile, sub: "different-google-id" };
    assert.match(await finish(await authorize()), /calendar=account-mismatch$/);
    oauthProfile = { ...oauthProfile, sub: googleId };
    const authorization = await authorize();
    assert.match(await finish(authorization), /calendar=connected$/);
    assert.match(await finish(authorization), /calendar=expired$/);
    await syncCalendar();
    assert.equal(events.get(oldEventId).extendedProperties.private.ie104Key, `requirement:${oldRequirement}`);
    const add = async id => (await (await post("add", { ids: [`requirement:${id}`] })).json()).results[0].status;
    assert.equal(await add(oldRequirement), "existing");
    assert.deepEqual((await Promise.all([add(newRequirement), add(newRequirement)])).sort(), ["added", "existing"]);
    assert.equal(insertions, 1);
    assert.ok(events.has(newEventId));

    const updatedDue = "2027-01-03T20:45:00+07:00";
    await setup.query("UPDATE project_submission_requirements SET deadline = $1 WHERE id = $2", [updatedDue, oldRequirement]);
    failPatch = true;
    await syncCalendar();
    const { rows: [deferred] } = await setup.query("SELECT * FROM calendar_event_links WHERE google_event_id = $1", [oldEventId]);
    assert.equal(deferred.attempts, 1);
    assert.equal(deferred.synced_revision, 1);
    failPatch = false;
    await setup.query("UPDATE calendar_event_links SET retry_at = now() WHERE google_event_id = $1", [oldEventId]);
    await syncCalendar();
    assert.equal(events.get(oldEventId).start.dateTime, new Date(updatedDue).toISOString());
    assert.equal(events.get(oldEventId).extendedProperties.private.ie104ExpressRevision, "2");
    assert.equal(events.size, 2);

    const requirementKey = `requirement:${newRequirement}`;
    const activeFor = key => [...events.values()].filter(event => event.status !== "cancelled" &&
      event.extendedProperties.private.ie104Key === key);
    events.get(newEventId).status = "cancelled";
    assert.deepEqual((await Promise.all([add(newRequirement), add(newRequirement)])).sort(), ["added", "existing"]);
    const [replacement] = activeFor(requirementKey);
    assert.ok(replacement);
    assert.notEqual(replacement.id, newEventId);
    assert.equal(activeFor(requirementKey).length, 1);
    const { rows: [relinked] } = await setup.query(
      "SELECT google_event_id FROM calendar_event_links WHERE account_id = $1 AND item_id = $2",
      [studentId, requirementKey]);
    assert.equal(relinked.google_event_id, replacement.id);
    await setup.query("UPDATE project_submission_requirements SET deadline = $1 WHERE id = $2", [updatedDue, newRequirement]);
    await syncCalendar();
    assert.equal(events.get(replacement.id).start.dateTime, new Date(updatedDue).toISOString());
    assert.equal(events.get(newEventId).status, "cancelled");

    // A live copy found by its IE104 key takes precedence over a stale database link.
    events.get(replacement.id).status = "cancelled";
    const recoveredId = hash("existing-replacement");
    events.set(recoveredId, { ...events.get(replacement.id), id: recoveredId, status: "confirmed" });
    const beforeRecovery = insertions;
    assert.equal(await add(newRequirement), "existing");
    assert.equal(insertions, beforeRecovery);
    assert.equal(activeFor(requirementKey)[0].id, recoveredId);

    const personalId = "personal-demo";
    const personalKey = "personal:" + hash(personalId);
    const personalEvents = [{ id: personalId, name: "Thiết kế sơ đồ dữ liệu", project: "Website quản lý thư viện",
      due: "2026-11-12T23:59+07:00", kind: "submission" }];
    const addPersonal = async () => (await (await post("add", { personalEvents })).json()).results[0];
    assert.deepEqual(await addPersonal(), { id: personalId, status: "added" });
    const [originalPersonal] = activeFor(personalKey);
    originalPersonal.status = "cancelled";
    goneId = originalPersonal.id;
    loseNextInsertResponse = true;
    assert.deepEqual(await addPersonal(), { id: personalId, status: "failed" });
    assert.deepEqual(await addPersonal(), { id: personalId, status: "existing" });
    assert.equal(activeFor(personalKey).length, 1);

    // A lecturer has a separate OAuth connection and can export only supervised records.
    const lecturerEmail = "lecturer@example.test";
    const lecturerGoogle = "google-lecturer";
    const lecturerHeaders = { Cookie: "ie104_session=" + lecturerToken, "X-IE104-Role": "lecturer" };
    const postLecturer = (route, body = {}) => post(route, body, lecturerHeaders);
    await setup.query("UPDATE accounts SET email = $2 WHERE id = $1", [lecturerId, lecturerEmail]);
    await setup.query("INSERT INTO google_identities VALUES ($1,$2,$3)", [lecturerId, lecturerGoogle, lecturerEmail]);
    const lecturerCatalog = await (await postLecturer("events")).json();
    assert.equal(lecturerCatalog.canExport, true);
    assert.deepEqual(lecturerCatalog.events.map(item => item.id).sort(), [`requirement:${oldRequirement}`, `requirement:${newRequirement}`].sort());
    assert.ok(lecturerCatalog.events.every(item => item.path.startsWith("pages/giang-vien/")));
    assert.equal(lecturerCatalog.personalEvents.length, 2);
    assert.equal((await postLecturer("add", { ids: [`requirement:${deniedRequirement}`] })).status, 403);
    assert.equal((await post("connect", {}, { ...lecturerHeaders, "X-IE104-Account": studentId })).status, 409);

    oauthProfile = { email: lecturerEmail, email_verified: true, sub: lecturerGoogle };
    const lecturerAuthorization = await authorize(lecturerHeaders);
    assert.match(await finish(lecturerAuthorization), /giang-vien\/lich-han-nop.html\?calendar=expired$/);
    assert.match(await finish(lecturerAuthorization, lecturerHeaders.Cookie), /giang-vien\/lich-han-nop.html\?calendar=connected$/);
    const addLecturer = async () => (await (await postLecturer("add", { ids: [`requirement:${oldRequirement}`] })).json()).results[0];
    assert.equal((await addLecturer()).status, "added");
    assert.equal((await addLecturer()).status, "existing");
    const lecturerEventId = hash(`ie104:${lecturerGoogle}:requirement:${oldRequirement}`);
    assert.match(events.get(lecturerEventId).source.url, /\/pages\/giang-vien\/.*#bai-nop$/);
    const newLecturerDue = "2027-02-12T09:00:00+07:00";
    await setup.query("UPDATE project_submission_requirements SET deadline = $1 WHERE id = $2", [newLecturerDue, oldRequirement]);
    await syncCalendar();
    assert.equal(events.get(lecturerEventId).start.dateTime, new Date(newLecturerDue).toISOString());
    assert.match(events.get(lecturerEventId).source.url, /\/pages\/giang-vien\//);

    // The server supplies report titles and dates, ignoring tampered browser values.
    const report = lecturerCatalog.personalEvents.find(item => item.selectionId.endsWith("--deadline"));
    const reportInput = { id: report.selectionId, name: "Giả mạo", project: "Sai đề tài", kind: "topic", due: "2099-01-01" };
    const reportBody = { personalEvents: [reportInput] };
    const reportResult = await (await postLecturer("add", reportBody)).json();
    assert.deepEqual(reportResult.results, [{ id: report.selectionId, status: "added" }]);
    assert.equal((await (await postLecturer("add", reportBody)).json()).results[0].status, "existing");
    const [reportEvent] = activeFor(report.id);
    assert.equal(reportEvent.start.date, "2027-02-10");
    assert.ok(!reportEvent.summary.includes("Giả mạo"));
    assert.match(reportEvent.source.url, /\/pages\/giang-vien\/.*#tong-quan$/);
    assert.equal((await postLecturer("add", { personalEvents: [{ ...reportInput, id: `DT-DX-${outsiderProject}--deadline` }] })).status, 403);
    assert.equal((await postLecturer("add", { personalEvents: [{ ...reportInput, id: "unrelated-event" }] })).status, 403);

    // Co-supervision follows accepted invitations and immediately loses access on revocation.
    await setup.query("INSERT INTO supervision_invitations VALUES ($1,$2,'accepted')", [outsiderProject, lecturerId]);
    assert.ok((await (await postLecturer("events")).json()).events.some(item => item.id === `requirement:${deniedRequirement}`));
    await setup.query("DELETE FROM supervision_invitations WHERE project_id = $1", [outsiderProject]);
    assert.equal((await postLecturer("add", { ids: [`requirement:${deniedRequirement}`] })).status, 403);
    await setup.query("UPDATE accounts SET is_locked = true WHERE id = $1", [lecturerId]);
    assert.equal((await postLecturer("events")).status, 401);
    hideNewEventFromList = undefined;
    activeFor(personalKey)[0].status = "cancelled";
    assert.deepEqual(await addPersonal(), { id: personalId, status: "added" });
    assert.deepEqual(await addPersonal(), { id: personalId, status: "existing" });
    assert.equal(activeFor(personalKey).length, 1);
  } finally {
    globalThis.fetch = realFetch;
    if (server) await new Promise(resolve => server.close(resolve));
    await pool?.end();
    await setup.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await setup.end();
  }
});
