document.addEventListener("DOMContentLoaded", () => {
  const tabLogin = document.getElementById("tab-login");
  const tabSignup = document.getElementById("tab-signup");
  const loginBox = document.getElementById("login-box");
  const signupBox = document.getElementById("signup-box");
  const loginForm = document.getElementById("loginForm");
  const signupForm = document.getElementById("signupForm");
  const loginError = document.getElementById("loginError");
  const signupError = document.getElementById("signupError");

  function setMessage(element, message, isSuccess = false) {
    if (!element) return;
    element.textContent = message;
    element.style.display = message ? "block" : "none";
    element.style.color = isSuccess ? "#16834a" : "#ef4444";
  }

  function showTab(tab) {
    const signup = tab === "signup";
    if (tabSignup) tabSignup.classList.toggle("active", signup);
    if (tabLogin) tabLogin.classList.toggle("active", !signup);
    if (signupBox) signupBox.classList.toggle("hidden", !signup);
    if (loginBox) loginBox.classList.toggle("hidden", signup);
  }

  function getDashboardUrl(role) {
    return role === "admin"
      ? new URL("../Admin for Application Development/AdminDashboard.html", window.location.href).href
      : new URL("Dashboard.html", window.location.href).href;
  }

  tabSignup?.addEventListener("click", () => showTab("signup"));
  tabLogin?.addEventListener("click", () => showTab("login"));

  [
    ["togglePassword", "loginPassword"],
    ["toggleSignupPassword", "signupPassword"],
    ["toggleConfirmPassword", "signupConfirmPassword"]
  ].forEach(([buttonId, inputId]) => {
    const button = document.getElementById(buttonId);
    const input = document.getElementById(inputId);
    if (!button || !input) return;
    button.addEventListener("click", () => {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      button.classList.toggle("fa-eye", show);
      button.classList.toggle("fa-eye-slash", !show);
    });
  });

  // Remove old browser-stored account records, which included plain-text passwords.
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith("groups_") || key.startsWith("tasks_") || key.startsWith("selectedTaskGroup_")) continue;
    try {
      const value = JSON.parse(localStorage.getItem(key));
      if (key === "currentUser" || (value && typeof value === "object" && "password" in value)) {
        localStorage.removeItem(key);
      }
    } catch {
      if (key === "currentUser") localStorage.removeItem(key);
    }
  }

  // If the server session is already valid, skip the login form.
  fetch("auth.php?action=session", { credentials: "same-origin", cache: "no-store" })
    .then(async (response) => {
      const data = await response.json().catch(() => null);
      if (response.ok && data?.success && data.user) {
        try { localStorage.setItem("currentUser", JSON.stringify(data.user)); } catch { /* session remains authoritative */ }
        window.location.replace(getDashboardUrl(data.user.role));
      }
    })
    .catch(() => {});

  loginForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    setMessage(loginError, "");
    const identity = document.getElementById("loginEmail").value.trim();
    const password = document.getElementById("loginPassword").value;
    if (!identity || !password) {
      setMessage(loginError, "Enter your email or full name and password.");
      return;
    }

    const button = loginForm.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    try {
      const response = await fetch("auth.php", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ action: "login", identity, password })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success || !data.user) {
        setMessage(loginError, data?.message || "Sign-in failed. Please try again.");
        return;
      }
      // Keep only display information in localStorage. Authentication uses the PHP session.
      try { localStorage.setItem("currentUser", JSON.stringify(data.user)); } catch { /* session remains authoritative */ }
      window.location.assign(getDashboardUrl(data.user.role));
    } catch (error) {
      console.error("Login request failed:", error);
      setMessage(loginError, "Could not connect to the server. Make sure Apache and MySQL are running.");
    } finally {
      if (button) button.disabled = false;
    }
  });

  signupForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    setMessage(signupError, "");
    const fullName = document.getElementById("signupName").value.trim().replace(/\s+/g, " ");
    const email = document.getElementById("signupEmail").value.trim().toLowerCase();
    const password = document.getElementById("signupPassword").value;
    const confirmPassword = document.getElementById("signupConfirmPassword").value;

    if (fullName.length < 2 || fullName.length > 60) {
      setMessage(signupError, "Full name must be between 2 and 60 characters.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setMessage(signupError, "Enter a valid email address.");
      return;
    }
    if (password.length !== 12 || !/[!@#$%^&*()_+\-=\[\]{};:'"\\|,.<>/?]/.test(password)) {
      setMessage(signupError, "Password must be 12 characters and include a special character.");
      return;
    }
    if (password !== confirmPassword) {
      setMessage(signupError, "Passwords do not match.");
      return;
    }

    const button = signupForm.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    try {
      const response = await fetch("auth.php", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ action: "signup", full_name: fullName, email, password })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) {
        setMessage(signupError, data?.message || "Account registration failed. Please try again.");
        return;
      }
      signupForm.reset();
      showTab("login");
      setMessage(loginError, data.message, true);
    } catch (error) {
      console.error("Signup request failed:", error);
      setMessage(signupError, "Could not connect to the server. Make sure Apache and MySQL are running.");
    } finally {
      if (button) button.disabled = false;
    }
  });

});
