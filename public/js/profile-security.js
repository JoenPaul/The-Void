let pinSettingsProfile = null, pinSettingsTransition = null, securityBusy = false, resetTarget = null;
const ADMIN_PROFILES_PER_PAGE = 10;
let adminAccounts = [], adminProfileQuery = '', adminProfilesPage = 1;
const adminDateFormat = new Intl.DateTimeFormat(undefined, {month:'short', day:'numeric', year:'numeric'});

function openPinSettings(id, transition = null) {
    pinSettingsProfile = id;
    pinSettingsTransition = transition;
    const skipCurrent = Boolean(transition);
    $('#pin-settings-description').textContent = skipCurrent
        ? 'Your PIN was reset with a temporary code. Choose a new 4–12 digit PIN before continuing.'
        : 'Choose a new PIN with 4–12 digits.';
    if ($('#current-pin-label')) $('#current-pin-label').hidden = skipCurrent;
    if ($('#current-pin')) $('#current-pin').required = !skipCurrent;
    ['#current-pin','#changed-pin','#changed-pin-confirm'].forEach(selector => {
        if ($(selector)) { $(selector).value = ''; setFieldInvalid($(selector), false); }
    });
    $('#pin-settings-error').textContent = '';
    $('#pin-settings').showModal();
    (skipCurrent ? $('#changed-pin') : $('#current-pin'))?.focus();
}

$('#profile-edit')?.addEventListener('click', () => {
    closeProfileMenu();
    if (activeProfile) editProfile(activeProfile);
    else showProfileChooser();
});
$('#profile-change-pin')?.addEventListener('click', () => {
    closeProfileMenu();
    if (activeProfile) openPinSettings(activeProfile.id);
    else showProfileChooser();
});

async function cancelPinSettings() {
    if (securityBusy) return;
    if (pinSettingsTransition) {
        try { await profileRequest('/profile-logout', 'POST'); }
        catch (error) { $('#pin-settings-error').textContent = error.message; return; }
    }
    pinSettingsTransition = null;
    profileTransition = null;
    $('#pin-settings').close();
}
$('#cancel-pin-settings').addEventListener('click', cancelPinSettings);
$('#pin-settings').addEventListener('cancel', event => { event.preventDefault(); cancelPinSettings(); });

$('#change-pin-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (securityBusy) return;
    securityBusy = true;
    $('#save-pin').disabled = true;
    $('#pin-settings-error').textContent = '';
    try {
        const payload = {
            pin: $('#changed-pin').value,
            pin_confirmation: $('#changed-pin-confirm').value,
        };
        if (!pinSettingsTransition || $('#current-pin').value) {
            payload.current_pin = $('#current-pin').value;
        }
        await profileRequest('/profiles/' + encodeURIComponent(pinSettingsProfile) + '/pin', 'PUT', payload);
        ['#current-pin','#changed-pin','#changed-pin-confirm'].forEach(selector => $(selector).value = '');
        $('#pin-settings').close();
        if (pinSettingsTransition?.action === 'edit') editProfile(profiles.find(profile => profile.id === pinSettingsProfile));
        else if (pinSettingsTransition) await enterProfile(pinSettingsProfile);
        pinSettingsTransition = null;
        profileTransition = null;
        notify('Your PIN has been changed.');
    } catch (error) {
        $('#pin-settings-error').textContent = error.message;
        if (/current/i.test(error.message)) setFieldInvalid($('#current-pin'), true);
        else { setFieldInvalid($('#changed-pin'), true); setFieldInvalid($('#changed-pin-confirm'), true); }
    }
    finally { securityBusy = false; $('#save-pin').disabled = false; }
});

