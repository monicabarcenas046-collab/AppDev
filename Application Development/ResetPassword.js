document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("newPasswordForm");
  const message = document.getElementById("newPasswordMessage");
  const token = new URLSearchParams(window.location.search).get("token") || "";

  function showMessage(text, success = false) {
    message.textContent = text;
    message.style.color = success ? "#16834a" : "#ef4444";
    message.style.display = text ? "block" : "none";
  }

  if (!/^[a-f0-9]{64}$/i.test(token)) {
    showMessage("This reset link is invalid. Request a new one.");
    form.querySelectorAll("input, button").forEach((element) => { element.disabled = true; });
    return;
  }

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = document.getElementById("newPassword").value;
    const confirmation = document.getElementById("confirmNewPassword").value;
    if (password.length !== 12 || !/[!@#$%^&*()_+\-=\[\]{};:'"\\|,.<>/?]/.test(password)) {
      showMessage("Password must be 12 characters and include a special character.");
      return;
    }
    if (password !== confirmation) {
      showMessage("The passwords do not match.");
      return;
    }

    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    showMessage("");
    try {
      const response = await fetch("password_reset.php", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ action: "reset", token, password })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) throw new Error(data?.message || "Could not update the password.");
      form.reset();
      showMessage(data.message, true);
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch (error) {
      showMessage(error.message || "Could not connect to the server. Please try again.");
    } finally {
      button.disabled = false;
    }
  });
});
