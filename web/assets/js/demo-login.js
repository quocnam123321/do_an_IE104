(() => {
  const form = document.getElementById("demo-login-form");
  if (!form) return;

  const username = form.elements.namedItem("tai-khoan");
  const password = form.elements.namedItem("mat-khau");
  const submitButton = form.querySelector('button[type="submit"]');
  const error = document.getElementById("login-error");
  const demoNotice = document.getElementById("login-demo");
  const demoPassword = document.getElementById("demo-password").textContent.trim();
  const destinations = new Map(
    Array.from(demoNotice.querySelectorAll("[data-demo-destination]"), (account) => [
      account.textContent.trim(),
      { role: account.dataset.websiteRole, destination: account.dataset.demoDestination },
    ]),
  );

  function clearError() {
    error.textContent = "";
    username.removeAttribute("aria-invalid");
    password.removeAttribute("aria-invalid");
  }

  form.addEventListener("input", clearError);
  form.addEventListener("reset", clearError);
  function finishSignIn(role, defaultDestination) {
    const invitation = window.IE104SupervisionLogin;
    const destination = invitation ? invitation.destinationFor(role) : defaultDestination;
    form.reset();
    if (destination) window.location.assign(destination);
    else username.focus();
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitButton.disabled) return;
    clearError();

    const account = username.value.trim().toLowerCase();
    if (!account) {
      username.setAttribute("aria-invalid", "true");
      error.textContent = "Vui lòng nhập email hoặc tên tài khoản mẫu.";
      username.focus();
      return;
    }

    if (account.includes("@")) {
      error.textContent = "Mở trang qua máy chủ IE104 để đăng nhập bằng email.";
      return;
    }

    const demo = destinations.get(account);
    let passwordMatches = false;
    try { passwordMatches = Boolean(demo) && await globalThis.IE104.services.accountPassword.verifyDemo(demo.role, password.value, demoPassword); }
    catch (failure) { error.textContent = failure.message; return; }
    if (!demo || !passwordMatches) {
      username.setAttribute("aria-invalid", "true");
      password.setAttribute("aria-invalid", "true");
      error.textContent = "Tài khoản hoặc mật khẩu không đúng. Vui lòng kiểm tra thông tin mẫu.";
      (demo ? password : username).focus();
      return;
    }

    submitButton.disabled = true;
    form.setAttribute("aria-busy", "true");
    try {
      if (location.protocol !== "file:") {
        const { setDemoRole } = await import("./website-session.js");
        setDemoRole(demo.role);
      }
      finishSignIn(demo.role, demo.destination);
    } catch {
      error.textContent = "Không lưu được phiên đăng nhập mẫu. Hãy kiểm tra quyền lưu trữ của trình duyệt.";
    } finally {
      submitButton.disabled = false;
      form.removeAttribute("aria-busy");
    }
  });

  submitButton.disabled = false;
})();