let adminMenuOpen = false;
const adminMobileMedia = window.matchMedia?.('(max-width: 700px)');
function isMobileAdminViewport() {
    return Boolean(adminMobileMedia?.matches);
}
function setAdminMenu(open) {
    adminMenuOpen = open;
    $('#admin-workspace').setAttribute('data-menu-open', String(open));
    $('#admin-menu-toggle').setAttribute('aria-expanded', String(isMobileAdminViewport() ? open : !open));
}
$('#admin-menu-toggle').addEventListener('click', () => setAdminMenu(!adminMenuOpen));
$('.admin-main')?.addEventListener('click', () => {
    if (adminMenuOpen && isMobileAdminViewport()) setAdminMenu(false);
});
adminMobileMedia?.addEventListener?.('change', () => setAdminMenu(false));

function showAdminLogin() {
    setAdminMenu(false);
    adminAccounts = [];
    adminProfileQuery = '';
    adminProfilesPage = 1;
    if ($('#admin-profile-search')) $('#admin-profile-search').value = '';
    if ($('#admin-profile-search-clear')) $('#admin-profile-search-clear').hidden = true;
    if ($('#admin-pagination')) $('#admin-pagination').hidden = true;
    $('#admin-menu-toggle').hidden = true;
    $('#superadmin-login').hidden = false;
    $('#admin-workspace').hidden = true;
    $('#admin-profile-rows').innerHTML = '';
    $('#admin-pin').value = '';
    setFieldInvalid($('#admin-pin'), false);
    $('#admin-message')?.classList?.remove('is-error');
    if ($('#admin-pin-keypad')) $('#admin-pin-keypad').hidden = false;
}
$('#superadmin-open').addEventListener('click', () => {
    showAdminLogin();
    $('#admin-message').textContent = '';
    $('#superadmin').showModal();
    $('#admin-pin')?.focus();
});

async function closeAdmin() {
    if (securityBusy) return;
    const signedIn = !$('#admin-workspace').hidden;
    if (!signedIn) {
        showAdminLogin();
        $('#admin-message').textContent = '';
        $('#superadmin').close();
        return;
    }
    try {
        await profileRequest('/superadmin/logout', 'POST');
    } catch {
        notify('Closed Household Admin. Sign-out could not be confirmed.');
    } finally {
        showAdminLogin();
        $('#admin-message').textContent = '';
        $('#superadmin').close();
    }
}
$('#superadmin').addEventListener('cancel', event => { event.preventDefault(); closeAdmin(); });
$('#admin-logout').addEventListener('click', closeAdmin);
$('#superadmin-close').addEventListener('click', closeAdmin);

$('#superadmin-login').addEventListener('submit', async event => {
    event.preventDefault();
    if (securityBusy) return;
    securityBusy = true;
    $('#admin-signin').disabled = true;
    $('#admin-message').textContent = '';
    $('#admin-message')?.classList?.remove('is-error');
    setFieldInvalid($('#admin-pin'), false);
    try {
        await profileRequest('/superadmin/login', 'POST', {pin:$('#admin-pin').value});
        $('#admin-pin').value = '';
        const result = await profileRequest('/superadmin/profiles');
        adminProfileQuery = '';
        adminProfilesPage = 1;
        if ($('#admin-profile-search')) $('#admin-profile-search').value = '';
        if ($('#admin-profile-search-clear')) $('#admin-profile-search-clear').hidden = true;
        $('#superadmin-login').hidden = true;
        $('#admin-workspace').hidden = false;
        $('#admin-menu-toggle').hidden = false;
        showAdminSection('profiles');
        renderAdminProfiles(result.profiles);
    } catch (error) {
        $('#admin-message').textContent = error.message;
        $('#admin-message')?.classList?.add('is-error');
        setFieldInvalid($('#admin-pin'), true);
        $('#admin-pin')?.focus();
    }
    finally { securityBusy = false; $('#admin-signin').disabled = false; }
});

