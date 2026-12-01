document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("adminLoginForm");
  const emailInput = document.getElementById("email");
  const passwordInput = document.getElementById("password");
  const togglePasswordBtn = document.getElementById("togglePassword");
  const formMessage = document.getElementById("formMessage");

  function showError(message) {
    formMessage.textContent = message;
    formMessage.classList.add("is-visible");
  }

  function clearError() {
    formMessage.textContent = "";
    formMessage.classList.remove("is-visible");
  }

  if (togglePasswordBtn && passwordInput) {
    togglePasswordBtn.addEventListener("click", () => {
      const isPassword = passwordInput.type === "password";
      passwordInput.type = isPassword ? "text" : "password";
      togglePasswordBtn.setAttribute("aria-pressed", String(isPassword));
    });
  }

  [emailInput, passwordInput].forEach((input) => {
    if (!input) return;
    input.addEventListener("input", clearError);
  });

  if (form) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();

      const email = emailInput.value.trim();
      const password = passwordInput.value;

      clearError();

      if (!email || !password) {
        showError("Please enter both your email address and password.");
        return;
      }

      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailPattern.test(email)) {
        showError("Please enter a valid email address.");
        return;
      }

      const submitBtn = form.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      try {
        const response = await fetch("admin_auth.php", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: email,
            password: password
          })
        });

        const rawText = await response.text();
        let data;
        try {
          data = JSON.parse(rawText);
        } catch {
          showError("Server returned an unexpected response. Check PHP logs.");
          return;
        }

        if (!response.ok || !data.success) {
          showError(data.message || "Invalid admin credentials.");
          return;
        }

        if (data.user) {
          // Storage can be blocked by browser privacy settings. The PHP session
          // already authenticates the admin, so storage must not stop redirecting.
          try {
            localStorage.setItem("currentAdminUser", JSON.stringify(data.user));
          } catch (storageError) {
            console.warn("Could not save admin details in local storage:", storageError);
          }
        }

        window.location.assign(new URL("AdminDashboard.html", document.baseURI).href);
      } catch (error) {
        console.error("Admin login error:", error);
        showError("Unable to connect to the server.");
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }
});
