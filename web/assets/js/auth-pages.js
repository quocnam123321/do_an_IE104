import { authConfig, authRequest, databaseAccount, notifyAccountChange, rememberDatabaseRole } from "./auth-api.js";

const destinations = {
  student: "../sinh-vien/tong-quan-sinh-vien.html",
  lecturer: "../giang-vien/tong-quan-giang-vien.html",
  admin: "../quan-tri/tong-quan-quan-tri.html",
};
const type = document.querySelector("[data-auth-page]")?.dataset.authPage;
const byId = (id) => document.getElementById(id);
let googleScript;

function loadScript(source) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = source;
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(new Error("Không tải được thành phần đăng nhập. Vui lòng tải lại trang."));
    };
    document.head.append(script);
  });
}

function parentPage(account) {
  return destinations[account.role];
}

function openAccount(account) {
  rememberDatabaseRole(account.role);
  notifyAccountChange();
  const invitation = window.IE104SupervisionLogin?.destinationFor(account.role);
  location.assign(invitation || parentPage(account));
}

function bindForm(form, error, submitForm) {
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = false;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    error.textContent = "";
    submit.disabled = true;
    form.setAttribute("aria-busy", "true");
    try {
      await submitForm(Object.fromEntries(new FormData(form)));
    } catch (failure) {
      error.textContent = failure.message;
    } finally {
      submit.disabled = false;
      form.removeAttribute("aria-busy");
    }
  });
}

function preserveInvitation(link) {
  const id = new URLSearchParams(location.search).get("loi-moi");
  if (id !== null) {
    const target = new URL(link.href);
    target.searchParams.set("loi-moi", id);
    link.href = target;
  }
}

async function showGoogle(config, onCredential, text = "continue_with") {
  const container = byId("database-google");
  const host = byId("database-google-button");
  const error = byId("database-google-error");
  const retry = byId("database-google-retry");
  const formButton = container.classList.contains("database-google--form");
  let buttonObserver;
  container.hidden = false;
  if (!config.googleClientId) {
    byId("database-google-hint").textContent = "Đăng nhập Google chưa được cấu hình trên máy chủ này.";
    return;
  }

  async function prepare() {
    buttonObserver?.disconnect();
    host.replaceChildren();
    host.setAttribute("aria-busy", "true");
    retry.hidden = true;
    googleScript ??= loadScript("https://accounts.google.com/gsi/client").catch((failure) => {
      googleScript = undefined;
      throw failure;
    });
    try {
      const [{ nonce }] = await Promise.all([
        authRequest("google/challenge", { method: "POST" }),
        googleScript,
      ]);
      google.accounts.id.initialize({
        client_id: config.googleClientId,
        nonce,
        callback: async ({ credential }) => {
          buttonObserver?.disconnect();
          error.textContent = "";
          host.replaceChildren();
          try {
            await onCredential(credential);
          } catch (failure) {
            error.textContent = failure.message;
            retry.hidden = false;
          }
        },
      });
      let lastWidth;
      function renderButton() {
        const available = host.clientWidth || 240;
        // Google limits the rendered width to 400px. Scale the control uniformly for the form.
        const width = formButton ? Math.min(Math.floor(available / 1.1), 400) : Math.min(available, 320);
        if (formButton) host.style.setProperty("--google-button-scale", available / width);
        if (width === lastWidth) return;
        lastWidth = width;
        host.replaceChildren();
        google.accounts.id.renderButton(host, {
          type: "standard", theme: "outline", shape: "rectangular", size: "large", text,
          logo_alignment: formButton ? "center" : "left", width: String(width),
          locale: document.documentElement.lang || "vi",
        });
      }
      renderButton();
      if (formButton) {
        buttonObserver = new ResizeObserver(renderButton);
        buttonObserver.observe(host);
      }
    } catch (failure) {
      error.textContent = failure.message;
      retry.hidden = false;
    } finally {
      host.removeAttribute("aria-busy");
    }
  }

  retry.addEventListener("click", () => {
    error.textContent = "";
    void prepare();
  });
  await prepare();
}

