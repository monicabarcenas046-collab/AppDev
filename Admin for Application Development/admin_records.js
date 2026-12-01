document.addEventListener("DOMContentLoaded", () => {
  const type = document.body.dataset.recordType;
  const body = document.getElementById("recordsBody");
  const table = document.getElementById("recordsTable");
  const message = document.getElementById("recordsMessage");
  const statusFilter = new URLSearchParams(window.location.search).get("status");

  function showMessage(text, kind = "") {
    message.textContent = text;
    message.className = `records-message${kind ? ` is-${kind}` : ""}`;
  }

  function addCell(row, value) {
    const cell = document.createElement("td");
    cell.textContent = value || "—";
    row.appendChild(cell);
  }

  function addActionButton(container, label, status, className) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `status-button ${className}`;
    button.textContent = label;
    button.dataset.status = status;
    container.appendChild(button);
  }

  function renderRecord(record) {
    const row = document.createElement("tr");
    const approval = String(record.approval_status || "pending").toLowerCase();
    if (type === "users") {
      [record.full_name, record.email, record.role, approval, record.created_at].forEach((value) => addCell(row, value));
    } else {
      [record.name, record.description, approval, record.created_at].forEach((value) => addCell(row, value));
    }

    const actionCell = document.createElement("td");
    const actions = document.createElement("div");
    actions.className = "record-actions";
    const canReview = type === "groups" || String(record.role).toLowerCase() !== "admin";
    if (canReview && approval !== "approved") addActionButton(actions, "Approve", "approved", "approve-button");
    if (canReview && approval !== "rejected") addActionButton(actions, "Reject", "rejected", "reject-button");
    if (!canReview || actions.childElementCount === 0) actions.textContent = canReview ? "—" : "Admin account";
    actions.dataset.id = record.id;
    actionCell.appendChild(actions);
    row.appendChild(actionCell);
    body.appendChild(row);
  }

  async function loadRecords() {
    showMessage(`Loading ${type}…`);
    body.replaceChildren();
    try {
      const response = await fetch(`admin_records.php?type=${encodeURIComponent(type)}`, { headers: { Accept: "application/json" } });
      const data = await response.json().catch(() => null);
      if (response.status === 401) {
        window.location.replace("AdminLogin.html");
        return;
      }
      if (!response.ok || !data || !data.success) throw new Error(data?.message || `Unable to load ${type}.`);

      let records = data.records;
      if (type === "groups" && statusFilter) {
        const expectedStatus = statusFilter.toLowerCase() === "active" ? "approved" : statusFilter.toLowerCase();
        records = records.filter((record) => String(record.approval_status).toLowerCase() === expectedStatus);
      }
      records.forEach(renderRecord);
      table.hidden = false;
      showMessage(records.length ? "" : `No ${type} found.`);
    } catch (error) {
      table.hidden = true;
      showMessage(error.message, "error");
    }
  }

  body.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-status]");
    if (!button) return;
    const actions = button.closest(".record-actions");
    const status = button.dataset.status;
    if (status === "rejected" && !window.confirm("Reject this record?")) return;

    button.disabled = true;
    try {
      const response = await fetch(`admin_records.php?type=${encodeURIComponent(type)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ action: "set_approval", id: Number(actions.dataset.id), status })
      });
      const data = await response.json().catch(() => null);
      if (response.status === 401) {
        window.location.replace("AdminLogin.html");
        return;
      }
      if (!response.ok || !data || !data.success) throw new Error(data?.message || "Approval update failed.");
      await loadRecords();
      showMessage(data.message, "success");
    } catch (error) {
      showMessage(error.message, "error");
      button.disabled = false;
    }
  });

  loadRecords();
});