$('#admin-reset-cancel').addEventListener('click', () => { if (!securityBusy) $('#admin-reset').close(); });
$('#admin-reset').addEventListener('cancel', event => { if (securityBusy) event.preventDefault(); });
$('#admin-reset-confirm').addEventListener('click', async () => {
    if (securityBusy || !resetTarget) return;
    securityBusy = true;
    $('#admin-reset-confirm').disabled = true;
    try {
        const action = resetTarget.action;
        const archived = action === 'archive';
        const result = await profileRequest('/superadmin/profiles/' + encodeURIComponent(resetTarget.id) + (action === 'reset' ? '/pin' : '/archive'), 'PUT', action === 'reset' ? undefined : {archived});
        if (action !== 'reset') {
            resetTarget.accounts.find(profile => profile.id === resetTarget.id).deleted_at = archived ? new Date().toISOString() : null;
            renderAdminProfiles(resetTarget.accounts);
            await loadProfiles();
        }
        const tempPin = result?.temporary_pin;
        const message = action === 'reset'
            ? (tempPin
                ? `${resetTarget.name}’s temporary PIN is ${tempPin}. Share this 4-digit code — they must choose a new PIN at next sign-in.`
                : `${resetTarget.name}’s PIN was reset. A new PIN is required at next sign-in.`)
            : archived
                ? `${resetTarget.name} archived. Watchlist and history kept.`
                : `${resetTarget.name} restored. Profile is available on Who’s watching.`;
        $('#admin-message').textContent = message;
        $('#admin-reset').close();
        notify(message);
    } catch (error) { $('#admin-reset-error').textContent = error.message; }
    finally { securityBusy = false; $('#admin-reset-confirm').disabled = false; }
});

$('#admin-pin')?.addEventListener('input', () => {
    setFieldInvalid($('#admin-pin'), false);
    $('#admin-message')?.classList?.remove('is-error');
    if ($('#admin-message')) $('#admin-message').textContent = '';
});
$('#superadmin-login').querySelectorAll('[data-admin-digit]').forEach(button => button.addEventListener('click', () => {
    if (!securityBusy && $('#admin-pin').value.length < 12) {
        $('#admin-pin').value += button.dataset.adminDigit;
        setFieldInvalid($('#admin-pin'), false);
        $('#admin-message')?.classList?.remove('is-error');
    }
}));
$('#admin-pin-clear').addEventListener('click', () => { if (!securityBusy) { $('#admin-pin').value = ''; setFieldInvalid($('#admin-pin'), false); } });
$('#admin-pin-backspace').addEventListener('click', () => { if (!securityBusy) { $('#admin-pin').value = $('#admin-pin').value.slice(0, -1); setFieldInvalid($('#admin-pin'), false); } });

$('#admin-change-pin').addEventListener('click', () => {
    ['#admin-current-pin','#admin-new-pin','#admin-confirm-pin'].forEach(id => $(id).value = '');
    $('#admin-pin-error').textContent = '';
    $('#admin-pin-settings').showModal();
    $('#admin-current-pin')?.focus();
});
$('#admin-pin-cancel').addEventListener('click', () => { if (!securityBusy) $('#admin-pin-settings').close(); });
$('#admin-pin-settings').addEventListener('cancel', event => { if (securityBusy) event.preventDefault(); });
$('#admin-pin-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (securityBusy) return;
    securityBusy = true;
    $('#admin-pin-save').disabled = true;
    try {
        await profileRequest('/superadmin/pin', 'PUT', {current_pin:$('#admin-current-pin').value, pin:$('#admin-new-pin').value, pin_confirmation:$('#admin-confirm-pin').value});
        ['#admin-current-pin','#admin-new-pin','#admin-confirm-pin'].forEach(id => $(id).value = '');
        $('#admin-pin-settings').close();
        $('#admin-message').textContent = 'Superadmin PIN changed. Other admin sessions have been signed out.';
        notify('Superadmin PIN changed.');
    } catch (error) {
        $('#admin-pin-error').textContent = error.message;
        if (/current/i.test(error.message)) setFieldInvalid($('#admin-current-pin'), true);
        else { setFieldInvalid($('#admin-new-pin'), true); setFieldInvalid($('#admin-confirm-pin'), true); }
    }
    finally { securityBusy = false; $('#admin-pin-save').disabled = false; }
});

