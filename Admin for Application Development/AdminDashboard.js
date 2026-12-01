document.addEventListener("DOMContentLoaded", () => {
  const menuToggle = document.getElementById("menuToggle");
  const sidebar = document.getElementById("sidebar");
  const activityList = document.getElementById("activityList");

  // Mobile sidebar toggle
  if (menuToggle && sidebar) {
    menuToggle.addEventListener("click", () => {
      const isOpen = sidebar.classList.toggle("is-open");
      menuToggle.setAttribute("aria-expanded", String(isOpen));
    });

    document.addEventListener("click", (event) => {
      if (
        sidebar.classList.contains("is-open") &&
        !sidebar.contains(event.target) &&
        !menuToggle.contains(event.target)
      ) {
        sidebar.classList.remove("is-open");
        menuToggle.setAttribute("aria-expanded", "false");
      }
    });
  }

  // Helper function to render live data from a PHP endpoint (e.g., dashboard_data.php)
  function renderDashboardData(data) {
    if (!data) return;

    if (typeof data.totalUsers !== "undefined") {
      document.getElementById("totalUsers").textContent = data.totalUsers;
    }
    if (typeof data.totalGroups !== "undefined") {
      document.getElementById("totalGroups").textContent = data.totalGroups;
    }
    if (typeof data.approvedGroups !== "undefined") {
      document.getElementById("approvedGroups").textContent = data.approvedGroups;
    }
    if (data.adminName) {
      document.getElementById("adminName").textContent = data.adminName;
    }

    if (Array.isArray(data.activities) && data.activities.length > 0 && activityList) {
      activityList.innerHTML = "";
      data.activities.forEach((item) => {
        const typeClass =
          item.type === "group"
            ? "badge-green"
            : item.type === "deactivated"
            ? "badge-red"
            : "badge-purple";

        const li = document.createElement("li");
        li.className = "activity-item";
        li.innerHTML = `
          <span class="activity-badge ${typeClass}" aria-hidden="true">&bull;</span>
          <div class="activity-text">
            <strong>${escapeHtml(item.title)}</strong>
            <span>${escapeHtml(item.detail)}</span>
          </div>
        `;
        activityList.appendChild(li);
      });
    }
  }

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = String(str);
    return div.innerHTML;
  }

  fetch("dashboard_data.php")
    .then(async (res) => {
      const data = await res.json().catch(() => null);
      if (res.status === 401) {
        window.location.replace("../Application Development/Login.html");
        return null;
      }
      if (!res.ok || !data || !data.success) {
        throw new Error((data && data.message) || "Dashboard data could not be loaded.");
      }
      return data;
    })
    .then(renderDashboardData)
    .catch((error) => {
      console.error("Dashboard load error:", error);
      ["totalUsers", "totalGroups", "approvedGroups"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.textContent = "—";
      });
      if (activityList) {
        activityList.innerHTML = `<li class="activity-item"><div class="activity-text"><strong>Dashboard data unavailable</strong><span>Refresh the page or check the database connection.</span></div></li>`;
      }
    });

  window.renderDashboardData = renderDashboardData;
});
