import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import test from "node:test";
import express from "express";
import { OAuth2Client } from "google-auth-library";
import pg from "pg";

const integration = process.env.IE104_TEST_GOOGLE_LOGIN_DB === "1";

test("Google sign-in creates one student account and keeps existing permissions", { skip: !integration }, async (t) => {
  const database = new URL(process.env.DATABASE_URL);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(database.hostname), "Use a local test database");
  const setup = new pg.Client({ connectionString: database.href });
  const schema = "ie104_google_login_test_" + randomBytes(8).toString("hex");
  await setup.connect();
  let server;
  let pool;
  try {
    await setup.query(`CREATE SCHEMA ${schema}`);
    await setup.query(`SET search_path TO ${schema}`);
    for (const file of ["001-accounts.sql", "002-authentication.sql", "005-google-authoritative-email.sql"]) {
      await setup.query(await readFile(new URL("../migrations/" + file, import.meta.url), "utf8"));
    }
    await setup.query(`
      ALTER TABLE accounts ADD COLUMN is_demo boolean NOT NULL DEFAULT false,
        ADD COLUMN is_locked boolean NOT NULL DEFAULT false
    `);

    const clientId = "123-test.apps.googleusercontent.com";
    const tokens = new Map();
    t.mock.method(OAuth2Client.prototype, "verifyIdToken", async ({ idToken, audience }) => {
      assert.equal(audience, clientId);
      const profile = tokens.get(idToken);
      if (!profile) throw new Error("Unknown test credential");
      return { getPayload: () => profile };
    });

    const app = express();
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    database.searchParams.set("options", `-c search_path=${schema}`);
    Object.assign(process.env, {
      DATABASE_URL: database.href, APP_ORIGIN: origin, GOOGLE_CLIENT_ID: clientId, IE104_DEMO_MODE: "0",
    });
    ({ pool } = await import("../src/db.js"));
    const { authRouter } = await import("../src/auth-routes.js");
    app.use("/api/auth", authRouter);
    app.use((error, _request, response, _next) => response.status(error.status ?? 500).json({ error: error.message }));

    const endpoint = origin + "/api/auth/";
    const headers = { Origin: origin, "Content-Type": "application/json" };
    const post = (route, body, cookie) => fetch(endpoint + route, {
      method: "POST", headers: { ...headers, ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body),
    });
    async function prepare(profile, body = {}) {
      const challenge = await post("google/challenge", {});
      assert.equal(challenge.status, 200);
      const { nonce } = await challenge.json();
      const credential = randomUUID();
      tokens.set(credential, { nonce, email_verified: true, ...profile });
      return () => post("google", { credential, ...body }, "ie104_google_nonce=" + nonce);
    }

    const student = { sub: "new-student", email: "student@gmail.com" };
    const first = await prepare(student);
    const concurrent = await prepare(student);
    const responses = await Promise.all([first(), concurrent()]);
    assert.deepEqual(responses.map(response => response.status).sort(), [200, 201]);
    const cookie = responses[0].headers.getSetCookie().find(header => header.startsWith("ie104_session=")).split(";")[0];
    const [one, two] = await Promise.all(responses.map(response => response.json()));
    assert.equal(one.account.role, "student");
    assert.equal(one.account.id, two.account.id);
    const session = await fetch(endpoint + "session", { headers: { Cookie: cookie } });
    assert.equal(session.status, 200);
    assert.equal((await session.json()).account.id, one.account.id);
    const persisted = await setup.query("SELECT email, role, password_hash FROM accounts WHERE email = $1", [student.email]);
    assert.deepEqual(persisted.rows, [{ email: student.email, role: "student", password_hash: null }]);
    assert.equal((await first()).status, 401);

    const unverified = await prepare({ sub: "unverified", email: "unverified@gmail.com", email_verified: false });
    assert.equal((await unverified()).status, 401);
    const missingEmailAccount = await setup.query("SELECT 1 FROM accounts WHERE email = $1", ["unverified@gmail.com"]);
    assert.equal(missingEmailAccount.rowCount, 0);

    await setup.query("INSERT INTO accounts (username, email, role, status) VALUES ('existing', $1, 'student', 'active')",
      ["Existing@Gmail.com"]);
    const collision = await prepare({ sub: "other-student", email: "existing@gmail.com" });
    assert.equal((await collision()).status, 409);
    const duplicates = await setup.query("SELECT 1 FROM accounts WHERE lower(email) = $1", ["existing@gmail.com"]);
    assert.equal(duplicates.rowCount, 1);

    const lecturer = { sub: "lecturer", email: "lecturer@gmail.com" };
    const signup = await prepare(lecturer, { role: "lecturer" });
    assert.equal((await signup()).status, 201);
    const login = await prepare(lecturer);
    const existing = await login();
    assert.equal(existing.status, 200);
    const account = (await existing.json()).account;
    assert.equal(account.role, "lecturer");
    const wrongRole = await prepare(lecturer, { role: "student" });
    assert.equal((await wrongRole()).status, 409);
    await setup.query("UPDATE accounts SET is_locked = true WHERE id = $1", [account.id]);
    const locked = await prepare(lecturer);
    assert.equal((await locked()).status, 403);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await pool?.end();
    await setup.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await setup.end();
  }
});
