import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import test from "node:test";
import express from "express";
import pg from "pg";

const integration = process.env.IE104_TEST_ADMIN_ACCOUNTS_DB === "1";

test("admin accounts show saved signup codes and support an optional admin override", { skip: !integration }, async () => {
  const database = new URL(process.env.DATABASE_URL);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(database.hostname), "Use a local test database");
  const schema = "ie104_admin_codes_" + randomBytes(8).toString("hex");
  const setup = new pg.Client({ connectionString: database.href });
  await setup.connect();
  let server;
  let pool;
  try {
    await setup.query(`CREATE SCHEMA ${schema}`);
    await setup.query(`SET search_path TO ${schema}`);
    const migrations = [
      "001-accounts.sql", "002-authentication.sql", "005-google-authoritative-email.sql",
      "007-system-demo-accounts.sql", "023-account-profiles.sql",
      "026-admin-account-management.sql", "043-account-institution-code.sql",
    ];
    for (const file of migrations) {
      await setup.query(await readFile(new URL("../migrations/" + file, import.meta.url), "utf8"));
    }
    const { rows: [admin] } = await setup.query(`
      INSERT INTO accounts (role, status, username) VALUES ('admin', 'active', 'admin-fixture') RETURNING id
    `);
    await setup.query(`
      INSERT INTO accounts (role, status, username, account_code) VALUES
        ('student', 'active', 'account-without-code', NULL), ('lecturer', 'active', 'account-with-legacy-code', 'GV-OLD')
    `);
    const token = randomBytes(32).toString("base64url");
    await setup.query("INSERT INTO sessions (token_hash, account_id, expires_at) VALUES ($1, $2, now() + interval '1 hour')",
      [createHash("sha256").update(token).digest("hex"), admin.id]);

    const app = express();
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    database.searchParams.set("options", `-c search_path=${schema}`);
    Object.assign(process.env, { DATABASE_URL: database.href, APP_ORIGIN: origin, IE104_DEMO_MODE: "0" });
    ({ pool } = await import("../src/db.js"));
    const { authRouter } = await import("../src/auth-routes.js");
    const { adminRouter } = await import("../src/admin-routes.js");
    authRouter.use("/admin", adminRouter);
    app.use("/api/auth", authRouter);
    app.use((error, _request, response, _next) => response.status(error.status ?? 500).json({ error: error.message }));

    const endpoint = origin + "/api/auth/";
    const headers = { Origin: origin, "Content-Type": "application/json" };
    const adminHeaders = { ...headers, Cookie: "ie104_session=" + token };
    const code = "01234567";
    const username = "student-fixture";
    const signup = await fetch(endpoint + "register", {
      method: "POST", headers, body: JSON.stringify({ role: "student", fullName: "Student Fixture",
        institutionCode: code, username, password: "test-password" }),
    });
    assert.equal(signup.status, 201);
    const { account: registered } = await signup.json();
    assert.equal(registered.code, code);
    assert.equal((await fetch(endpoint + "admin/accounts")).status, 401);
    async function listAccounts() {
      const response = await fetch(endpoint + "admin/accounts", { headers: adminHeaders });
      assert.equal(response.status, 200);
      return (await response.json()).accounts;
    }
    const accounts = await listAccounts();
    const listed = accounts.find(account => account.id === registered.id);
    assert.equal(listed.account_code, code);
    assert.equal(accounts.find(account => account.username === "account-with-legacy-code").account_code, "GV-OLD");
    assert.equal(accounts.find(account => account.username === "account-without-code").account_code, null);

    async function save(account, accountCode) {
      const response = await fetch(endpoint + "admin/accounts/" + account.id, {
        method: "PATCH", headers: adminHeaders, body: JSON.stringify({
          username, role: "student", fullName: "Updated Student Fixture", code: accountCode,
          revision: account.admin_revision, profileRevision: account.profile_revision,
        }),
      });
      assert.equal(response.status, 200);
      return (await response.json()).account;
    }
    const edited = await save(listed, code);
    const { rows: [stored] } = await setup.query("SELECT account_code, institution_code FROM accounts WHERE id = $1",
      [registered.id]);
    assert.deepEqual(stored, { account_code: null, institution_code: code });
    const overridden = await save(edited, "87654321");
    assert.equal(overridden.account_code, "87654321");
    const restored = await save(overridden, "");
    assert.equal(restored.account_code, code);

    const lock = await fetch(endpoint + "admin/accounts/" + registered.id + "/lock", {
      method: "PATCH", headers: adminHeaders,
      body: JSON.stringify({ locked: true, revision: restored.admin_revision }),
    });
    assert.equal(lock.status, 200);
    const afterLock = (await listAccounts()).find(account => account.id === registered.id);
    assert.equal(afterLock.is_locked, true);
    assert.equal(afterLock.account_code, code);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await pool?.end();
    await setup.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await setup.end();
  }
});
