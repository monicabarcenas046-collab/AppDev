document.addEventListener("DOMContentLoaded", async () => {
    // 1. Session Gatekeeper Validation
    const user = await window.requireSignedInUser();
    if (!user) return;
    let userGroups = [];
    const groupsStorageKey = `groups_${user.email}`;
    const legacyGroups = JSON.parse(localStorage.getItem(groupsStorageKey) || '[]');
    const groupsResponse = await fetch('groups.php', { credentials: 'same-origin', cache: 'no-store' });
    const groupsData = await groupsResponse.json().catch(() => null);
    if (!groupsResponse.ok || !groupsData?.success) {
        alert(groupsData?.message || 'Could not load groups.');
        return;
    }
    userGroups = groupsData.groups || [];
    if (legacyGroups.length) {
        const imported = await fetch('groups.php', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'import_legacy', groups: legacyGroups }) });
        const importedData = await imported.json().catch(() => null);
        if (imported.ok && importedData?.success) {
            userGroups = importedData.groups || [];
        }
        if (imported.ok && importedData?.success) localStorage.removeItem(groupsStorageKey);
    }
    let registeredUsers = [];
    try {
        const usersResponse = await fetch('users.php', { credentials: 'same-origin', cache: 'no-store' });
        const usersData = await usersResponse.json().catch(() => null);
        if (usersResponse.ok && usersData?.success) registeredUsers = usersData.users || [];
    } catch (error) {
        console.error('Could not load approved users:', error);
    }
    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
    const getGroupKey = (group) => String(group.id ?? group.name);
    if (user && user.fullName) {
        const firstName = user.fullName.split(' ')[0];
        const userFirstName = document.getElementById('userFirstName');
        if (userFirstName) userFirstName.textContent = firstName;
    }

    // View elements
    const groupsListView = document.getElementById('groupsListView');
    const groupDetailView = document.getElementById('groupDetailView');
    const myGroupsListContainer = document.getElementById('myGroupsListContainer');
    const backToGroupsBtn = document.getElementById('backToGroupsBtn');
    const pageTitle = document.getElementById('pageTitle');

    // Keep track of the currently opened group object for adding members
    let activeCurrentGroup = null;

    function getRegisteredUsers() { return registeredUsers; }

    // 2. Load User Groups List
    function renderGroupsList() {
        if (myGroupsListContainer) {
            if (userGroups.length === 0) {
                myGroupsListContainer.innerHTML = `
                    <div style="text-align: center; padding: 40px; background: rgba(255,255,255,0.5); border-radius: 12px; margin: 20px;">
                        <p style="color: #4b5563; font-weight: 600; margin-bottom: 10px;">You don't have any groups yet.</p>
                        <a href="Dashboard.html" style="color: #6366f1; font-weight: bold; text-decoration: none;">Go to Dashboard to create one!</a>
                    </div>
                `;
            } else {
                myGroupsListContainer.innerHTML = '';
                userGroups.forEach((group, index) => {
                    myGroupsListContainer.innerHTML += `
                        <div style="background-color: rgba(255,255,255,0.6); padding: 20px 25px; border-radius: 14px; display: flex; align-items: center; justify-content: space-between; border: 1px solid rgba(255,255,255,0.4); box-shadow: 0 2px 4px rgba(0,0,0,0.03);">
                            <div style="display: flex; align-items: center; gap: 18px;">
                                <div style="width: 45px; height: 45px; background-color: #ccbbf4; border-radius: 10px; display: flex; align-items: center; justify-content: center; color: #1f2937; font-size: 1.2rem;">
                                    <i class="fa-solid fa-laptop-code"></i>
                                </div>
                                <div>
                                    <h3 style="font-size: 1.05rem; color: #1f2937; font-weight: 700; margin-bottom: 2px;">${escapeHtml(group.name)}</h3>
                                    <span style="font-size: 0.85rem; color: #4b5563;">${Number(group.membersCount) || 0} members</span>
                                </div>
                            </div>
                            <div style="display: flex; align-items: center; gap: 14px;">
                                <button class="view-group-btn" data-index="${index}" style="background: none; border: none; color: #6366f1; font-weight: 600; font-size: 0.95rem; cursor: pointer; display: flex; align-items: center; gap: 8px;">
                                    View Group <i class="fa-solid fa-arrow-right"></i>
                                </button>
                                ${Number(group.ownerId) === Number(user.id) ? `<button class="delete-group-btn" data-index="${index}" aria-label="Delete ${escapeHtml(group.name)}" style="background: none; border: none; color: #b91c1c; font-weight: 600; font-size: 0.9rem; cursor: pointer; display: flex; align-items: center; gap: 7px;"><i class="fa-solid fa-trash"></i> Delete</button>` : ''}
                            </div>
                        </div>
                    `;
                });

                // Attach click listeners to each "View Group" button
                document.querySelectorAll('.view-group-btn').forEach(btn => {
                    btn.addEventListener('click', async (e) => {
                        const idx = e.currentTarget.getAttribute('data-index');
                        openGroupDetail(userGroups[idx]);
                    });
                });

                document.querySelectorAll('.delete-group-btn').forEach(btn => {
                    btn.addEventListener('click', async (e) => {
                        const idx = Number(e.currentTarget.getAttribute('data-index'));
                        const groupToDelete = userGroups[idx];
                        if (!groupToDelete) return;

                        const groupId = getGroupKey(groupToDelete);
                        const shouldDelete = window.confirm(`Are you sure you want to delete "${groupToDelete.name}"? Its tasks and workspace data will also be deleted. This cannot be undone.`);
                        if (!shouldDelete) return;
                        try {
                            const response = await fetch(`groups.php?id=${encodeURIComponent(groupId)}`, { method: 'DELETE', credentials: 'same-origin' });
                            const data = await response.json().catch(() => null);
                            if (!response.ok || !data?.success) throw new Error(data?.message || 'Could not delete group.');
                            userGroups = userGroups.filter((group) => getGroupKey(group) !== groupId);
                            renderGroupsList();
                        } catch (error) { alert(error.message); }
                    });
                });
            }
        }
    }

    // Helper to render members list dynamically
    function renderMembersListUI(group) {
        const detailMembersList = document.getElementById('detailMembersList');
        if (!detailMembersList) return;

        detailMembersList.innerHTML = `
            <div style="display: flex; align-items: center; gap: 10px; font-size: 0.85rem; color: #1f2937; font-weight: 600;">
                <span style="width: 28px; height: 28px; background: #6366f1; color: white; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 11px;">Me</span>
                <span>${escapeHtml(user.fullName)} (You)</span>
            </div>
        `;

        if (group.members && group.members.length > 0) {
            group.members.filter((member) => Number(member.id) !== Number(user.id)).forEach(member => {
                const memberName = typeof member === 'string' ? member : member.fullName;
                const initial = escapeHtml(memberName.charAt(0).toUpperCase());
                detailMembersList.innerHTML += `
                    <div style="display: flex; align-items: center; gap: 10px; font-size: 0.85rem; color: #1f2937;">
                        <span style="width: 28px; height: 28px; background: #8b5cf6; color: white; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: bold;">${initial}</span>
                        <span>${escapeHtml(memberName)}</span>
                    </div>
                `;
            });
        }
    }

    // 3. Open Specific Group Detail View
    function openGroupDetail(group) {
        activeCurrentGroup = group; // Assign current group context
        if (groupsListView) groupsListView.style.display = 'none';
        if (groupDetailView) groupDetailView.style.display = 'block';
        if (pageTitle) pageTitle.textContent = group.name;

        // Populate details
        const detailGroupName = document.getElementById('detailGroupName');
        const detailGroupMembersCount = document.getElementById('detailGroupMembersCount');
        const detailGroupDesc = document.getElementById('detailGroupDesc');

        if (detailGroupName) detailGroupName.textContent = group.name;
        if (detailGroupMembersCount) detailGroupMembersCount.innerHTML = `<i class="fa-solid fa-users"></i> ${group.membersCount} members`;
        if (detailGroupDesc) detailGroupDesc.textContent = group.description || "No description provided.";

        renderMembersListUI(group);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    // 4. Add Member Modal & Logic
    const addMemberBtn = document.getElementById('addMemberBtn');
    const addMemberModal = document.getElementById('addMemberModal');
    const closeModalBtn = document.getElementById('closeModalBtn');
    const confirmAddMembersBtn = document.getElementById('confirmAddMembersBtn');
    const modalMembersChecklist = document.getElementById('modalMembersChecklist');

    if (addMemberBtn) {
        addMemberBtn.addEventListener('click', () => {
            if (!activeCurrentGroup) {
                alert("No active group selected.");
                return;
            }

            if (modalMembersChecklist) {
                modalMembersChecklist.innerHTML = '';
            }
            const existingMembers = new Set((activeCurrentGroup.members || []).map((member) => typeof member === 'string' ? member : member.fullName));
            const registeredUsers = getRegisteredUsers().filter((registeredUser) => (
                registeredUser.email.toLowerCase() !== user.email.toLowerCase()
                && registeredUser.fullName !== user.fullName
                && !existingMembers.has(registeredUser.fullName)
            ));

            if (registeredUsers.length === 0) {
                if (modalMembersChecklist) {
                    modalMembersChecklist.innerHTML = `<p style="font-size: 0.85rem; color: #4b5563; text-align: center; padding: 10px;">No other available users found to add.</p>`;
                }
            } else {
                registeredUsers.forEach(regUser => {
                    const firstLetter = escapeHtml(regUser.fullName.charAt(0).toUpperCase());
                    const colors = ['#6366f1', '#8b5cf6', '#3b82f6', '#ec4899', '#10b981'];
                    const randomColor = colors[Math.floor(Math.random() * colors.length)];

                    if (modalMembersChecklist) {
                        modalMembersChecklist.innerHTML += `
                            <label style="display: flex; align-items: center; gap: 10px; font-weight: normal; font-size: 0.85rem; color: #1f2937; cursor: pointer; padding: 4px 0;">
                                <input type="checkbox" name="modalInviteMember" value="${escapeHtml(regUser.fullName)}"> 
                                <span style="width: 26px; height: 26px; background: ${randomColor}; color: white; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: bold;">${firstLetter}</span>
                                <div><strong>${escapeHtml(regUser.fullName)}</strong><br><span style="font-size: 10px; color: #4b5563;">${escapeHtml(regUser.email)}</span></div>
                            </label>
                        `;
                    }
                });
            }

            if (addMemberModal) {
                addMemberModal.style.display = 'flex';
            }
        });
    }

    if (closeModalBtn) {
        closeModalBtn.addEventListener('click', () => {
            if (addMemberModal) addMemberModal.style.display = 'none';
        });
    }

    if (confirmAddMembersBtn) {
        confirmAddMembersBtn.addEventListener('click', async () => {
            if (!activeCurrentGroup) return;

            const selectedMembers = [];
            document.querySelectorAll('input[name="modalInviteMember"]:checked').forEach(checkbox => {
                if (!selectedMembers.includes(checkbox.value)) selectedMembers.push(checkbox.value);
            });

            const existingMembers = new Set((activeCurrentGroup.members || []).map((member) => typeof member === 'string' ? member : member.fullName));
            const availableNames = new Set(getRegisteredUsers()
                .filter((registeredUser) => registeredUser.email.toLowerCase() !== user.email.toLowerCase())
                .map((registeredUser) => registeredUser.fullName));
            const newMembers = selectedMembers.filter((member) => (
                availableNames.has(member)
                && !existingMembers.has(member)
                && member !== user.fullName
            ));
            if (newMembers.length === 0) {
                alert("Please select at least one new member to add.");
                return;
            }

            const memberIds = getRegisteredUsers().filter((registeredUser) => newMembers.includes(registeredUser.fullName)).map((registeredUser) => registeredUser.id);
            try {
                const response = await fetch('groups.php', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'add_members', group_id: activeCurrentGroup.id, member_ids: memberIds }) });
                const data = await response.json().catch(() => null);
                if (!response.ok || !data?.success) throw new Error(data?.message || 'Could not add group members.');
                userGroups = data.groups || [];
                activeCurrentGroup = userGroups.find((group) => getGroupKey(group) === getGroupKey(activeCurrentGroup)) || activeCurrentGroup;
            } catch (error) { alert(error.message); return; }

            renderMembersListUI(activeCurrentGroup);
            const detailGroupMembersCount = document.getElementById('detailGroupMembersCount');
            if (detailGroupMembersCount) {
                detailGroupMembersCount.innerHTML = `<i class="fa-solid fa-users"></i> ${activeCurrentGroup.membersCount} members`;
            }

            if (addMemberModal) addMemberModal.style.display = 'none';
            alert(`Successfully added ${newMembers.length} new member(s)!`);
        });
    }

    // 5. Back button to return to groups list
    if (backToGroupsBtn) {
        backToGroupsBtn.addEventListener('click', () => {
            if (groupDetailView) groupDetailView.style.display = 'none';
            if (groupsListView) groupsListView.style.display = 'block';
            if (pageTitle) pageTitle.textContent = "My Groups";
            activeCurrentGroup = null;
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
    }

    renderGroupsList();

    // 6. Logout Handling
    const logoutLink = document.querySelector('.logout-link');
    if (logoutLink) {
        logoutLink.addEventListener('click', async (e) => {
            e.preventDefault();
            await window.signOutCurrentUser();
        });
    }

    // 7. Catch Dashboard Redirection Target
    const selectedTarget = localStorage.getItem(`selectedGroupTarget_${user.email}`);
    if (selectedTarget) {
        localStorage.removeItem(`selectedGroupTarget_${user.email}`);
        let targetGroup = userGroups.find(g => String(g.id) === String(selectedTarget));
        if (targetGroup) {
            openGroupDetail(targetGroup);
        }
    }
});
