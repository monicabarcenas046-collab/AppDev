document.addEventListener("DOMContentLoaded", async () => {
    // =========================
    // 1. Session Gatekeeper Validation
    // =========================
    const user = await window.requireSignedInUser();
    if (!user) return;
    let approvedUsers = [];
    let userGroups = [];
    const groupsStorageKey = `groups_${user.email}`;
    async function loadGroups() {
        const response = await fetch('groups.php', { credentials: 'same-origin', cache: 'no-store' });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data?.success) throw new Error(data?.message || 'Could not load your groups.');
        userGroups = data.groups || [];
        const legacy = JSON.parse(localStorage.getItem(groupsStorageKey) || '[]');
        if (Array.isArray(legacy) && legacy.length) {
            const imported = await fetch('groups.php', {
                method: 'POST', credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({ action: 'import_legacy', groups: legacy })
            });
            const importedData = await imported.json().catch(() => null);
            if (imported.ok && importedData?.success) {
                userGroups = importedData.groups || [];
            }
            if (imported.ok && importedData?.success) localStorage.removeItem(groupsStorageKey);
        }
        return userGroups;
    }
    try { await loadGroups(); } catch (error) { console.error(error); }
    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);

    if (user && user.fullName) {
        const firstName = user.fullName.split(' ')[0];

        const userNameDisplay = document.getElementById('userNameDisplay');
        const userFirstName = document.getElementById('userFirstName');

        if (userNameDisplay) userNameDisplay.textContent = firstName;
        if (userFirstName) userFirstName.textContent = firstName;
    }

    // =========================
    // 2. Clean Page Switching Logic
    // =========================
    const dashboardHomeView = document.getElementById('dashboardHomeView');
    const createGroupView = document.getElementById('createGroupView');
    const createNewGroupBtn = document.getElementById('createNewGroupBtn');
    const backToDashboardBtn = document.getElementById('backToDashboardBtn');

    if (createNewGroupBtn) {
        createNewGroupBtn.addEventListener('click', () => {
            dashboardHomeView.style.display = 'none';
            createGroupView.style.display = 'block';
            window.scrollTo({ top: 0, behavior: 'smooth' });
            loadRegisteredUsersToInvite(); // Load invite list when opening page
        });
    }

    if (backToDashboardBtn) {
        backToDashboardBtn.addEventListener('click', () => {
            createGroupView.style.display = 'none';
            dashboardHomeView.style.display = 'block';
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
    }

    // =========================
    // 3. Dynamic Member Invites (Scanning LocalStorage)
    // =========================
    async function loadRegisteredUsersToInvite() {
        const container = document.getElementById('membersChecklistContainer');
        if (!container) return;

        container.innerHTML = ''; // Clear current list
        try {
            const response = await fetch('users.php', { credentials: 'same-origin', cache: 'no-store' });
            const data = await response.json().catch(() => null);
            if (!response.ok || !data?.success) throw new Error(data?.message || 'Could not load approved users.');
            approvedUsers = data.users || [];
        } catch (error) {
            container.innerHTML = `<p style="font-size:0.85rem;color:#b91c1c;text-align:center;padding:10px;">${escapeHtml(error.message)}</p>`;
            return;
        }

        const registeredUsers = approvedUsers.filter((item) => item.email.toLowerCase() !== user.email.toLowerCase());

        if (registeredUsers.length === 0) {
            container.innerHTML = `<p style="font-size: 0.8rem; color: #4b5563; text-align: center; padding: 10px;">No other users found. Try signing up another account in a new tab!</p>`;
            return;
        }

        registeredUsers.forEach(regUser => {
            const firstLetter = escapeHtml(regUser.fullName.charAt(0).toUpperCase());
            const colors = ['#6366f1', '#8b5cf6', '#3b82f6', '#ec4899', '#10b981'];
            const randomColor = colors[Math.floor(Math.random() * colors.length)];

            container.innerHTML += `
                <label style="display: flex; align-items: center; gap: 10px; font-weight: normal; font-size: 0.85rem; color: #1f2937; cursor: pointer;">
                    <input type="checkbox" name="inviteMember" value="${escapeHtml(regUser.fullName)}"> 
                    <span style="width: 26px; height: 26px; background: ${randomColor}; color: white; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: bold;">${firstLetter}</span>
                    <div><strong>${escapeHtml(regUser.fullName)}</strong><br><span style="font-size: 10px; color: #4b5563;">${escapeHtml(regUser.email)}</span></div>
                </label>
            `;
        });
    }

    // =========================
    // 4. Create Group Form Validation & Submission
    // =========================
    const createGroupForm = document.getElementById('createGroupForm');
    const inputGroupName = document.getElementById('inputGroupName');

    if (createGroupForm) {
        createGroupForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const groupName = inputGroupName.value.trim();
            const groupDescription = document.getElementById('inputGroupDesc').value.trim();

            if (groupName === "") {
                alert("Please enter a group name.");
                inputGroupName.focus();
                return;
            }

            if (groupName.length < 3 || groupName.length > 30) {
                alert("Group name must be between 3 and 30 characters long.");
                inputGroupName.focus();
                return;
            }

            if (groupDescription.length > 300) {
                alert("Group description must be 300 characters or fewer.");
                document.getElementById('inputGroupDesc').focus();
                return;
            }

            const normalizedGroupName = groupName.replace(/\s+/g, ' ').toLowerCase();
            if (userGroups.some((group) => typeof group.name === 'string'
                && group.name.replace(/\s+/g, ' ').toLowerCase() === normalizedGroupName)) {
                alert("You already have a group with this name.");
                inputGroupName.focus();
                return;
            }

            // Gather selected invited members
            const selectedMembers = new Set();
            document.querySelectorAll('input[name="inviteMember"]:checked').forEach((checkbox) => {
                selectedMembers.add(checkbox.value);
            });

            const registeredNames = new Set(approvedUsers.map((registeredUser) => registeredUser.fullName));

            if ([...selectedMembers].some((member) => !registeredNames.has(member) || member === user.fullName)) {
                alert("One or more selected members are no longer available. Refresh the page and try again.");
                return;
            }

            const memberIds = approvedUsers
                .filter((registeredUser) => selectedMembers.has(registeredUser.fullName))
                .map((registeredUser) => registeredUser.id);
            const submitButton = createGroupForm.querySelector('button[type="submit"]');
            if (submitButton) submitButton.disabled = true;
            try {
                const response = await fetch('groups.php', {
                    method: 'POST', credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                    body: JSON.stringify({ name: groupName, description: groupDescription, member_ids: memberIds })
                });
                const data = await response.json().catch(() => null);
                if (!response.ok || !data?.success) throw new Error(data?.message || 'Could not create the group.');
                userGroups = data.groups || [];
            } catch (error) {
                alert(error.message);
                return;
            } finally {
                if (submitButton) submitButton.disabled = false;
            }

            alert(`Group "${groupName}" successfully created with ${selectedMembers.size} invited member(s)!`);

            createGroupForm.reset();
            createGroupView.style.display = 'none';
            dashboardHomeView.style.display = 'block';

            updateDashboardStats();
        });
    }

    // =========================
    // 5. Update Dashboard Stats & UI
    // =========================
    function updateDashboardStats() {
        const statActiveGroups = document.getElementById('statActiveGroups');
        if (statActiveGroups) {
            statActiveGroups.textContent = userGroups.length;
        }

        const groupsContainer = document.getElementById('groupsContainer');
        if (groupsContainer) {
            groupsContainer.innerHTML = '';
            if (userGroups.length === 0) {
                groupsContainer.textContent = 'No groups yet. Create a group to get started.';
            }
            userGroups.forEach(group => {
                groupsContainer.innerHTML += `
                    <div class="group-card active-card recent-group-card" data-group-id="${Number(group.id)}" style="cursor: pointer;">
                        <div class="group-icon"><i class="fa-solid fa-laptop-code"></i></div>
                        <div class="group-details">
                            <h3>${escapeHtml(group.name)}</h3>
                            <span>${Number(group.membersCount) || 0} members</span>
                        </div>
                    </div>
                `;
            });

            document.querySelectorAll('.recent-group-card').forEach(card => {
                card.addEventListener('click', () => {
                    localStorage.setItem(`selectedGroupTarget_${user.email}`, card.dataset.groupId);
                    window.location.href = 'Group.html';
                });
            });
        }
    }

    updateDashboardStats();

    // =========================
    // 6. Logout Handling
    // =========================
    const logoutLink = document.querySelector('.logout-link');
    if (logoutLink) {
        logoutLink.addEventListener('click', async (e) => {
            e.preventDefault();
            await window.signOutCurrentUser();
        });
    }
});
