document.addEventListener("DOMContentLoaded", () => {
    const currentUserValue = localStorage.getItem('currentUser');
    if (!currentUserValue) return;

    let user;
    try {
        user = JSON.parse(currentUserValue);
    } catch (error) {
        console.error('Unable to load the current user profile.', error);
        return;
    }

    if (!user || typeof user.email !== 'string') return;

    const profileBadge = document.querySelector('.user-profile-badge');
    if (!profileBadge) return;

    const avatarStorageKey = `profile_${user.email}`;
    let profileAvatar = null;
    const storedAvatar = localStorage.getItem(avatarStorageKey);
    if (storedAvatar) {
        try {
            const parsedAvatar = JSON.parse(storedAvatar);
            if (parsedAvatar && typeof parsedAvatar.avatarDataUrl === 'string') {
                profileAvatar = parsedAvatar.avatarDataUrl;
            }
        } catch (error) {
            console.error('Unable to load the saved profile picture.', error);
        }
    }

    const updateProfileDisplay = () => {
        const displayName = user.username || user.displayName || user.fullName || user.email;
        const firstName = displayName.split(/\s+/)[0];
        const firstNameElement = document.getElementById('userFirstName');
        const greetingElement = document.getElementById('userNameDisplay');
        if (firstNameElement) firstNameElement.textContent = firstName;
        if (greetingElement) greetingElement.textContent = firstName;

        document.querySelectorAll('.profile-avatar').forEach((image) => {
            image.src = profileAvatar || 'banner.png';
            image.alt = profileAvatar ? 'Profile picture' : 'Default profile picture';
        });
    };

    updateProfileDisplay();
    profileBadge.setAttribute('role', 'button');
    profileBadge.setAttribute('tabindex', '0');
    profileBadge.setAttribute('aria-haspopup', 'dialog');
    profileBadge.setAttribute('aria-label', 'Edit profile');

    const backdrop = document.createElement('div');
    backdrop.className = 'profile-dialog-backdrop';
    backdrop.hidden = true;
    backdrop.innerHTML = `
        <section class="profile-dialog" role="dialog" aria-modal="true" aria-labelledby="profileDialogTitle">
            <h2 id="profileDialogTitle">Edit profile</h2>
            <p class="profile-dialog-description">Update your username and profile picture.</p>
            <form id="profileForm">
                <label for="profileUsername">Username</label>
                <input type="text" id="profileUsername" minlength="2" maxlength="60" autocomplete="nickname" required>
                <div class="profile-photo-controls">
                    <img class="profile-dialog-preview" src="banner.png" alt="Profile picture preview">
                    <div class="profile-photo-actions">
                        <label for="profilePictureInput">Profile picture</label>
                        <input type="file" id="profilePictureInput" accept="image/*">
                        <button class="profile-remove-photo" type="button">Remove picture</button>
                    </div>
                </div>
                <p class="profile-dialog-error" role="alert" aria-live="polite"></p>
                <div class="profile-dialog-actions">
                    <button class="profile-dialog-cancel" type="button">Cancel</button>
                    <button class="profile-dialog-save" type="submit">Save changes</button>
                </div>
            </form>
        </section>
    `;
    document.body.appendChild(backdrop);

    const form = backdrop.querySelector('#profileForm');
    const nameInput = backdrop.querySelector('#profileUsername');
    const pictureInput = backdrop.querySelector('#profilePictureInput');
    const preview = backdrop.querySelector('.profile-dialog-preview');
    const errorMessage = backdrop.querySelector('.profile-dialog-error');
    const cancelButton = backdrop.querySelector('.profile-dialog-cancel');
    const removePictureButton = backdrop.querySelector('.profile-remove-photo');
    let selectedAvatar = profileAvatar;
    let removeAvatar = false;
    let previouslyFocusedElement = null;

    const showError = (message) => {
        errorMessage.textContent = message;
    };

    const openDialog = () => {
        previouslyFocusedElement = document.activeElement;
        nameInput.value = user.username || user.displayName || user.fullName || '';
        selectedAvatar = profileAvatar;
        removeAvatar = false;
        pictureInput.value = '';
        preview.src = selectedAvatar || 'banner.png';
        errorMessage.textContent = '';
        backdrop.hidden = false;
        nameInput.focus();
    };

    const closeDialog = () => {
        backdrop.hidden = true;
        if (previouslyFocusedElement) previouslyFocusedElement.focus();
    };

    profileBadge.addEventListener('click', openDialog);
    profileBadge.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openDialog();
        }
    });
    cancelButton.addEventListener('click', closeDialog);
    backdrop.addEventListener('click', (event) => {
        if (event.target === backdrop) closeDialog();
    });
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !backdrop.hidden) closeDialog();
    });

    pictureInput.addEventListener('change', () => {
        const file = pictureInput.files[0];
        if (!file) return;
        if (!file.type.startsWith('image/')) {
            pictureInput.value = '';
            showError('Choose an image file for your profile picture.');
            return;
        }
        if (file.size > 2 * 1024 * 1024) {
            pictureInput.value = '';
            showError('Profile pictures must be 2 MB or smaller.');
            return;
        }

        const reader = new FileReader();
        reader.addEventListener('load', () => {
            if (typeof reader.result !== 'string') {
                showError('This image could not be loaded. Please choose another file.');
                return;
            }
            selectedAvatar = reader.result;
            removeAvatar = false;
            preview.src = selectedAvatar;
            showError('');
        });
        reader.addEventListener('error', () => {
            showError('This image could not be loaded. Please choose another file.');
        });
        reader.readAsDataURL(file);
    });

    removePictureButton.addEventListener('click', () => {
        selectedAvatar = null;
        removeAvatar = true;
        pictureInput.value = '';
        preview.src = 'banner.png';
        showError('');
    });

    form.addEventListener('submit', (event) => {
        event.preventDefault();
        const nextDisplayName = nameInput.value.trim().replace(/\s+/g, ' ');
        if (nextDisplayName.length < 2 || nextDisplayName.length > 60) {
            showError('Username must be between 2 and 60 characters.');
            nameInput.focus();
            return;
        }

        const previousAccountValue = localStorage.getItem(user.email);
        const previousSessionValue = localStorage.getItem('currentUser');
        const previousAvatarValue = localStorage.getItem(avatarStorageKey);
        let account;
        try {
            account = previousAccountValue ? JSON.parse(previousAccountValue) : { ...user };
        } catch (error) {
            showError('Your saved account could not be read, so the profile was not changed.');
            console.error('Unable to read the saved account profile.', error);
            return;
        }

        const updatedUser = { ...user, username: nextDisplayName };
        const updatedAccount = { ...account, username: nextDisplayName };

        try {
            localStorage.setItem('currentUser', JSON.stringify(updatedUser));
            localStorage.setItem(user.email, JSON.stringify(updatedAccount));
            if (removeAvatar) {
                localStorage.removeItem(avatarStorageKey);
            } else if (selectedAvatar) {
                localStorage.setItem(avatarStorageKey, JSON.stringify({ avatarDataUrl: selectedAvatar }));
            }
        } catch (error) {
            try {
                if (previousSessionValue === null) localStorage.removeItem('currentUser');
                else localStorage.setItem('currentUser', previousSessionValue);
                if (previousAccountValue === null) localStorage.removeItem(user.email);
                else localStorage.setItem(user.email, previousAccountValue);
                if (previousAvatarValue === null) localStorage.removeItem(avatarStorageKey);
                else localStorage.setItem(avatarStorageKey, previousAvatarValue);
            } catch (rollbackError) {
                console.error('Unable to restore profile data after a failed save.', rollbackError);
            }
            showError('Your profile could not be saved. Check available browser storage and try again.');
            console.error('Unable to save the profile.', error);
            return;
        }

        user.username = nextDisplayName;
        profileAvatar = removeAvatar ? null : selectedAvatar || profileAvatar;
        updateProfileDisplay();
        closeDialog();
    });
});
