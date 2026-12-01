document.addEventListener("DOMContentLoaded", async () => {
    const user = await window.requireSignedInUser();
    if (!user) return;
    const userName = user.fullName || user.email;
    const firstName = document.getElementById('userFirstName');
    if (firstName) firstName.textContent = user.fullName ? user.fullName.split(' ')[0] : 'there';

    let groups = [];
    let announcements = [];
    let sharedLinks = [];
    let activities = [];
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
    const getGroupKey = (group) => String(group.id ?? group.name);
    const selectedGroupStorageKey = `selectedWorkspaceGroup_${user.email}`;
    const storedGroupKey = localStorage.getItem(selectedGroupStorageKey);
    let selectedGroupId = groups.some((group) => getGroupKey(group) === storedGroupKey)
        ? storedGroupKey
        : groups.length > 0
            ? getGroupKey(groups[0])
            : '';
    const workspaceGroupSelect = document.getElementById('workspaceGroupSelect');
    const workspaceGroupMemberCount = document.getElementById('workspaceGroupMemberCount');
    const workspaceNoGroups = document.getElementById('workspaceNoGroups');
    const announcementForm = document.getElementById('announcementForm');
    const announcementText = document.getElementById('announcementText');
    const announcementsList = document.getElementById('announcementsList');
    const linkForm = document.getElementById('linkForm');
    const linkTitle = document.getElementById('linkTitle');
    const linkUrl = document.getElementById('linkUrl');
    const linksList = document.getElementById('linksList');
    const activityLogList = document.getElementById('activityLogList');
    const fileForm = document.getElementById('fileForm');
    const workspaceFilesInput = document.getElementById('workspaceFiles');
    const filesList = document.getElementById('filesList');
    const fileStatus = document.getElementById('fileStatus');
    const fileSubmitButton = fileForm.querySelector('button[type="submit"]');
    const maxFileSize = 10 * 1024 * 1024;

    function getWorkspaceStorageKey(prefix, groupId) {
        return `${prefix}_${user.email}_${encodeURIComponent(groupId || selectedGroupId)}`;
    }

    function getGroupMembers(group) {
        return Array.isArray(group.members) ? group.members : [];
    }

    function updateGroupContext() {
        workspaceGroupSelect.replaceChildren();
        groups.forEach((group) => {
            const option = document.createElement('option');
            option.value = getGroupKey(group);
            option.textContent = group.name;
            workspaceGroupSelect.appendChild(option);
        });

        const hasGroups = groups.length > 0;
        workspaceGroupSelect.disabled = !hasGroups;
        workspaceNoGroups.hidden = hasGroups;
        if (!hasGroups) {
            [announcementForm, linkForm, fileForm].forEach((form) => {
                form.querySelectorAll('input, textarea, button').forEach((control) => {
                    control.disabled = true;
                });
            });
        }

        if (!hasGroups) {
            workspaceGroupMemberCount.textContent = '';
            return;
        }

        workspaceGroupSelect.value = selectedGroupId;
        const selectedGroup = groups.find((group) => getGroupKey(group) === selectedGroupId);
        workspaceGroupMemberCount.textContent = `${getGroupMembers(selectedGroup).length} members`;
    }

    async function loadWorkspaceFiles(groupId) {
        const response = await fetch(`group_files.php?group_id=${encodeURIComponent(groupId)}`, { credentials: 'same-origin', cache: 'no-store' });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data?.success) throw new Error(data?.message || 'Unable to load uploaded files.');
        return data.files || [];
    }

    function setFileStatus(message, isError) {
        fileStatus.textContent = message;
        fileStatus.classList.toggle('is-error', Boolean(isError));
    }

    function formatFileSize(size) {
        if (size < 1024) return `${size} B`;
        if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
        return `${(size / (1024 * 1024)).toFixed(1)} MB`;
    }

    async function renderFiles() {
        filesList.replaceChildren();
        const groupId = selectedGroupId;

        try {
            if (!groupId) {
                addEmptyMessage(filesList, 'Select a group to view its files.');
                return;
            }

            const files = await loadWorkspaceFiles(groupId);
            if (selectedGroupId !== groupId) return;
            if (files.length === 0) {
                addEmptyMessage(filesList, 'No files uploaded yet.');
                return;
            }

            files.forEach((file) => {
                const card = document.createElement('article');
                card.className = 'workspace-list-item';
                const content = document.createElement('div');
                content.className = 'workspace-item-content';
                const name = document.createElement('strong');
                name.textContent = file.name;
                const meta = document.createElement('span');
                meta.className = 'workspace-item-meta';
                meta.textContent = `${formatFileSize(Number(file.size) || 0)} · ${file.uploadedAt || ''}`;
                const download = document.createElement('a');
                download.className = 'workspace-open-link';
                download.href = `group_files.php?group_id=${encodeURIComponent(groupId)}&download=${encodeURIComponent(file.id)}`;
                download.textContent = 'Download';
                content.append(name, meta, download);
                card.appendChild(content);

                if (Number(file.ownerId) === Number(user.id)) {
                    const deleteButton = document.createElement('button');
                    deleteButton.type = 'button';
                    deleteButton.className = 'workspace-delete-button';
                    deleteButton.dataset.fileId = String(file.id);
                    deleteButton.setAttribute('aria-label', `Delete ${file.name}`);
                    deleteButton.title = 'Delete';
                    deleteButton.innerHTML = '<i class="fa-solid fa-trash" aria-hidden="true"></i>';
                    card.appendChild(deleteButton);
                }
                filesList.appendChild(card);
            });
        } catch (error) {
            console.error('Unable to load workspace files.', error);
            addEmptyMessage(filesList, 'Uploaded files could not be loaded.');
            setFileStatus(`File storage error: ${error.message}`, true);
        }
    }

    function readList(key) {
        if (key.startsWith('announcements_')) return announcements;
        if (key.startsWith('links_')) return sharedLinks;
        if (key.startsWith('activities_')) return activities;
        return [];
    }

    async function loadWorkspaceData(groupId = selectedGroupId) {
        if (!groupId) { announcements = []; sharedLinks = []; activities = []; return; }
        const response = await fetch(`workspace.php?group_id=${encodeURIComponent(groupId)}`, { credentials: 'same-origin', cache: 'no-store' });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data?.success) throw new Error(data?.message || 'Could not load workspace data.');
        announcements = data.announcements || [];
        sharedLinks = data.links || [];
        activities = data.activities || [];
    }

    async function saveWorkspaceItem(payload) {
        const response = await fetch('workspace.php', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ ...payload, group_id: Number(selectedGroupId) }) });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data?.success) throw new Error(data?.message || 'Could not save workspace data.');
        await loadWorkspaceData();
    }

    async function deleteWorkspaceItem(type, id) {
        try {
            const response = await fetch(`workspace.php?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}&group_id=${encodeURIComponent(selectedGroupId)}`, { method: 'DELETE', credentials: 'same-origin' });
            const data = await response.json().catch(() => null);
            if (!response.ok || !data?.success) throw new Error(data?.message || 'Could not delete workspace data.');
            await loadWorkspaceData();
            renderWorkspace();
        } catch (error) { alert(error.message); }
    }

    async function importLegacyWorkspaceData(groupId) {
        const currentGroup = groups.find((group) => getGroupKey(group) === String(groupId));
        const oldGroups = legacyGroups.filter((group) => String(group.name || '').trim().toLowerCase() === String(currentGroup?.name || '').trim().toLowerCase());
        for (const oldGroup of oldGroups) {
            const oldGroupId = oldGroup.id ?? oldGroup.name;
            const legacy = {};
            ['announcements', 'links', 'activities'].forEach((name) => {
                const raw = localStorage.getItem(getWorkspaceStorageKey(name, oldGroupId));
                try { legacy[name] = raw ? JSON.parse(raw) : []; } catch { legacy[name] = []; }
            });
            if (!Object.values(legacy).some((items) => Array.isArray(items) && items.length)) continue;
            const response = await fetch('workspace.php', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'import_legacy', group_id: Number(groupId), ...legacy }) });
            const data = await response.json().catch(() => null);
            if (!response.ok || !data?.success) continue;
            ['announcements', 'links', 'activities'].forEach((name) => localStorage.removeItem(getWorkspaceStorageKey(name, oldGroupId)));
        }
    }

    async function importLegacyFiles(groupId) {
        if (!window.indexedDB || !Array.isArray(legacyGroups)) return;
        const group = groups.find((item) => getGroupKey(item) === String(groupId));
        const oldGroups = legacyGroups.filter((item) => String(item.name || '').trim().toLowerCase() === String(group?.name || '').trim().toLowerCase());
        for (const oldGroup of oldGroups) {
            const oldGroupId = String(oldGroup.id ?? oldGroup.name);
            const database = await new Promise((resolve, reject) => {
                const request = indexedDB.open('kaGrouppoWorkspaceFiles', 2);
                request.onupgradeneeded = () => {
                    const db = request.result;
                    const store = db.objectStoreNames.contains('workspaceFiles') ? request.transaction.objectStore('workspaceFiles') : db.createObjectStore('workspaceFiles', { keyPath: 'id', autoIncrement: true });
                    if (!store.indexNames.contains('ownerGroup')) store.createIndex('ownerGroup', ['ownerEmail', 'groupId'], { unique: false });
                };
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error || new Error('Could not open the old local file store.'));
            });
            if (!database.objectStoreNames.contains('workspaceFiles')) { database.close(); continue; }
            const oldFiles = await new Promise((resolve, reject) => {
                const request = database.transaction('workspaceFiles', 'readonly').objectStore('workspaceFiles').index('ownerGroup').getAll([user.email, oldGroupId]);
                request.onsuccess = () => resolve(request.result || []);
                request.onerror = () => reject(request.error || new Error('Could not read old local files.'));
            });
            if (!oldFiles.length) { database.close(); continue; }
            const formData = new FormData();
            formData.append('group_id', String(groupId));
            oldFiles.forEach((file) => formData.append('files[]', file.content, file.name));
            const response = await fetch('group_files.php', { method: 'POST', credentials: 'same-origin', body: formData });
            const result = await response.json().catch(() => null);
            if (response.ok && result?.success) {
                await new Promise((resolve, reject) => {
                    const transaction = database.transaction('workspaceFiles', 'readwrite');
                    const store = transaction.objectStore('workspaceFiles');
                    oldFiles.forEach((file) => store.delete(file.id));
                    transaction.oncomplete = resolve;
                    transaction.onerror = () => reject(transaction.error || new Error('Could not clear imported local files.'));
                });
            }
            database.close();
        }
    }

    function addEmptyMessage(container, message) {
        const emptyMessage = document.createElement('p');
        emptyMessage.className = 'workspace-empty';
        emptyMessage.textContent = message;
        container.appendChild(emptyMessage);
    }

    function addDeleteButton(container, label, index) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'workspace-delete-button';
        button.dataset.index = String(index);
        button.setAttribute('aria-label', label);
        button.title = 'Delete';
        button.innerHTML = '<i class="fa-solid fa-trash" aria-hidden="true"></i>';
        container.appendChild(button);
    }

    function renderAnnouncements() {
        const announcements = readList(getWorkspaceStorageKey('announcements'));
        announcementsList.replaceChildren();

        if (announcements.length === 0) {
            addEmptyMessage(announcementsList, 'No announcements posted yet.');
            return;
        }

        announcements.forEach((item) => {
            const card = document.createElement('article');
            card.className = 'workspace-list-item';
            const content = document.createElement('div');
            content.className = 'workspace-item-content';
            const text = document.createElement('p');
            text.textContent = item.text || '';
            const meta = document.createElement('span');
            meta.className = 'workspace-item-meta';
            meta.textContent = `Posted by ${item.author || 'A member'}${item.time ? ` at ${item.time}` : ''}`;
            content.append(text, meta);
            card.appendChild(content);
            addDeleteButton(card, 'Delete announcement', item.id);
            announcementsList.appendChild(card);
        });
    }

    function getWebUrl(value) {
        try {
            const url = new URL(value);
            return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
        } catch (error) {
            return null;
        }
    }

    function renderLinks() {
        const links = readList(getWorkspaceStorageKey('links'));
        linksList.replaceChildren();

        if (links.length === 0) {
            addEmptyMessage(linksList, 'No links shared yet.');
            return;
        }

        links.forEach((item) => {
            const card = document.createElement('article');
            card.className = 'workspace-list-item';
            const content = document.createElement('div');
            content.className = 'workspace-item-content';
            const title = document.createElement('h3');
            title.className = 'workspace-resource-title';
            title.textContent = item.title || 'Untitled resource';
            content.appendChild(title);

            const safeUrl = getWebUrl(item.url || '');
            if (safeUrl) {
                const url = document.createElement('a');
                url.className = 'workspace-resource-url';
                url.href = safeUrl;
                url.target = '_blank';
                url.rel = 'noopener noreferrer';
                url.textContent = item.url;
                content.appendChild(url);

                const openLink = document.createElement('a');
                openLink.className = 'workspace-open-link';
                openLink.href = safeUrl;
                openLink.target = '_blank';
                openLink.rel = 'noopener noreferrer';
                openLink.textContent = 'Open';
                content.appendChild(openLink);
            } else {
                const invalidUrl = document.createElement('p');
                invalidUrl.className = 'workspace-item-meta';
                invalidUrl.textContent = 'This saved resource has an invalid web address.';
                content.appendChild(invalidUrl);
            }

            card.appendChild(content);
            addDeleteButton(card, 'Delete shared resource', item.id);
            linksList.appendChild(card);
        });
    }

    function renderActivities() {
        const activities = readList(getWorkspaceStorageKey('activities'));
        activityLogList.replaceChildren();

        if (activities.length === 0) {
            addEmptyMessage(activityLogList, 'No workspace activity yet.');
            return;
        }

        activities.slice(-10).reverse().forEach((activity) => {
            const entry = document.createElement('div');
            entry.className = 'workspace-list-item';
            const text = document.createElement('span');
            text.textContent = activity.text || 'Workspace activity';
            const time = document.createElement('span');
            time.className = 'workspace-item-meta';
            time.textContent = activity.time || '';
            entry.append(text, time);
            activityLogList.appendChild(entry);
        });
    }

    function renderWorkspace() {
        renderAnnouncements();
        renderLinks();
        renderActivities();
        renderFiles();
    }

    async function logActivity(actionText, groupId = selectedGroupId) {
        const response = await fetch('workspace.php', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'activity', group_id: Number(groupId), text: actionText }) });
        const data = await response.json().catch(() => null);
        if (response.ok && data?.success) await loadWorkspaceData(groupId);
    }

    workspaceGroupSelect.addEventListener('change', async () => {
        const nextGroupId = workspaceGroupSelect.value;
        const group = groups.find((item) => getGroupKey(item) === nextGroupId);
        if (!group) return;

        selectedGroupId = nextGroupId;
        localStorage.setItem(selectedGroupStorageKey, selectedGroupId);
        updateGroupContext();
        setFileStatus('');
        try { await loadWorkspaceData(); renderWorkspace(); }
        catch (error) { setFileStatus(error.message, true); }
    });

    announcementForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const text = announcementText.value.trim();
        if (text.length < 3) {
            alert('Announcement must be at least 3 characters.');
            announcementText.focus();
            return;
        }

        try { await saveWorkspaceItem({ type: 'announcement', text }); announcementForm.reset(); renderWorkspace(); }
        catch (error) { alert(error.message); }
    });

    linkForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const title = linkTitle.value.trim();
        const url = linkUrl.value.trim();

        if (!title) {
            alert('Please enter a resource title.');
            linkTitle.focus();
            return;
        }

        if (!getWebUrl(url)) {
            alert('Please enter a valid http or https URL.');
            linkUrl.focus();
            return;
        }

        try { await saveWorkspaceItem({ type: 'link', title, url }); linkForm.reset(); renderWorkspace(); }
        catch (error) { alert(error.message); }
    });

    fileForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const files = Array.from(workspaceFilesInput.files || []);
        if (files.length === 0) {
            setFileStatus('Choose at least one file to upload.', true);
            return;
        }

        const oversizedFile = files.find((file) => file.size > maxFileSize);
        if (oversizedFile) {
            setFileStatus(`${oversizedFile.name} is larger than the 10 MB per-file limit.`, true);
            return;
        }

        const groupId = selectedGroupId;
        fileSubmitButton.disabled = true;
        workspaceGroupSelect.disabled = true;
        setFileStatus('Uploading files...');
        try {
            const formData = new FormData();
            formData.append('group_id', String(groupId));
            files.forEach((file) => formData.append('files[]', file, file.name));
            const response = await fetch('group_files.php', { method: 'POST', credentials: 'same-origin', body: formData });
            const data = await response.json().catch(() => null);
            if (!response.ok || !data?.success) throw new Error(data?.message || 'Upload failed.');
            fileForm.reset();
            setFileStatus(`Uploaded ${files.length} file${files.length === 1 ? '' : 's'}.`);
            await logActivity(`Uploaded ${files.length} file${files.length === 1 ? '' : 's'}.`, groupId);
            renderActivities();
            await renderFiles();
        } catch (error) {
            console.error('Unable to upload workspace files.', error);
            setFileStatus(`Upload failed: ${error.message}`, true);
        } finally {
            fileSubmitButton.disabled = false;
            workspaceGroupSelect.disabled = groups.length === 0;
        }
    });

    filesList.addEventListener('click', async (event) => {
        const button = event.target.closest('.workspace-delete-button');
        if (!button) return;
        const fileId = Number(button.dataset.fileId);
        if (!Number.isSafeInteger(fileId)) return;
        if (!window.confirm('Delete this uploaded file?')) return;

        const groupId = selectedGroupId;
        workspaceGroupSelect.disabled = true;
        try {
            const response = await fetch(`group_files.php?group_id=${encodeURIComponent(groupId)}&id=${encodeURIComponent(fileId)}`, { method: 'DELETE', credentials: 'same-origin' });
            const data = await response.json().catch(() => null);
            if (!response.ok || !data?.success) throw new Error(data?.message || 'Delete failed.');
            await logActivity('Deleted an uploaded file.', groupId);
            setFileStatus('File deleted.');
            renderActivities();
            await renderFiles();
        } catch (error) {
            console.error('Unable to delete workspace file.', error);
            setFileStatus(`Delete failed: ${error.message}`, true);
        } finally {
            workspaceGroupSelect.disabled = groups.length === 0;
        }
    });

    announcementsList.addEventListener('click', async (event) => {
        const button = event.target.closest('.workspace-delete-button');
        if (!button) return;
        if (!window.confirm('Delete this announcement?')) return;
        await deleteWorkspaceItem('announcement', button.dataset.index);
    });

    linksList.addEventListener('click', async (event) => {
        const button = event.target.closest('.workspace-delete-button');
        if (!button) return;
        if (!window.confirm('Delete this shared resource?')) return;
        await deleteWorkspaceItem('link', button.dataset.index);
    });

    const logoutLink = document.querySelector('.logout-link');
    if (logoutLink) {
        logoutLink.addEventListener('click', async (event) => {
            event.preventDefault();
            await window.signOutCurrentUser();
        });
    }

    updateGroupContext();
    if (selectedGroupId) {
        try {
            await importLegacyWorkspaceData(selectedGroupId);
            await importLegacyFiles(selectedGroupId);
            await loadWorkspaceData(selectedGroupId);
        } catch (error) { setFileStatus(error.message, true); }
    }
    renderWorkspace();
});
