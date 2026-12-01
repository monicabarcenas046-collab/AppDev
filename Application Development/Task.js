document.addEventListener("DOMContentLoaded", async () => {
    const user = await window.requireSignedInUser();
    if (!user) return;
    let groups = [];
    const legacyGroups = JSON.parse(localStorage.getItem(`groups_${user.email}`) || '[]');
    let groupsResponse = await fetch('groups.php', { credentials: 'same-origin', cache: 'no-store' });
    let groupsData = await groupsResponse.json().catch(() => null);
    if (!groupsResponse.ok || !groupsData?.success) { alert(groupsData?.message || 'Could not load groups.'); return; }
    groups = groupsData.groups || [];
    if (legacyGroups.length) {
        const imported = await fetch('groups.php', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'import_legacy', groups: legacyGroups }) });
        const importedData = await imported.json().catch(() => null);
        if (imported.ok && importedData?.success) { groups = importedData.groups || []; localStorage.removeItem(`groups_${user.email}`); }
    }
    const tasksStorageKey = `tasks_${user.email}`;
    const taskModal = document.getElementById('taskModal');
    const openTaskModalBtn = document.getElementById('openTaskModalBtn');
    const closeTaskModal = document.getElementById('closeTaskModal');
    const taskForm = document.getElementById('taskForm');
    const taskTitleInput = document.getElementById('taskTitle');
    const taskDescriptionInput = document.getElementById('taskDescription');
    const taskDateInput = document.getElementById('taskDate');
    const taskGroupSelect = document.getElementById('taskGroup');
    const taskAssigneeSelect = document.getElementById('taskAssignee');
    const boardGroupSelect = document.getElementById('taskGroupSelect');
    const groupMemberCount = document.getElementById('taskGroupMemberCount');
    const taskStatusSelect = document.getElementById('taskStatus');

    function getTodayDate() {
        const today = new Date();
        const year = today.getFullYear();
        const month = String(today.getMonth() + 1).padStart(2, '0');
        const day = String(today.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    const groupKey = (group) => String(group.id ?? group.name);
    const readTasks = () => JSON.parse(localStorage.getItem(tasksStorageKey)) || [];
    const getGroupMembers = (group) => (Array.isArray(group.members) ? group.members : [])
        .map((member) => typeof member === 'string' ? { fullName: member, id: null } : member);
    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);

    let tasks = [];
    const legacyTasks = readTasks();
    if (legacyTasks.length) {
        const imported = await fetch('task.php', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'import_legacy', tasks: legacyTasks }) });
        const importedData = await imported.json().catch(() => null);
        if (imported.ok && importedData?.success && importedData.remaining === 0) localStorage.removeItem(tasksStorageKey);
    }
    const tasksResponse = await fetch('task.php', { credentials: 'same-origin', cache: 'no-store' });
    const tasksData = await tasksResponse.json().catch(() => null);
    if (!tasksResponse.ok || !tasksData?.success) { alert(tasksData?.message || 'Could not load tasks.'); return; }
    const normalizeTask = (task) => ({ ...task, groupId: String(task.groupId), status: task.status === 'in_progress' ? 'inProgress' : task.status, dueDate: task.dueDate || '', assignedTo: task.assignedTo || '' });
    tasks = (tasksData.tasks || []).map(normalizeTask);
    let hasPersonalTasks = tasks.some((task) => !task.groupId);
    const personalGroupKey = '__personal__';
    const storedGroupKey = localStorage.getItem(`selectedTaskGroup_${user.email}`);
    const selectedGroupTargetKey = `selectedGroupTarget_${user.email}`;
    const selectedGroupTarget = localStorage.getItem(selectedGroupTargetKey);
    const targetGroup = groups.find((group) => String(group.id) === String(selectedGroupTarget));
    let selectedGroupId = groups.some((group) => groupKey(group) === storedGroupKey)
        ? storedGroupKey
        : targetGroup
            ? groupKey(targetGroup)
            : groups.length > 0
                ? groupKey(groups[0])
                : hasPersonalTasks
                    ? personalGroupKey
                    : '';

    if (targetGroup) {
        localStorage.removeItem(selectedGroupTargetKey);
    }

    function populateBoardGroupSelect() {
        if (!groups.some((group) => groupKey(group) === selectedGroupId)
            && !(hasPersonalTasks && selectedGroupId === personalGroupKey)) {
            selectedGroupId = groups.length > 0 ? groupKey(groups[0]) : (hasPersonalTasks ? personalGroupKey : '');
        }

        boardGroupSelect.innerHTML = '';
        groups.forEach((group) => {
            const option = document.createElement('option');
            option.value = groupKey(group);
            option.textContent = group.name;
            boardGroupSelect.appendChild(option);
        });

        if (hasPersonalTasks) {
            const personalOption = document.createElement('option');
            personalOption.value = personalGroupKey;
            personalOption.textContent = 'Personal tasks';
            boardGroupSelect.appendChild(personalOption);
        }

        if (groups.length === 0 && !hasPersonalTasks) {
            const emptyOption = document.createElement('option');
            emptyOption.value = '';
            emptyOption.textContent = 'Create a group to assign tasks';
            boardGroupSelect.appendChild(emptyOption);
        }

        boardGroupSelect.value = selectedGroupId;
        boardGroupSelect.disabled = groups.length + Number(hasPersonalTasks) < 2;
        openTaskModalBtn.disabled = groups.length === 0;
        openTaskModalBtn.title = groups.length === 0 ? 'Create a group before adding an assigned task.' : '';
    }

    function populateTaskGroupSelect() {
        taskGroupSelect.innerHTML = '';
        groups.forEach((group) => {
            const option = document.createElement('option');
            option.value = groupKey(group);
            option.textContent = group.name;
            taskGroupSelect.appendChild(option);
        });

        if (groups.length === 0) {
            const option = document.createElement('option');
            option.value = '';
            option.textContent = 'No groups available';
            taskGroupSelect.appendChild(option);
        }

        const selectedGroupExists = groups.some((group) => groupKey(group) === selectedGroupId);
        taskGroupSelect.value = selectedGroupExists ? selectedGroupId : (groups[0] ? groupKey(groups[0]) : '');
        taskGroupSelect.disabled = groups.length < 2;
        taskGroupSelect.required = groups.length > 0;
        document.querySelector('.task-save-button').disabled = groups.length === 0;
        populateAssigneeSelect(taskGroupSelect.value);
    }

    function populateAssigneeSelect(selectedGroupKey) {
        taskAssigneeSelect.innerHTML = '';
        const group = groups.find((item) => groupKey(item) === selectedGroupKey);
        const members = group ? getGroupMembers(group) : [];

        if (members.length === 0) {
            const option = document.createElement('option');
            option.value = '';
            option.textContent = 'No members available';
            taskAssigneeSelect.appendChild(option);
            taskAssigneeSelect.disabled = true;
            return;
        }

        members.forEach((member) => {
            const option = document.createElement('option');
            option.value = member.id || member.fullName;
            option.textContent = member.fullName;
            taskAssigneeSelect.appendChild(option);
        });
        taskAssigneeSelect.disabled = false;
    }

    function updateGroupContext() {
        const group = groups.find((item) => groupKey(item) === selectedGroupId);
        if (group) {
            groupMemberCount.innerHTML = `<i class="fa-solid fa-users"></i>${getGroupMembers(group).length} members`;
        } else if (selectedGroupId === personalGroupKey) {
            groupMemberCount.textContent = 'Existing tasks without a group';
        } else {
            groupMemberCount.textContent = 'Create a group to assign tasks.';
        }
    }

    function renderKanbanTasks() {
        hasPersonalTasks = tasks.some((task) => !task.groupId);
        if (selectedGroupId === personalGroupKey && !hasPersonalTasks) {
            selectedGroupId = groups.length > 0 ? groupKey(groups[0]) : '';
        }

        const todoCol = document.getElementById('todoColumn');
        const inProgCol = document.getElementById('inProgressColumn');
        const compCol = document.getElementById('completedColumn');
        const columns = [todoCol, inProgCol, compCol];
        const taskGroup = groups.find((group) => groupKey(group) === selectedGroupId);
        const groupTasks = tasks
            .map((task, index) => ({ task, index }))
            .filter(({ task }) => selectedGroupId === personalGroupKey
                ? !task.groupId
                : task.groupId === selectedGroupId);

        columns.forEach((column) => {
            column.innerHTML = '';
        });

        groupTasks.forEach(({ task, index }) => {
            const cardHTML = `
                <article class="task-card">
                    <h3>${escapeHtml(task.title)}</h3>
                    ${task.description ? `<p class="task-card-description">${escapeHtml(task.description)}</p>` : ''}
                    ${task.assignedTo ? `<span class="task-card-assignee"><i class="fa-solid fa-user"></i> ${escapeHtml(task.assignedTo)}</span>` : ''}
                    <div class="task-card-footer">
                        <span class="task-card-date"><i class="fa-regular fa-calendar"></i> ${escapeHtml(task.dueDate)}</span>
                        <div class="task-card-actions">
                            <select class="status-select" data-index="${index}" aria-label="Change status for ${escapeHtml(task.title)}">
                                <option value="todo" ${task.status === 'todo' ? 'selected' : ''}>To Do</option>
                                <option value="in_progress" ${task.status === 'inProgress' ? 'selected' : ''}>In Progress</option>
                                <option value="completed" ${task.status === 'completed' ? 'selected' : ''}>Completed</option>
                            </select>
                            <button class="delete-task" data-index="${index}" type="button" aria-label="Delete ${escapeHtml(task.title)}"><i class="fa-solid fa-trash"></i></button>
                        </div>
                    </div>
                </article>
            `;

            if (task.status === 'todo') todoCol.insertAdjacentHTML('beforeend', cardHTML);
            else if (task.status === 'inProgress' || task.status === 'in_progress') inProgCol.insertAdjacentHTML('beforeend', cardHTML);
            else if (task.status === 'completed') compCol.insertAdjacentHTML('beforeend', cardHTML);
        });

        columns.forEach((column) => {
            if (!column.children.length) {
                const emptyMessage = selectedGroupId === personalGroupKey
                    ? 'No personal tasks yet.'
                    : taskGroup
                        ? 'No tasks for this group yet.'
                        : 'Create a group to assign tasks.';
                column.innerHTML = `<p class="task-empty-state">${emptyMessage}</p>`;
            }
        });

        document.querySelectorAll('.status-select').forEach((select) => {
            select.addEventListener('change', async (event) => {
                const index = Number(event.currentTarget.dataset.index);
                const status = event.currentTarget.value;
                try {
                    const response = await fetch('task.php', { method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: tasks[index].id, status }) });
                    const data = await response.json().catch(() => null);
                    if (!response.ok || !data?.success) throw new Error(data?.message || 'Could not update task.');
                    tasks[index].status = status === 'in_progress' ? 'inProgress' : status;
                    renderKanbanTasks();
                } catch (error) { alert(error.message); renderKanbanTasks(); }
            });
        });

        document.querySelectorAll('.delete-task').forEach((button) => {
            button.addEventListener('click', async (event) => {
                const index = Number(event.currentTarget.dataset.index);
                try {
                    const response = await fetch(`task.php?id=${encodeURIComponent(tasks[index].id)}`, { method: 'DELETE', credentials: 'same-origin' });
                    const data = await response.json().catch(() => null);
                    if (!response.ok || !data?.success) throw new Error(data?.message || 'Could not delete task.');
                    tasks.splice(index, 1);
                } catch (error) { alert(error.message); return; }
                renderKanbanTasks();
                populateBoardGroupSelect();
                updateGroupContext();
            });
        });
    }

    boardGroupSelect.addEventListener('change', () => {
        selectedGroupId = boardGroupSelect.value;
        localStorage.setItem(`selectedTaskGroup_${user.email}`, selectedGroupId);
        updateGroupContext();
        renderKanbanTasks();
    });

    taskGroupSelect.addEventListener('change', () => {
        populateAssigneeSelect(taskGroupSelect.value);
    });

    openTaskModalBtn.addEventListener('click', () => {
        if (groups.length === 0) return;
        taskForm.reset();
        taskDateInput.min = getTodayDate();
        populateTaskGroupSelect();
        taskModal.style.display = 'flex';
        taskTitleInput.focus();
    });

    closeTaskModal.addEventListener('click', () => {
        taskModal.style.display = 'none';
    });

    taskModal.addEventListener('click', (event) => {
        if (event.target === taskModal) {
            taskModal.style.display = 'none';
        }
    });

    taskForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const title = taskTitleInput.value.trim();
        const description = taskDescriptionInput.value.trim();
        const dueDate = taskDateInput.value;
        const status = taskStatusSelect.value;
        const selectedGroup = groups.find((group) => groupKey(group) === taskGroupSelect.value);
        const assignedTo = taskAssigneeSelect.value;

        if (!selectedGroup) {
            alert('Please select a group for this task.');
            taskGroupSelect.focus();
            return;
        }

        if (title.length < 3 || title.length > 100) {
            alert('Task title must be between 3 and 100 characters long.');
            taskTitleInput.focus();
            return;
        }

        if (description.length > 500) {
            alert('Task description must be 500 characters or fewer.');
            taskDescriptionInput.focus();
            return;
        }

        const parsedDueDate = Date.parse(dueDate);
        if (!dueDate || Number.isNaN(parsedDueDate) || new Date(parsedDueDate).toISOString().slice(0, 10) !== dueDate) {
            alert('Please select a valid due date.');
            taskDateInput.focus();
            return;
        }

        if (dueDate < getTodayDate()) {
            alert('Due date cannot be in the past.');
            taskDateInput.focus();
            return;
        }

        if (!['todo', 'in_progress', 'completed'].includes(status === 'inProgress' ? 'in_progress' : status)) {
            alert('Please select a valid task status.');
            taskStatusSelect.focus();
            return;
        }

        if (!getGroupMembers(selectedGroup).some((member) => String(member.id || member.fullName) === String(assignedTo))) {
            alert('Please assign this task to a member of the selected group.');
            taskAssigneeSelect.focus();
            return;
        }

        try {
            const response = await fetch('task.php', {
                method: 'POST', credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({ group_id: selectedGroup.id, title, description, due_date: dueDate, status: status === 'inProgress' ? 'in_progress' : status, assigned_to: Number(assignedTo) || 0 })
            });
            const data = await response.json().catch(() => null);
            if (!response.ok || !data?.success) throw new Error(data?.message || 'Could not save task.');
            tasks = (data.tasks || []).map(normalizeTask);
        } catch (error) { alert(error.message); return; }

        selectedGroupId = groupKey(selectedGroup);
        localStorage.setItem(`selectedTaskGroup_${user.email}`, selectedGroupId);
        boardGroupSelect.value = selectedGroupId;
        updateGroupContext();
        taskForm.reset();
        taskModal.style.display = 'none';
        renderKanbanTasks();
    });

    const userFirstName = document.getElementById('userFirstName');
    if (userFirstName && user.fullName) {
        userFirstName.textContent = user.fullName.split(' ')[0];
    }

    populateBoardGroupSelect();
    populateTaskGroupSelect();
    updateGroupContext();
    renderKanbanTasks();

    const logoutLink = document.querySelector('.logout-link');
    if (logoutLink) {
        logoutLink.addEventListener('click', async (event) => {
            event.preventDefault();
            await window.signOutCurrentUser();
        });
    }
});
