import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import test from "node:test";
import express from "express";
import { OAuth2Client } from "google-auth-library";
import pg from "pg";

const integration = process.env.IE104_TEST_GOOGLE_LOGIN_DB === "1";

test("Google sign-in creates accounts or joins verified Gmail to the correct existing account", { skip: !integration }, async (t) => {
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
    app.use((error, _request, response, _next) => response.status(error.status ?? 500).json({ error: error.message, code: error.code }));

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
      return (route = "google", fields = {}, sessionCookie) =>
        post(route, { credential, ...body, ...fields }, [
          "ie104_google_nonce=" + nonce, sessionCookie,
        ].filter(Boolean).join("; "));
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

    const password = "Test-existing-account-2026";
    const gmailRegistration = await post("register", {
      username: "gmail-lecturer", email: "Gmail-Lecturer@Gmail.com", password, role: "lecturer",
    });
    assert.equal(gmailRegistration.status, 201);
    const gmailAccount = (await gmailRegistration.json()).account;
    const gmail = { sub: "gmail-lecturer-sub", email: "gmail-lecturer@gmail.com" };
    const unverifiedExisting = await prepare({ ...gmail, email_verified: false });
    assert.equal((await unverifiedExisting()).status, 401);
    const accidentalSignup = await prepare(gmail, { role: "student" });
    assert.equal((await accidentalSignup()).status, 409);
    assert.equal((await setup.query("SELECT 1 FROM google_identities WHERE account_id = $1", [gmailAccount.id])).rowCount, 0);

    const firstGmail = await prepare(gmail);
    const simultaneousGmail = await prepare(gmail);
    const gmailResponses = await Promise.all([firstGmail(), simultaneousGmail()]);
    for (const response of gmailResponses) {
      assert.equal(response.status, 200);
      const { account: signedIn } = await response.json();
      assert.equal(signedIn.id, gmailAccount.id);
      assert.equal(signedIn.role, "lecturer");
      assert.equal(signedIn.username, "gmail-lecturer");
    }
    const gmailCookie = gmailResponses[0].headers.getSetCookie().find(header => header.startsWith("ie104_session=")).split(";")[0];
    const gmailSession = await fetch(endpoint + "session", { headers: { Cookie: gmailCookie } });
    assert.equal((await gmailSession.json()).account.googleLinked, true);
    assert.equal((await post("logout", {}, gmailCookie)).status, 204);
    const repeatGmail = await (await prepare(gmail))();
    assert.equal(repeatGmail.status, 200);
    assert.equal((await repeatGmail.json()).account.id, gmailAccount.id);
    const occupiedEmail = await prepare({ ...gmail, sub: "different-subject" });
    assert.equal((await occupiedEmail()).status, 409);
    assert.equal((await setup.query("SELECT 1 FROM accounts WHERE lower(email) = $1", [gmail.email])).rowCount, 1);

    const restrictedRegistration = await post("register", {
      username: "restricted-login", email: "restricted@gmail.com", password, role: "student",
    });
    assert.equal(restrictedRegistration.status, 201);
    const restrictedAccount = (await restrictedRegistration.json()).account;
    const restrictedGoogle = { sub: "restricted-sub", email: "restricted@gmail.com" };
    await setup.query("UPDATE accounts SET is_locked = true WHERE id = $1", [restrictedAccount.id]);
    assert.equal((await (await prepare(restrictedGoogle))()).status, 403);
    await setup.query("UPDATE accounts SET is_locked = false, role = 'admin' WHERE id = $1", [restrictedAccount.id]);
    assert.equal((await (await prepare(restrictedGoogle))()).status, 409);
    assert.equal((await setup.query("SELECT 1 FROM google_identities WHERE account_id = $1", [restrictedAccount.id])).rowCount, 0);

    const registered = await post("register", {
      username: "existing", email: "Existing@example.com", password, role: "lecturer",
    });
    assert.equal(registered.status, 201);
    const manual = (await registered.json()).account;
    const matchingGoogle = { sub: "existing-lecturer", email: "existing@example.com" };
    const collision = await prepare(matchingGoogle);
    const interrupted = await collision();
    assert.equal(interrupted.status, 409);
    assert.equal((await interrupted.json()).code, "google-link-required");
    assert.equal((await (await prepare(matchingGoogle, { role: "student" }))()).status, 409);
    assert.equal((await collision("google/link-password", { username: "existing", password: "wrong" })).status, 401);
    const mismatched = await prepare({ sub: "different-google", email: "different@gmail.com" });
    assert.equal((await mismatched("google/link-password", { username: "existing", password })).status, 401);
    assert.equal((await setup.query("SELECT 1 FROM google_identities WHERE account_id = $1", [manual.id])).rowCount, 0);

    const link = () => collision("google/link-password", { username: "existing", password });
    const linkResponses = await Promise.all([link(), link()]);
    assert.deepEqual(linkResponses.map(response => response.status).sort(), [200, 401]);
    const linked = linkResponses.find(response => response.status === 200);
    const linkedAccount = (await linked.json()).account;
    assert.equal(linkedAccount.id, manual.id);
    assert.equal(linkedAccount.role, "lecturer");
    const linkedCookie = linked.headers.getSetCookie().find(header => header.startsWith("ie104_session=")).split(";")[0];
    const linkedSession = await fetch(endpoint + "session", { headers: { Cookie: linkedCookie } });
    assert.equal((await linkedSession.json()).account.googleLinked, true);
    const linkedLogin = await (await prepare(matchingGoogle))();
    assert.equal(linkedLogin.status, 200);
    assert.equal((await linkedLogin.json()).account.id, manual.id);
    const passwordLogin = await post("login", { username: "existing", password });
    assert.equal(passwordLogin.status, 200);
    assert.equal((await passwordLogin.json()).account.id, manual.id);
    const duplicates = await setup.query("SELECT 1 FROM accounts WHERE lower(email) = $1", [matchingGoogle.email]);
    assert.equal(duplicates.rowCount, 1);

    const sessionOwner = await post("register", {
      username: "session-owner", email: "Session@Gmail.com", password, role: "lecturer",
    });
    assert.equal(sessionOwner.status, 201);
    const { account: sessionAccount } = await sessionOwner.json();
    const otherOwner = await post("register", {
      username: "other-session", email: "session@gmail.com", password, role: "student",
    });
    assert.equal(otherOwner.status, 201);
    const { account: otherAccount } = await otherOwner.json();
    const sessionLogin = await post("login", { username: sessionAccount.username, password });
    assert.equal(sessionLogin.status, 200);
    const currentCookie = sessionLogin.headers.getSetCookie().find(header => header.startsWith("ie104_session=")).split(";")[0];
    const sessionGoogle = { sub: "session-owner-google", email: "session@gmail.com" };
    const getGoogleOwner = () => setup.query("SELECT account_id FROM google_identities WHERE google_sub = $1", [sessionGoogle.sub]);

    const matchingSession = await prepare(sessionGoogle);
    const unrelatedSession = await matchingSession("google", {}, linkedCookie);
    assert.equal(unrelatedSession.status, 409);
    assert.equal((await getGoogleOwner()).rowCount, 0);

    const withoutSession = await matchingSession();
    assert.equal(withoutSession.status, 409);
    assert.equal((await withoutSession.json()).code, "google-link-required");
    assert.equal((await getGoogleOwner()).rowCount, 0);

    const linkedFromSession = await matchingSession("google", {}, currentCookie);
    assert.equal(linkedFromSession.status, 200);
    const directAccount = (await linkedFromSession.json()).account;
    assert.equal(directAccount.id, sessionAccount.id);
    assert.equal(directAccount.role, "lecturer");
    assert.notEqual(directAccount.id, otherAccount.id);
    assert.deepEqual((await getGoogleOwner()).rows, [{ account_id: sessionAccount.id }]);
    assert.equal((await matchingSession("google", {}, currentCookie)).status, 401);
    const nextGoogleLogin = await (await prepare(sessionGoogle))();
    assert.equal(nextGoogleLogin.status, 200);
    assert.equal((await nextGoogleLogin.json()).account.id, sessionAccount.id);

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