function showAdminSection(section) {
    if (adminMenuOpen) $('#admin-menu-toggle').focus();
    setAdminMenu(false);
    $('.admin-main').scrollTop = 0;
    $('#admin-accounts').hidden = section !== 'profiles';
    $('#admin-settings-panel').hidden = section !== 'settings';
    $('#admin-nav-profiles').setAttribute('aria-current', section === 'profiles' ? 'page' : 'false');
    $('#admin-nav-settings').setAttribute('aria-current', section === 'settings' ? 'page' : 'false');
    $('#admin-message').textContent = '';
}
for (const sel of ['#current-pin','#changed-pin','#changed-pin-confirm','#admin-current-pin','#admin-new-pin','#admin-confirm-pin']) {
    $(sel)?.addEventListener('input', () => setFieldInvalid($(sel), false));
}
$('#admin-nav-profiles').addEventListener('click', () => showAdminSection('profiles'));
$('#admin-nav-settings').addEventListener('click', () => showAdminSection('settings'));

function formatAdminDate(raw) {
    if (!raw) return 'Unknown';
    const parsed = new Date(raw.replace(' ', 'T') + (raw.includes('Z') ? '' : 'Z'));
    return Number.isNaN(parsed.getTime()) ? raw : adminDateFormat.format(parsed);
}

function renderAdminProfiles(accounts = adminAccounts) {
    adminAccounts = accounts;
    const activeCount = accounts.filter(profile => !profile.deleted_at).length;
    const archivedCount = accounts.length - activeCount;
    if ($('#admin-summary')) {
        $('#admin-summary').textContent = `${accounts.length} household ${accounts.length === 1 ? 'profile' : 'profiles'} · ${activeCount} active · ${archivedCount} archived`;
    }
    const query = adminProfileQuery.trim().toLowerCase();
    const filtered = query
        ? accounts.filter(profile => String(profile.name || '').toLowerCase().includes(query))
        : accounts;
    const totalPages = Math.max(1, Math.ceil(filtered.length / ADMIN_PROFILES_PER_PAGE));
    adminProfilesPage = Math.min(Math.max(1, adminProfilesPage), totalPages);
    const start = (adminProfilesPage - 1) * ADMIN_PROFILES_PER_PAGE;
    const pageItems = filtered.slice(start, start + ADMIN_PROFILES_PER_PAGE);

    if ($('.admin-table-wrap')) $('.admin-table-wrap').hidden = filtered.length === 0;
    $('#admin-empty').hidden = filtered.length !== 0;
    if (filtered.length === 0) {
        $('#admin-empty').textContent = accounts.length === 0 ? 'No profiles yet.' : 'No matching profiles.';
    }
    if ($('#admin-pagination')) {
        const showPagination = filtered.length > 0 && (totalPages > 1 || Boolean(query));
        $('#admin-pagination').hidden = !showPagination;
        if (showPagination) {
            const end = start + pageItems.length;
            if ($('#admin-pagination-status')) {
                $('#admin-pagination-status').textContent = `Showing ${start + 1}–${end} of ${filtered.length}${query ? ' matching' : ''}`;
            }
            if ($('#admin-page-indicator')) {
                $('#admin-page-indicator').textContent = `Page ${adminProfilesPage} of ${totalPages}`;
            }
            if ($('#admin-page-prev')) $('#admin-page-prev').disabled = adminProfilesPage <= 1;
            if ($('#admin-page-next')) $('#admin-page-next').disabled = adminProfilesPage >= totalPages;
        }
    }
    $('#admin-profile-rows').innerHTML = pageItems.map(profile => {
        const archived = Boolean(profile.deleted_at);
        const actions = archived
            ? `<button type="button" class="secondary" data-unarchive-profile="${escapeHtml(profile.id)}">Restore profile</button>`
            : `<button type="button" class="secondary" data-reset-profile="${escapeHtml(profile.id)}">Reset PIN</button><button type="button" class="secondary row-danger" data-archive-profile="${escapeHtml(profile.id)}">Archive</button>`;
        return `<tr><td><span class="admin-profile-cell"><span class="admin-avatar avatar-${avatarClass(profile)}" aria-hidden="true">${avatarMarkup(profile)}</span><span>${escapeHtml(profile.name)}</span></span></td><td>${escapeHtml(formatAdminDate(profile.created_at))}</td><td><span class="status-pill ${archived ? 'is-archived' : 'is-active'}">${archived ? 'Archived' : 'Active'}</span></td><td><div class="admin-row-actions">${actions}</div></td></tr>`;
    }).join('');
    $('#admin-profile-rows').querySelectorAll('[data-reset-profile], [data-archive-profile], [data-unarchive-profile]').forEach(button => button.addEventListener('click', () => {
        if (securityBusy) return;
        const action = button.dataset.resetProfile ? 'reset' : button.dataset.archiveProfile ? 'archive' : 'unarchive';
        const id = button.dataset.resetProfile || button.dataset.archiveProfile || button.dataset.unarchiveProfile;
        const profile = accounts.find(item => item.id === id);
        resetTarget = {...profile, action, accounts};
        $('#admin-reset-title').textContent = action === 'reset'
            ? `Reset ${profile.name}’s PIN?`
            : action === 'archive'
                ? `Archive ${profile.name}’s profile?`
                : `Restore ${profile.name}’s profile?`;
        $('#admin-reset-description').textContent = action === 'reset'
            ? `Generate a one-time 4-digit temporary PIN for ${profile.name}? They will be signed out and must choose a new PIN on next sign-in.`
            : action === 'archive'
                ? `${profile.name} will be hidden from Who’s watching. Their watchlist and history remain saved and can be restored anytime in Admin.`
                : `${profile.name} will appear on Who’s watching again with their existing PIN and saved data.`;
        const confirmBtn = $('#admin-reset-confirm');
        confirmBtn.textContent = action === 'reset' ? 'Reset PIN' : action === 'archive' ? 'Archive profile' : 'Restore profile';
        confirmBtn.className = action === 'archive' ? 'danger' : 'primary';
        $('#admin-reset-error').textContent = '';
        $('#admin-reset').showModal();
    }));
}

