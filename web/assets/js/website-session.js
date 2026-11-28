import { authConfig, authRequest, databaseAccount, notifyAccountChange, rememberDatabaseRole, websitePageRole } from "./auth-api.js";

export { websitePageRole };

const tabRoleKey = "ie104.website.role.v2";
export const roleSessionPrefix = "ie104.website.session.v2.";
const roles = ["student", "lecturer"];

function remember(role, mode) {
  localStorage.setItem(roleSessionPrefix + role, mode);
  sessionStorage.setItem(tabRoleKey, role);
}

export function setDemoRole(role) {
  if (roles.includes(role)) remember(role, "demo");
}

export function hasStoredWebsiteSession() {
  return roles.some(role => localStorage.getItem(roleSessionPrefix + role) === "demo");
}

function readRole(role) {
  return localStorage.getItem(roleSessionPrefix + role) === "demo" ? { role, user: null } : null;
}

export async function getWebsiteSession(role = websitePageRole()) {
  if (location.protocol === "file:") return null;
  if (await authConfig()) {
    const account = await databaseAccount(role);
    if (!account || (role && account.role !== role)) return null;
    rememberDatabaseRole(account.role);
    return { role: account.role, account, user: null, mode: "database" };
  }
  if (roles.includes(role)) {
    const session = readRole(role);
    if (session) sessionStorage.setItem(tabRoleKey, role);
    return session;
  }
  const preferred = sessionStorage.getItem(tabRoleKey);
  const ordered = roles.includes(preferred) ? [preferred, ...roles.filter(role => role !== preferred)] : roles;
  for (const candidate of ordered) {
    const session = readRole(candidate);
    if (session) return session;
  }
  return null;
}

export async function signOutWebsite() {
  if (await authConfig()) {
    await authRequest("logout", { method: "POST" });
    rememberDatabaseRole(null);
    notifyAccountChange();
    return;
  }
  const role = websitePageRole() ?? (await getWebsiteSession())?.role;
  if (role) localStorage.removeItem(roleSessionPrefix + role);
  sessionStorage.removeItem(tabRoleKey);
}
