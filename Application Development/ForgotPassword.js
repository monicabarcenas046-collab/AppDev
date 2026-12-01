document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("forgotPasswordForm");
  const message = document.getElementById("resetMessage");

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    message.textContent = "";
    message.style.display = "none";
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;

    try {
      const response = await fetch("password_reset.php", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ action: "request", email: document.getElementById("resetEmail").value.trim() })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) throw new Error(data?.message || "Could not process the request.");
      message.textContent = data.message;
      message.style.color = "#16834a";
      message.style.display = "block";
      form.reset();
    } catch (error) {
      message.textContent = error.message || "Could not connect to the server. Please try again.";
      message.style.color = "#ef4444";
      message.style.display = "block";
    } finally {
      button.disabled = false;
    }
  });
});