$('#admin-profile-search')?.addEventListener('input', event => {
    adminProfileQuery = event.target.value;
    adminProfilesPage = 1;
    if ($('#admin-profile-search-clear')) $('#admin-profile-search-clear').hidden = !adminProfileQuery;
    renderAdminProfiles();
});
$('#admin-profile-search-clear')?.addEventListener('click', () => {
    adminProfileQuery = '';
    adminProfilesPage = 1;
    if ($('#admin-profile-search')) {
        $('#admin-profile-search').value = '';
        $('#admin-profile-search').focus();
    }
    if ($('#admin-profile-search-clear')) $('#admin-profile-search-clear').hidden = true;
    renderAdminProfiles();
});
$('#admin-page-prev')?.addEventListener('click', () => {
    if (adminProfilesPage <= 1) return;
    adminProfilesPage -= 1;
    if ($('.admin-main')) $('.admin-main').scrollTop = 0;
    renderAdminProfiles();
});
$('#admin-page-next')?.addEventListener('click', () => {
    adminProfilesPage += 1;
    if ($('.admin-main')) $('.admin-main').scrollTop = 0;
    renderAdminProfiles();
});

function closeProfileMenu() {
    $('#profile-menu').hidden = true;
    $('#switch-profile').setAttribute('aria-expanded', 'false');
}
$('#switch-profile').addEventListener('click', () => {
    if (!activeProfile) { showProfileChooser(); return; }
    const opening = $('#profile-menu').hidden;
    $('#profile-menu').hidden = !opening;
    $('#switch-profile').setAttribute('aria-expanded', String(opening));
});
$('#profile-signout').addEventListener('click', () => { closeProfileMenu(); requestProfileLeave(); });
document.addEventListener('click', event => { if (!$('#switch-profile').contains(event.target) && !$('#profile-menu').contains(event.target)) closeProfileMenu(); });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !$('#profile-menu').hidden) { closeProfileMenu(); $('#switch-profile').focus(); } });