function bindDemoLogin(config) {
  if (!config.systemDemo) return;
  const demo = byId("database-demo-login");
  demo.querySelector('[data-demo-role="admin"]').hidden = !config.adminDemo;
  const controls = [...demo.querySelectorAll("[data-demo-role]:not([hidden])")];
  const error = byId("database-demo-error");
  demo.hidden = false;

  for (const button of controls) {
    button.addEventListener("click", async () => {
      if (button.disabled) return;
      error.textContent = "";
      demo.setAttribute("aria-busy", "true");
      controls.forEach(control => { control.disabled = true; });
      try {
        const result = await authRequest("demo/login", { method: "POST", body: { role: button.dataset.demoRole } });
        openAccount(result.account);
      } catch (failure) {
        error.textContent = failure.message;
      } finally {
        controls.forEach(control => { control.disabled = false; });
        demo.removeAttribute("aria-busy");
        if (error.textContent) button.focus();
      }
    });
  }
}

function login(config) {
  const form = byId("demo-login-form");
  byId("login-demo").hidden = true;
  bindDemoLogin(config);
  byId("login-google").closest(".login-alternative").hidden = true;
  byId("database-login-links").hidden = false;
  preserveInvitation(byId("database-signup-link"));
  const username = byId("username");
  username.labels[0].textContent = config.systemDemo ? "Tên đăng nhập hoặc email demo" : "Tên đăng nhập";
  username.placeholder = config.systemDemo ? "Nhập tên đăng nhập hoặc email demo" : "Nhập tên đăng nhập";
  const error = byId("login-error");
  const linkHint = byId("login-google-link-hint");
  const cancel = byId("database-google-link-cancel");
  const retry = byId("database-google-retry");
  const submit = form.querySelector('button[type="submit"]');
  let credentialToLink;
  const description = "invitation-login-context login-error";
  form.setAttribute("aria-describedby", description);

  function setLinking(credential) {
    credentialToLink = credential;
    linkHint.hidden = cancel.hidden = !credential;
    form.setAttribute("aria-describedby", credential ? description + " login-google-link-hint" : description);
    submit.textContent = credential ? "Đăng nhập và liên kết Google" : "Đăng nhập";
    error.textContent = "";
  }

  if (config.systemDemo && config.adminDemoUsername) {
    const adminShortcut = byId("admin-demo-login");
    const password = byId("password");
    byId("admin-demo-username").textContent = config.adminDemoUsername;
    byId("admin-demo-login-hint").hidden = false;
    adminShortcut.hidden = false;
    adminShortcut.addEventListener("click", () => {
      if (submit.disabled) return;
      setLinking(undefined);
      if (username.value !== config.adminDemoUsername) password.value = "";
      username.value = config.adminDemoUsername;
      password.focus();
    });
  }

  retry.addEventListener("click", () => {
    if (credentialToLink) setLinking(undefined);
  });
  cancel.addEventListener("click", () => {
    retry.click();
    username.focus();
  });
  bindForm(form, error, async (fields) => {
    const credential = credentialToLink;
    const body = { username: fields["tai-khoan"], password: fields["mat-khau"] };
    retry.disabled = cancel.disabled = true;
    try {
      const result = await authRequest(credential ? "google/link-password" : "login", {
        method: "POST",
        body: credential ? { ...body, credential } : body,
      });
      openAccount(result.account);
    } finally {
      retry.disabled = cancel.disabled = false;
    }
  });
  void showGoogle(config, async (credential) => {
    try {
      const result = await authRequest("google", { method: "POST", body: { credential } });
      openAccount(result.account);
    } catch (failure) {
      if (failure.code !== "google-link-required") throw failure;
      setLinking(credential);
      retry.hidden = false;
      username.focus();
    }
  }, "signin_with");
}

