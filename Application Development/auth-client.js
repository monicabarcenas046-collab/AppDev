window.requireSignedInUser = async function () {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("groups_") || key.startsWith("tasks_") || key.startsWith("selectedTaskGroup_")) continue;
      try {
        const stored = JSON.parse(localStorage.getItem(key));
        if (stored && typeof stored === "object" && "password" in stored) localStorage.removeItem(key);
      } catch { /* Ignore unrelated browser storage. */ }
    }

    const response = await fetch("auth.php?action=session", {
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" }
    });
    const data = await response.json().catch(() => null);
    if (response.status === 401 || !response.ok || !data?.success || !data.user) {
      localStorage.removeItem("currentUser");
      window.location.replace("Login.html");
      return null;
    }
    if (data.user.role !== "student") {
      localStorage.removeItem("currentUser");
      if (data.user.role === "admin") {
        window.location.replace(new URL("../Admin for Application Development/AdminDashboard.html", window.location.href).href);
      } else {
        window.location.replace("Login.html");
      }
      return null;
    }
    // Store safe display fields only; the PHP session is the authority.
    const safeUser = {
      id: data.user.id,
      fullName: data.user.fullName,
      email: data.user.email,
      role: data.user.role
    };
    try { localStorage.setItem("currentUser", JSON.stringify(safeUser)); } catch { /* PHP session still works */ }
    return safeUser;
  } catch (error) {
    console.error("Could not verify the sign-in session:", error);
    window.location.replace("Login.html");
    return null;
  }
};

window.signOutCurrentUser = async function () {
  try {
    await fetch("auth.php", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ action: "logout" })
    });
  } catch (error) {
    console.error("Sign-out request failed:", error);
  } finally {
    localStorage.removeItem("currentUser");
    window.location.replace("Login.html");
  }
};