function signup(config) {
  const form = byId("database-register-form");
  const feedback = byId("database-register-status");
  const links = byId("database-signin-link");
  preserveInvitation(links);
  function showCreated(account) {
    if (!account.username) return openAccount(account);
    form.hidden = true;
    byId("database-google").hidden = true;
    feedback.hidden = false;
    feedback.textContent = "Đã tạo tài khoản. Bạn có thể đăng nhập bằng tên và mật khẩu vừa đặt.";
    links.focus();
  }

  bindForm(form, byId("database-form-error"), async ({ confirmPassword, ...fields }) => {
    if (confirmPassword !== fields.password) {
      form.elements.confirmPassword.focus();
      throw new Error("Mật khẩu xác nhận chưa khớp.");
    }
    const result = await authRequest("register", { method: "POST", body: fields });
    showCreated(result.account);
  });
  void showGoogle(config, async (credential) => {
    const role = form.elements.role;
    if (!role.value) {
      role.focus();
      throw new Error("Hãy chọn vai trò trước khi đăng ký bằng Google.");
    }
    const result = await authRequest("google", { method: "POST", body: { credential, role: role.value } });
    showCreated(result.account);
  }, "signup_with");
}

async function reset() {
  const useAccountCode = new URLSearchParams(location.search).get("mode") === "account";
  const config = await authConfig().catch((failure) => {
    if (useAccountCode) throw failure;
    return null;
  });
  if (!config || config.systemDemo) {
    if (useAccountCode) byId("database-page-error").textContent = "Đặt lại mật khẩu bằng mã quản trị hiện không khả dụng.";
    return;
  }
  if (!useAccountCode) {
    byId("database-reset-link").hidden = false;
    return;
  }

  byId("demo-recovery").hidden = true;
  byId("database-recovery").hidden = false;
  const form = byId("database-reset-form");
  const confirmation = form.elements.confirmPassword;
  const formError = byId("database-form-error");
  for (const field of [form.elements.password, confirmation]) {
    field.addEventListener("input", () => {
      if (confirmation.getAttribute("aria-invalid") !== "true") return;
      confirmation.removeAttribute("aria-invalid");
      formError.textContent = "";
    });
  }
  bindForm(form, formError, async ({ confirmPassword, ...fields }) => {
    if (confirmPassword !== fields.password) {
      confirmation.setAttribute("aria-invalid", "true");
      confirmation.focus();
      throw new Error("Mật khẩu xác nhận chưa khớp.");
    }
    await authRequest("password/reset", { method: "POST", body: fields });
    notifyAccountChange();
    form.reset();
    form.hidden = true;
    byId("database-reset-status").hidden = false;
    byId("database-reset-back").focus();
  });
}

async function settings(config) {
  const account = await databaseAccount();
  if (!account) {
    location.replace("dang-nhap.html");
    return;
  }
  byId("database-settings-back").href = parentPage(account);
  const status = byId("database-link-status");
  if (account.isDemo) {
    status.textContent = "Tài khoản minh họa được mở từ trang đăng nhập.";
    return;
  }
  if (account.googleLinked || account.role === "admin") {
    status.textContent = account.googleLinked
      ? "Tài khoản này đã liên kết với Google."
      : "Bạn đang đăng nhập bằng tài khoản quản trị viên.";
    return;
  }

  status.textContent = "Liên kết Google để lần sau có thể đăng nhập bằng Google vào cùng tài khoản.";
  await showGoogle(config, async (credential) => {
    await authRequest("google/link", { method: "POST", body: { credential } });
    status.textContent = "Đã liên kết Google với tài khoản hiện tại.";
    byId("database-google").hidden = true;
    byId("database-settings-back").focus();
  });
}

async function init() {
  if (location.protocol === "file:") return;
  if (type === "reset") return reset();
  const config = await authConfig();
  if (type === "profile") {
    if (config && !(await databaseAccount())?.isDemo) byId("database-profile-link").hidden = false;
    return;
  }
  if (!config) {
    if (type === "login") {
      await loadScript(new URL("./demo-login.js?v=20261128-express", import.meta.url));
    } else {
      byId("database-form-error").textContent = "Mở trang này từ địa chỉ website chạy bằng Express.";
    }
    return;
  }

  if (type === "login") login(config);
  if (type === "signup") signup(config);
  if (type === "settings") await settings(config);
}

if (type) init().catch((failure) => {
  const error = byId("database-page-error") ?? byId("database-form-error") ?? byId("login-error");
  if (error) error.textContent = failure.message;
});
