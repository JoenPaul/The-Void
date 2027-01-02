const $ = (selector) => document.querySelector(selector);
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { notify('Browser storage is unavailable. Changes will last for this visit.'); } };
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));

function cinemaIcon(name) {
    const filled = name === 'play' || name === 'star';
    const paths = {
        play: '<path d="M8 5v14l11-7-11-7Z"/>',
        pause: '<path d="M8 5v14M16 5v14"/>',
        bookmark: '<path d="M6 4h12v17l-6-4-6 4V4Z"/>',
        plus: '<path d="M12 5v14M5 12h14"/>',
        check: '<path d="m5 13 4 4L19 7"/>',
        star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9L12 3Z"/>',
        info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4m0-4h.01"/>',
        lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
        chevronLeft: '<path d="m15 18-6-6 6-6"/>',
        chevronRight: '<path d="m9 18 6-6-6-6"/>',
        chevronDown: '<path d="m6 9 6 6 6-6"/>',
        arrowRight: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
        close: '<path d="M18 6 6 18M6 6l12 12"/>',
        search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
        eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
        eyeOff: '<path d="M3 3l18 18M10.6 10.7a3 3 0 0 0 4.2 4.2M9.9 5.1A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a18.6 18.6 0 0 1-3.2 4.3M6.6 6.6A18.8 18.8 0 0 0 2 12s3.5 7 10 7a10.4 10.4 0 0 0 4.3-.9"/>',
        moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',
        starShape: '<path d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4Z"/>',
        orbit: '<circle cx="12" cy="12" r="3"/><ellipse cx="12" cy="12" rx="9" ry="4.5"/>',
    };
    return `<svg class="ui-icon${filled ? ' ui-icon-fill' : ''}" viewBox="0 0 24 24" aria-hidden="true">${paths[name] || ''}</svg>`;
}

let toastTimer;
function activeModalDialog() {
    if (typeof document.querySelectorAll !== 'function') return null;
    const dialogs = Array.from(document.querySelectorAll('dialog[open]')).filter(dialog => dialog?.open);
    return dialogs.length ? dialogs[dialogs.length - 1] : null;
}
function mountToastContainer(target) {
    const toast = $('#toast');
    if (!toast || !target || typeof target.appendChild !== 'function' || toast.parentNode === target) return;
    try { if (toast.matches?.(':popover-open')) toast.hidePopover(); } catch {}
    target.appendChild(toast);
}
function hideToast() {
    const toast = $('#toast');
    if (!toast) return;
    toast.classList?.remove('is-visible');
    try { if (toast.matches?.(':popover-open') || typeof toast.hidePopover === 'function') toast.hidePopover(); } catch {}
    if (document.body && toast.parentNode && toast.parentNode !== document.body && typeof document.body.appendChild === 'function') {
        document.body.appendChild(toast);
    }
}
function notify(message, undo = null) {
    const toast = $('#toast');
    if (!toast) return;
    toast.textContent = message;
    const checkIcon = `<span class="toast-check" aria-hidden="true">${cinemaIcon('check')}</span>`;
    if (undo) {
        toast.innerHTML = `${checkIcon}<span>${escapeHtml(message)}</span><button type="button" id="toast-undo">Undo</button>`;
        $('#toast-undo')?.addEventListener('click', () => { hideToast(); undo(); });
    } else {
        toast.innerHTML = `${checkIcon}<span>${escapeHtml(message)}</span>`;
    }
    const host = activeModalDialog() || document.body;
    mountToastContainer(host);
    try {
        if (toast.matches?.(':popover-open') && typeof toast.hidePopover === 'function') toast.hidePopover();
        if (typeof toast.showPopover === 'function') toast.showPopover();
    } catch {}
    toast.classList?.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 3800);
}
if (typeof document.querySelectorAll === 'function') {
    document.querySelectorAll('dialog').forEach(dialog => {
        dialog?.addEventListener?.('close', () => {
            const toast = $('#toast');
            if (!toast || toast.parentNode !== dialog || !document.body || typeof document.body.appendChild !== 'function') return;
            const visible = toast.classList?.contains('is-visible');
            mountToastContainer(activeModalDialog() || document.body);
            if (visible) {
                try { if (typeof toast.showPopover === 'function') toast.showPopover(); } catch {}
            }
        });
    });
}

const legacyNumericTitles = new Map([
    [1, {id:'movie:693134',title:'Dune: Part Two',year:2024,type:'Movies',genre:'Sci-Fi',genres:['Sci-Fi'],rating:'8.5',image:'https://image.tmdb.org/t/p/w500/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',description:'Paul Atreides joins the Fremen on a journey of revenge and discovery, caught between the person he loves and the future of the universe.'}],
    [2, {id:'movie:157336',title:'Interstellar',year:2014,type:'Movies',genre:'Sci-Fi',genres:['Sci-Fi'],rating:'8.7',image:'https://image.tmdb.org/t/p/w500/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg',description:'A team of explorers travels beyond this galaxy to discover whether humanity has a future among the stars.'}],
    [3, {id:'movie:414906',title:'The Batman',year:2022,type:'Movies',genre:'Thriller',genres:['Thriller'],rating:'7.8',image:'https://image.tmdb.org/t/p/w500/74xTEgt7R36Fpooo50r9T25onhq.jpg',description:'A masked detective follows a trail through Gotham, uncovering the corruption hidden beneath his city.'}],
    [4, {id:'movie:569094',title:'Spider-Man: Across the Spider-Verse',year:2023,type:'Movies',genre:'Animation',genres:['Animation'],rating:'8.6',image:'https://image.tmdb.org/t/p/w500/8Vt6mWEReuy4Of61Lnj5Xj704m8.jpg',description:'Miles Morales discovers a universe of Spider-People, each with a different idea of what it means to be a hero.'}],
    [5, {id:'movie:872585',title:'Oppenheimer',year:2023,type:'Movies',genre:'Drama',genres:['Drama'],rating:'8.3',image:'https://image.tmdb.org/t/p/w500/ptpr0kGAckfQkJeJIt8st5dglvd.jpg',description:'A physicist takes on a project that will change the course of history, and faces the consequences of his creation.'}],
    [6, {id:'movie:438631',title:'Dune',year:2021,type:'Movies',genre:'Adventure',genres:['Adventure'],rating:'8.0',image:'https://image.tmdb.org/t/p/w500/d5NXSklXo0qyIYkgV94XAgMIckC.jpg',description:'A young heir arrives on a desert planet where a precious resource and an ancient prophecy shape the fate of an empire.'}],
    [7, {id:'tv:66732',title:'Stranger Things',year:2016,type:'Series',genre:'Sci-Fi',genres:['Sci-Fi'],rating:'8.6',image:'https://image.tmdb.org/t/p/w500/uOOtwVbSr4QDjAGIifLDwpb2Pdl.jpg',description:'A group of friends in a small town confronts a mystery that leads to a world beneath their own.'}],
    [8, {id:'tv:100088',title:'The Last of Us',year:2023,type:'Series',genre:'Drama',genres:['Drama'],rating:'8.7',image:'https://image.tmdb.org/t/p/w500/uKvVjHNqB5VmOrdxqAt2F7J78ED.jpg',description:'Two unlikely companions cross a changed America, discovering what they are willing to do for each other.'}],
    [9, {id:'tv:1396',title:'Breaking Bad',year:2008,type:'Series',genre:'Thriller',genres:['Thriller'],rating:'9.5',image:'https://image.tmdb.org/t/p/w500/3xnWaLQjelJDDF7LT1WBo6f4BRe.jpg',description:'A chemistry teacher makes a desperate decision that draws him into a dangerous double life.'}],
    [10, {id:'tv:82856',title:'The Mandalorian',year:2019,type:'Series',genre:'Action',genres:['Action'],rating:'8.4',image:'https://lumiere-a.akamaihd.net/v1/images/5d5fe9394335840001375adf-image_c79fb57f.jpeg',description:'A lone bounty hunter finds an unexpected purpose in the outer reaches of the galaxy.'}],
    [11, {id:'tv:94605',title:'Arcane',year:2021,type:'Series',genre:'Animation',genres:['Animation'],rating:'9.0',image:'https://image.tmdb.org/t/p/w500/fqldf2t8ztc9aiwn3k6mlX3tvRT.jpg',description:'Two sisters find themselves on opposite sides of a conflict between an affluent city and its underground.'}],
    [12, {id:'tv:94997',title:'House of the Dragon',year:2022,type:'Series',genre:'Adventure',genres:['Adventure'],rating:'8.3',image:'https://image.tmdb.org/t/p/w500/7QMsOTMUswlwxJP0rTTZfmz2tX2.jpg',description:'A royal family fights for the future of a dynasty in an age when dragons rule the skies.'}],
]);

let profiles = read('void.profiles', [{id:'joen',name:'Joen'},{id:'guest',name:'Guest'}]);
if (!Array.isArray(profiles) || !profiles.length || profiles.some(profile => !profile || typeof profile.id !== 'string' || typeof profile.name !== 'string')) {
    profiles = [{id:'guest',name:'Guest'}];
}
let activeProfile = null;
const storedLists = read('void.lists', {});
let savedLists = storedLists && typeof storedLists === 'object' && !Array.isArray(storedLists) ? storedLists : {};
const titleIndex = new Map();
Object.keys(savedLists).forEach(key => {
    savedLists[key] = Array.isArray(savedLists[key])
        ? savedLists[key].map(id => {
            if (typeof id === 'number') {
                const legacy = legacyNumericTitles.get(id);
                if (legacy) { titleIndex.set(legacy.id, legacy); return legacy.id; }
                return null;
            }
            return id;
        }).filter(id => typeof id === 'string')
        : [];
});
const storedTitles = read('void.saved-titles', []);
if (Array.isArray(storedTitles)) {
    storedTitles.filter(movie => movie && typeof movie.id === 'string' && typeof movie.title === 'string')
        .forEach(movie => titleIndex.set(movie.id, movie));
}

const saved = () => Array.isArray(savedLists[activeProfile?.id]) ? savedLists[activeProfile.id] : [];
let page = 'Discover', genre = 'All', query = '', currentMovie = null;
let catalogCollection = 'popular';
let catalog = [], catalogMode = 'pending', catalogPage = 0, hasMore = false, loading = false, searchPending = false;
let catalogGallery = false;
let discoverRows = null;
const discoverCache = new Map();
const pendingRowVisibility = new Map();
let catalogObserver;

function observeCatalogRows() {
    catalogObserver?.disconnect();
    if (typeof IntersectionObserver === 'undefined') return;
    catalogObserver = new IntersectionObserver(entries => {
        entries.filter(entry => entry.isIntersecting).forEach(entry => pendingRowVisibility.get(Number(entry.target.dataset.pendingRow))?.());
    }, {rootMargin:'600px'});
    $('#catalog').querySelectorAll('[data-pending-row]').forEach(element => catalogObserver.observe(element));
}
function waitForCatalogRow(index, signal) {
    if (index < 2 || typeof IntersectionObserver === 'undefined') return Promise.resolve();
    return new Promise(resolve => {
        const finish = () => {
            pendingRowVisibility.delete(index);
            signal.removeEventListener('abort', finish);
            resolve();
        };
        pendingRowVisibility.set(index, finish);
        signal.addEventListener('abort', finish, {once:true});
        observeCatalogRows();
    });
}
function cachedDiscoverRow(descriptor) {
    const key = descriptor.type + ':' + descriptor.genre + (descriptor.collection === 'recent' ? ':recent' : '');
    let cached = discoverCache.get(key);
    if (!cached && typeof sessionStorage !== 'undefined') {
        try { cached = JSON.parse(sessionStorage.getItem('void.genre.' + key)); } catch {}
    }
    return cached && Array.isArray(cached.data?.results) ? cached : null;
}

let requestVersion = 0, requestController, searchTimer, requestFailed = false, unavailableSources = [];
const legacyLists = {...savedLists};
let profilesReady = false, profileBusy = false, editingProfileId = null;
let profileTransition = null;
let pinLockoutTimer = null, pinLockoutRemaining = 0;
const pendingSaves = new Set();
const watchlistLoads = new Map(), watchlistErrors = new Map();
const searchCache = new Map();
const avatarIconMap = {moon:'moon', star:'starShape', orbit:'orbit'};
const avatarFor = profile => String(profile?.name || '?').slice(0, 1).toUpperCase();
const avatarClass = profile => ['violet','moon','star','orbit'].includes(profile?.avatar) ? profile.avatar : 'violet';
const avatarMarkup = profile => avatarIconMap[profile?.avatar] ? cinemaIcon(avatarIconMap[profile.avatar]) : escapeHtml(avatarFor(profile));
let viewerToken = null;

async function profileRequest(path, method = 'GET', body, options = {}) {
    const response = await fetch(path, {
        ...options,
        method, credentials:'same-origin',
        headers: {Accept:'application/json', 'Content-Type':'application/json', 'X-CSRF-TOKEN':$('meta[name="csrf-token"]').content,
            ...(/^\/profiles\/[^/]+\/login$/.test(path) ? {'X-Viewer-Tab':'1'} : {}),
            ...(viewerToken ? {'X-Viewer-Token':viewerToken} : {})},
        ...(body ? {body:JSON.stringify(body)} : {}),
    });
    if (!response.ok) {
        if (response.status === 429) {
            const retryHeader = Number.parseInt(response.headers?.get?.('Retry-After') || '', 10);
            const retryAfter = Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : 60;
            const failure = new Error('Too many incorrect attempts. Please wait before trying again.');
            failure.status = 429;
            failure.retryAfter = retryAfter;
            throw failure;
        }
        if (response.status === 419) throw new Error('Your session expired. Refresh the page and try again.');
        const error = await response.json().catch(() => ({}));
        const failure = new Error(response.status === 422 ? Object.values(error.errors || {}).flat()[0] || 'Please check the profile details.' : ([401,403].includes(response.status) ? error.message : 'Could not reach your saved profiles. Please try again.'));
        failure.status = response.status;
        throw failure;
    }
    const result = await response.json();
    if (result.viewer_token) viewerToken = result.viewer_token;
    if (path === '/profile-logout') viewerToken = null;
    return result;
}
function titlePayload(movie) {
    const backdrop = typeof movie.backdrop === 'string' && /^https:\/\/image\.tmdb\.org\//.test(movie.backdrop) ? movie.backdrop : null;
    return {
        title:movie.title, year:String(movie.year), type:movie.type, genre:movie.genre,
        genres:movie.genres || [movie.genre], rating:String(movie.rating),
        image:movie.image || null, backdrop, description:movie.description,
        source_url:movie.source_url || null,
    };
}
async function readWatchlist(id) {
    const result = await profileRequest('/profiles/' + encodeURIComponent(id) + '/watchlist');
    const titles = Array.isArray(result.titles) ? result.titles.filter(movie => movie && typeof movie.id === 'string') : [];
    titles.forEach(movie => titleIndex.set(movie.id, movie));
    savedLists[id] = titles.map(movie => movie.id);
    const imports = read('void.database-imported.v1', {});
    if (!imports[id]) {
        for (const titleId of legacyLists[id] || []) {
            const movie = titleIndex.get(titleId);
            if (movie && !titles.some(item => item.id === movie.id)) {
                try {
                    await profileRequest('/profiles/' + encodeURIComponent(id) + '/watchlist/' + encodeURIComponent(movie.id), 'PUT', titlePayload(movie));
                    titles.push(movie);
                    titleIndex.set(movie.id, movie);
                    savedLists[id] = titles.map(item => item.id);
                } catch (error) {
                    if (error?.status !== 422) throw error;
                }
            }
        }
        imports[id] = true;
        write('void.database-imported.v1', imports);
    }
}
function syncWatchlist(id) {
    if (watchlistLoads.has(id)) return watchlistLoads.get(id);
    watchlistErrors.delete(id);
    const task = readWatchlist(id).then(() => {
        backupWatchlists();
        return true;
    }).catch(error => {
        watchlistErrors.set(id, error.message);
        return false;
    }).finally(() => {
        watchlistLoads.delete(id);
        if (activeProfile?.id === id) { updateSaveButtons(); render(); }
    });
    watchlistLoads.set(id, task);
    return task;
}
function backupWatchlists() {
    write('void.lists', savedLists);
    const allSaved = new Set(Object.values(savedLists).flat());
    write('void.saved-titles', [...allSaved].map(key => titleIndex.get(key)).filter(Boolean));
}
async function loadProfiles() {
    profileBusy = true;
    profilesReady = false;
    $('#profile-error').textContent = 'Loading your profiles…';
    $('#retry-profiles').hidden = true;
    renderProfiles();
    try {
        const result = await profileRequest('/profiles');
        profiles = result.profiles;
        activeProfile = null;
        profilesReady = true;
        write('void.profiles', profiles);
        $('#profile-error').textContent = '';
    } catch (error) {
        activeProfile = null;
        $('#profile-error').textContent = error.message;
        $('#retry-profiles').hidden = false;
        if (!$('#profiles').open) $('#profiles').showModal();
    } finally {
        profileBusy = false;
        renderProfiles();
        render();
    }
}

function isTvKeypadMode() {
    if ($('#entry-pin')?.inputMode === 'none') return true;
    return Boolean(window.matchMedia?.('(pointer: none)').matches || window.matchMedia?.('(min-width: 1600px) and (hover: none)').matches);
}
function setFieldInvalid(input, invalid) {
    if (!input) return;
    if (invalid) {
        input.setAttribute('aria-invalid', 'true');
        input.classList?.add('is-invalid');
    } else {
        input.removeAttribute?.('aria-invalid');
        input.classList?.remove('is-invalid');
    }
}

function clearPinLockout() {
    clearTimeout(pinLockoutTimer);
    pinLockoutTimer = null;
    pinLockoutRemaining = 0;
}
function renderPinLockoutState() {
    const button = $('#confirm-profile-transition');
    const errorEl = $('#profile-transition-error');
    if (pinLockoutRemaining > 0) {
        const mins = String(Math.floor(pinLockoutRemaining / 60)).padStart(2, '0');
        const secs = String(pinLockoutRemaining % 60).padStart(2, '0');
        button.disabled = true;
        button.textContent = `Unlock (${pinLockoutRemaining}s)`;
        errorEl.textContent = `Too many incorrect attempts. Try again in ${mins}:${secs}, or ask your household admin for a 4-digit reset code.`;
        setFieldInvalid($('#entry-pin'), true);
        return;
    }
    button.disabled = false;
    button.textContent = profileTransition?.action === 'leave' ? 'Leave profile' : 'Unlock profile';
}
function startPinLockout(seconds) {
    clearPinLockout();
    pinLockoutRemaining = Math.max(1, Math.min(300, Number(seconds) || 60));
    renderPinLockoutState();
    const tick = () => {
        pinLockoutRemaining = Math.max(0, pinLockoutRemaining - 1);
        renderPinLockoutState();
        if (pinLockoutRemaining > 0 && $('#profile-confirmation')?.open) {
            pinLockoutTimer = setTimeout(tick, 1000);
        } else {
            pinLockoutTimer = null;
        }
    };
    pinLockoutTimer = setTimeout(tick, 1000);
}
function resetEntryPinVisibility() {
    const input = $('#entry-pin');
    const toggle = $('#toggle-entry-pin');
    if (input) input.type = 'password';
    if (toggle) {
        toggle.setAttribute('aria-pressed', 'false');
        toggle.setAttribute('aria-label', 'Show PIN');
        toggle.innerHTML = cinemaIcon('eye');
    }
}
async function selectProfile(id) {
    if (!profilesReady || profileBusy) return;
    const profile = profiles.find(item => item.id === id);
    if (!profile) return;
    clearPinLockout();
    resetEntryPinVisibility();
    profileTransition = {action:'enter', id};
    renderProfiles();
    $('#entry-pin').value = '';
    setFieldInvalid($('#entry-pin'), false);
    $('#entry-pin-label').hidden = false;
    if ($('#entry-pin-help')) $('#entry-pin-help').hidden = false;
    if ($('#profile-confirm-avatar')) {
        $('#profile-confirm-avatar').hidden = false;
        $('#profile-confirm-avatar').className = 'confirm-avatar avatar-' + avatarClass(profile);
        $('#profile-confirm-avatar').innerHTML = avatarMarkup(profile);
    }
    if ($('#entry-pin-keypad')) {
        const showKeypad = isTvKeypadMode();
        $('#entry-pin-keypad').hidden = !showKeypad;
        $('#entry-pin-keypad').dataset.tvKeypad = String(showKeypad);
    }
    $('#profile-confirm-title').textContent = `Unlock ${profile.name}’s profile`;
    $('#profile-confirm-description').textContent = 'Enter your 4–12 digit PIN to continue.';
    $('#confirm-profile-transition').textContent = 'Unlock profile';
    $('#confirm-profile-transition').disabled = false;
    $('#profile-transition-error').textContent = '';
    $('#profile-confirmation').showModal();
    $('#entry-pin').focus();
}

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let browseEntrance;
function animateBrowseEntrance(signingIn = false) {
    browseEntrance?.cancel();
    if (reducedMotion.matches) return;
    browseEntrance = $('#browse').animate?.([
        {opacity:signingIn ? 0 : .7, transform:`translateY(${signingIn ? 8 : 4}px)`},
        {opacity:1, transform:'none'},
    ], {duration:signingIn ? 260 : 170, easing:'cubic-bezier(.2,.7,.2,1)'});
}
reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) browseEntrance?.cancel();
});

async function enterProfile(id) {
    const profile = profiles.find(item => item.id === id);
    if (!profile || !profilesReady || profileBusy) return false;
    profileBusy = true;
    renderProfiles();
    try {
        activeProfile = profile;
        write('void.active', id);
        syncWatchlist(id);
        $('#profiles').close();
        $('#profile-error').textContent = '';
        updateProfile();
        render();
        animateBrowseEntrance(true);
        notify(`Watching as ${profile.name}.`);
        if (typeof startPartyInvitationPolling === 'function') startPartyInvitationPolling();
        if (typeof enterPendingWatchParty === 'function') enterPendingWatchParty();
        return true;
    } catch (error) { $('#profile-error').textContent = error.message; return false; }
    finally { profileBusy = false; renderProfiles(); }
}
function requestProfileLeave() {
    if (!profilesReady || profileBusy) return;
    if (!activeProfile) { showProfileChooser(); return; }
    clearPinLockout();
    profileTransition = {action:'leave', id:activeProfile.id};
    $('#profile-confirm-title').textContent = 'Leave ' + activeProfile.name + '’s profile?';
    $('#profile-confirm-description').textContent = 'Return to Who’s watching. Your watchlist and viewing history will stay saved.';
    $('#entry-pin-label').hidden = true;
    if ($('#entry-pin-help')) $('#entry-pin-help').hidden = true;
    if ($('#profile-confirm-avatar')) $('#profile-confirm-avatar').hidden = true;
    setFieldInvalid($('#entry-pin'), false);
    if ($('#entry-pin-keypad')) {
        $('#entry-pin-keypad').hidden = true;
        $('#entry-pin-keypad').dataset.tvKeypad = 'false';
    }
    $('#confirm-profile-transition').textContent = 'Leave profile';
    $('#confirm-profile-transition').disabled = false;
    $('#profile-transition-error').textContent = '';
    $('#profile-confirmation').showModal();
    $('#confirm-profile-transition').focus();
}
function showProfileChooser() {
    resetProfileForm();
    renderProfiles();
    if (!$('#profiles').open) $('#profiles').showModal();
}
async function confirmProfileTransition() {
    if (!profileTransition || profileBusy || pinLockoutRemaining > 0) return;
    const transition = profileTransition;
    $('#confirm-profile-transition').disabled = true;
    $('#confirm-profile-transition').classList?.add('is-loading');
    $('#cancel-profile-transition').disabled = true;
    try {
        if (transition.action === 'enter' || transition.action === 'edit') {
            const login = await profileRequest('/profiles/' + encodeURIComponent(transition.id) + '/login', 'POST', {pin:$('#entry-pin').value});
            $('#entry-pin').value = '';
            if (login.must_change_pin) {
                $('#profile-confirmation').close();
                openPinSettings(transition.id, transition);
                return;
            }
            if (transition.action === 'edit') {
                editProfile(profiles.find(profile => profile.id === transition.id));
                $('#profile-confirmation').close();
                profileTransition = null;
                return;
            }
            if (!await enterProfile(transition.id)) {
                $('#profile-transition-error').textContent = $('#profile-error').textContent || 'Could not open this profile. Please try again.';
                return;
            }
        } else {
            const leavingName = activeProfile?.name;
            if (typeof leaveWatchParty === 'function') await leaveWatchParty(true);
            if (typeof closePlayer === 'function') closePlayer();
            await profileRequest('/profile-logout', 'POST');
            activeProfile = null;
            if (typeof stopPartyInvitationPolling === 'function') stopPartyInvitationPolling();
            write('void.active', null);
            $('#profile-name').textContent = 'Choose profile';
            $('#profile-avatar').textContent = '?';
            updateSaveButtons();
            render();
            showProfileChooser();
            notify(leavingName ? `Signed out of ${leavingName}.` : 'Signed out.');
        }
        profileTransition = null;
        $('#profile-confirmation').close();
    } catch (error) {
        if (error.status === 429) {
            startPinLockout(error.retryAfter || 60);
        } else {
            $('#profile-transition-error').textContent = error.message;
            setFieldInvalid($('#entry-pin'), true);
            $('#entry-pin')?.focus();
        }
    } finally {
        $('#confirm-profile-transition').classList?.remove('is-loading');
        if (pinLockoutRemaining === 0) $('#confirm-profile-transition').disabled = false;
        $('#cancel-profile-transition').disabled = false;
    }
}

function setAvatarChoice(value) {
    const valid = ['violet','moon','star','orbit'].includes(value) ? value : 'violet';
    if ($('#avatar-choice')) $('#avatar-choice').value = valid;
    document.querySelectorAll('input[name="avatar-choice-radio"]').forEach(radio => {
        radio.checked = radio.value === valid;
    });
}
function updateAvatarPreviewInitial() {
    const preview = $('#avatar-preview-initial');
    if (!preview) return;
    const raw = ($('#new-name')?.value || '').trim();
    preview.textContent = raw ? raw.slice(0, 1).toUpperCase() : 'J';
}
function updatePinMatchHint() {
    const hint = $('#pin-match-hint');
    if (!hint || $('#new-pin-fields')?.hidden) return;
    const pin = $('#new-pin')?.value || '';
    const confirm = $('#confirm-new-pin')?.value || '';
    if (!pin && !confirm) {
        hint.textContent = '';
        hint.classList?.remove('is-valid');
        return;
    }
    if (pin.length > 0 && pin.length < 4) {
        hint.textContent = 'Use at least 4 digits.';
        hint.classList?.remove('is-valid');
        return;
    }
    if (confirm && pin !== confirm) {
        hint.textContent = 'PINs do not match.';
        hint.classList?.remove('is-valid');
        return;
    }
    if (pin.length >= 4 && pin === confirm) {
        hint.textContent = 'PINs match.';
        hint.classList?.add('is-valid');
        return;
    }
    hint.textContent = '';
    hint.classList?.remove('is-valid');
}

function editProfile(profile) {
    if (!activeProfile || activeProfile.id !== profile?.id) return;
    const id = profile.id;
    editingProfileId = id;
    $('#new-name').value = profile.name;
    setAvatarChoice(avatarClass(profile));
    updateAvatarPreviewInitial();
    $('#profile-form-label').textContent = 'Edit ' + profile.name;
    $('#save-profile').textContent = 'Save changes';
    $('#cancel-edit').hidden = false;
    $('#profile-form-error').textContent = '';
    $('#new-pin-fields').hidden = true;
    $('#new-pin').required = false;
    $('#confirm-new-pin').required = false;
    if ($('#pin-match-hint')) $('#pin-match-hint').textContent = '';
    $('#profile-editor').showModal();
    $('#new-name').focus();
}

function resetProfileForm() {
    $('#profile-editor').close();
    $('#profile-form-error').textContent = '';
    $('#new-pin-fields').hidden = false;
    $('#new-pin').required = true;
    $('#confirm-new-pin').required = true;
    $('#new-pin').value = '';
    $('#confirm-new-pin').value = '';
    if ($('#pin-match-hint')) $('#pin-match-hint').textContent = '';
    editingProfileId = null;
    $('#new-name').value = '';
    setAvatarChoice('violet');
    updateAvatarPreviewInitial();
    $('#profile-form-label').textContent = 'Create profile';
    $('#save-profile').textContent = 'Create profile';
    $('#cancel-edit').hidden = false;
}

function renderProfiles() {
    const searchInput = $('#profile-search');
    const isDesktop = !window.matchMedia?.('(max-width: 700px)').matches;
    if (isDesktop && searchInput) {
        searchInput.hidden = profiles.length <= 6;
    }
    const filter = (searchInput?.value || '').trim().toLocaleLowerCase();
    const matches = profiles.filter(profile => profile.name.toLocaleLowerCase().includes(filter));
    $('#profile-search-empty').hidden = !filter || matches.length > 0;
    $('#profile-cards').innerHTML = matches.map(profile => {
        const selected = profileTransition?.action === 'enter' && profileTransition?.id === profile.id;
        const status = selected ? `${cinemaIcon('lock')} Enter PIN` : `${cinemaIcon('lock')} PIN protected`;
        return `<button type="button" class="profile-card${selected ? ' is-selected' : ''}" data-profile="${escapeHtml(profile.id)}" ${!profilesReady || profileBusy ? 'disabled' : ''}><span class="avatar avatar-${avatarClass(profile)}" aria-hidden="true">${avatarMarkup(profile)}</span><strong class="profile-card-name">${escapeHtml(profile.name)}</strong><span class="profile-card-status">${status}</span></button>`;
    }).join('');
    $('#profile-cards').querySelectorAll('button').forEach(button => button.addEventListener('click', () => selectProfile(button.dataset.profile)));
    $('#profile-cards').setAttribute('aria-busy', String(profileBusy));
    $('#save-profile').disabled = !profilesReady || profileBusy;
    $('#open-add-profile').disabled = !profilesReady || profileBusy;
    $('#mobile-add-profile').disabled = !profilesReady || profileBusy;
    $('#cancel-edit').disabled = profileBusy;
    $('#profiles-title').textContent = 'Who’s watching?';
    $('#profile-subtitle').textContent = 'Select your profile to resume watching or join a Watch Party.';
}

function updateProfile() {
    if (!activeProfile) return;
    if (typeof loadWatchHistory === 'function') loadWatchHistory(activeProfile.id);
    $('#profile-name').textContent = activeProfile.name;
    $('#profile-avatar').innerHTML = avatarMarkup(activeProfile);
    $('#profile-avatar').className = 'avatar-' + avatarClass(activeProfile);
    $('#switch-profile')?.setAttribute('aria-label', activeProfile.name);
    updateSaveButtons();
}

function updateSaveButtons() {
    document.querySelectorAll('[data-save-title]').forEach(button => {
        const id = button.dataset.saveTitle;
        const isSaved = saved().includes(id);
        button.classList.toggle('is-saved', isSaved);
        if (button.classList.contains('hero-save')) {
            button.innerHTML = isSaved
                ? `${cinemaIcon('check')}<span class="btn-label">In my list</span>`
                : `${cinemaIcon('bookmark')}<span class="btn-label">My list</span>`;
        }
        button.setAttribute('aria-pressed', String(isSaved));
        button.setAttribute('aria-label', (isSaved ? 'Remove from my list: ' : 'Add to my list: ') + (titleIndex.get(id)?.title || 'Title'));
        button.disabled = !profilesReady || watchlistLoads.has(activeProfile?.id) || watchlistErrors.has(activeProfile?.id) || pendingSaves.has(activeProfile?.id + ':' + id);
    });
    if ($('#detail-save') && currentMovie) {
        const isSaved = saved().includes(currentMovie.id);
        $('#detail-save').classList?.toggle('is-saved', isSaved);
        $('#detail-save').setAttribute('aria-pressed', String(isSaved));
        $('#detail-save').disabled = !profilesReady || watchlistLoads.has(activeProfile?.id) || watchlistErrors.has(activeProfile?.id) || pendingSaves.has(activeProfile?.id + ':' + currentMovie.id);
        $('#detail-save').innerHTML = isSaved ? `${cinemaIcon('check')}<span>Remove from my list</span>` : `${cinemaIcon('bookmark')}<span>Add to my list</span>`;
    }
}

async function toggleSave(id) {
    if (!activeProfile || !profilesReady) { if (!$('#profiles').open) $('#profiles').showModal(); return; }
    const profileId = activeProfile.id;
    if (watchlistLoads.has(profileId)) await watchlistLoads.get(profileId);
    if (activeProfile?.id !== profileId) return;
    if (watchlistErrors.has(profileId)) { notify('Your saved list couldn’t sync. Open My list and try again before making changes.'); return; }
    const key = profileId + ':' + id;
    if (pendingSaves.has(key)) return;
    const exists = saved().includes(id);
    pendingSaves.add(key);
    updateSaveButtons();
    try {
        await profileRequest('/profiles/' + encodeURIComponent(profileId) + '/watchlist/' + encodeURIComponent(id), exists ? 'DELETE' : 'PUT', exists ? undefined : titlePayload(titleIndex.get(id)));
        const items = savedLists[profileId] || [];
        savedLists[profileId] = exists ? items.filter(item => item !== id) : [...new Set([...items, id])];
        backupWatchlists();
        render();
        const titleName = titleIndex.get(id)?.title;
        notify(exists ? `Removed${titleName ? ' ' + titleName : ''} from My list` : `Added${titleName ? ' ' + titleName : ''} to My list`, () => {
            if (activeProfile?.id === profileId && saved().includes(id) !== exists) toggleSave(id);
        });
    } catch (error) { notify(error.message); }
    finally { pendingSaves.delete(key); updateSaveButtons(); }
}

function poster(movie, lazy = false) {
    const safeImage = typeof movie.image === 'string' && /^https:\/\/(image\.tmdb\.org|lumiere-a\.akamaihd\.net|upload\.wikimedia\.org|static\.tvmaze\.com)\//.test(movie.image);
    const responsiveImage = safeImage && movie.image.startsWith('https://image.tmdb.org/t/p/w500/')
        ? `srcset="${escapeHtml(movie.image.replace('/w500/','/w185/'))} 185w, ${escapeHtml(movie.image.replace('/w500/','/w342/'))} 342w, ${escapeHtml(movie.image)} 500w" sizes="${lazy ? '(max-width:700px) 44vw, 200px' : '180px'}"`
        : '';
    return safeImage
        ? `<img src="${escapeHtml(movie.image)}" ${responsiveImage} decoding="async" alt="${escapeHtml(movie.title)} poster" ${lazy ? 'loading="lazy"' : ''}>`
        : '<span class="poster-placeholder" role="img" aria-label="No poster available">V<span>THE VOID</span></span>';
}

function bindSaveButtons(container) {
    if (container === $('#catalog')) { updateSaveButtons(); return; }
    container.querySelectorAll('[data-save-title]').forEach(button => button.addEventListener('click', () => toggleSave(button.dataset.saveTitle)));
    updateSaveButtons();
}

function card(movie) {
    const rating = movie.rating && movie.rating !== '—' ? `<span class="rating">${cinemaIcon('star')}${escapeHtml(movie.rating)}</span>` : '';
    const isSaved = saved().includes(movie.id);
    return `<article class="card-shell"><button type="button" class="movie-card" data-movie="${escapeHtml(movie.id)}" aria-label="View ${escapeHtml(movie.title)}"><div class="poster">${poster(movie, true)}${rating}</div><h4>${escapeHtml(movie.title)}</h4><p>${escapeHtml(movie.year)} · ${escapeHtml(movie.genre)}</p></button><button type="button" class="poster-save${isSaved ? ' is-saved' : ''}" data-save-title="${escapeHtml(movie.id)}" aria-label="${isSaved ? 'Remove from my list: ' : 'Add to my list: '}${escapeHtml(movie.title)}" aria-pressed="${isSaved}">${cinemaIcon('bookmark')}</button></article>`;
}

function row(title, items, horizontal = false, explore = null) {
    if (!items.length) return '';
    const posters = `<div class="poster-grid${horizontal ? ' genre-posters' : ''}">${items.map(card).join('')}</div>`;
    const carousel = horizontal ? `<div class="genre-carousel">${posters}<button type="button" class="row-arrow row-arrow-left" data-row-direction="-1" aria-label="Previous ${escapeHtml(title)}" disabled>${cinemaIcon('chevronLeft')}</button><button type="button" class="row-arrow row-arrow-right" data-row-direction="1" aria-label="Next ${escapeHtml(title)}" disabled>${cinemaIcon('chevronRight')}</button></div>` : posters;
    const more = explore ? `<button type="button" class="genre-explore" data-explore-type="${escapeHtml(explore.type)}" data-explore-genre="${escapeHtml(explore.genre)}" data-explore-collection="${escapeHtml(explore.collection || 'popular')}">Explore all ${cinemaIcon('arrowRight')}<span class="sr-only"> ${escapeHtml(title)}</span></button>` : '';
    return `<section class="${horizontal ? 'genre-section' : ''}"><div class="row-heading"><h2>${escapeHtml(title)}</h2><div class="row-summary">${more}</div></div>${carousel}</section>`;
}

function discoverPlan() {
    const filters = [...document.querySelectorAll('[data-genre]')].filter(button => button.dataset.genre !== 'All');
    if (page === 'Discover' && filters.length) {
        return [
            {type:'Movies', genre:'All', collection:'recent', title:'New movie releases'},
            {type:'Series', genre:'All', collection:'recent', title:'New series releases'},
            ...['Horror','Romance'].filter(label => filters.some(button => button.dataset.genre === label))
                .map(label => ({type:'Movies', genre:label})),
        ];
    }
    const seriesSeen = new Set();
    return ['Movies','Series'].filter(type => page === 'Discover' || page === type).flatMap(type => filters.filter(button => {
        if (!(button.dataset.types || '').includes(type)) return false;
        if (type === 'Series') {
            const mapped = ['Sci-Fi','Fantasy','Sci-Fi & Fantasy'].includes(button.dataset.genre) ? 'Sci-Fi & Fantasy'
                : ['Action','Adventure','Action & Adventure'].includes(button.dataset.genre) ? 'Action & Adventure'
                : button.dataset.genre;
            if (seriesSeen.has(mapped)) return false;
            seriesSeen.add(mapped);
        }
        return true;
    }).map(button => {
        if (type === 'Series' && ['Sci-Fi','Fantasy'].includes(button.dataset.genre)) return {type, genre:'Sci-Fi & Fantasy'};
        if (type === 'Series' && ['Action','Adventure'].includes(button.dataset.genre)) return {type, genre:'Action & Adventure'};
        return {type, genre:button.dataset.genre};
    }));
}

async function fetchDiscoverRows(plan, signal, onProgress = () => {}) {
    const rows = plan.map(descriptor => ({...descriptor, items:cachedDiscoverRow(descriptor)?.data.results || [], pending:true, failed:false}));
    onProgress(rows);
    let next = 0;
    async function worker() {
        while (next < plan.length && !signal.aborted) {
            const index = next++;
            const descriptor = plan[index];
            const key = descriptor.type + ':' + descriptor.genre + (descriptor.collection === 'recent' ? ':recent' : '');
            try {
                let cached = cachedDiscoverRow(descriptor);
                let data;
                if (cached?.expires > Date.now() && Array.isArray(cached.data?.results)) {
                    data = cached.data;
                } else {
                    if (index >= 2 && typeof IntersectionObserver !== 'undefined') await waitForCatalogRow(index, signal);
                    if (signal.aborted) return;
                    const params = new URLSearchParams({type:descriptor.type === 'Movies' ? 'movie' : 'tv', genre:descriptor.genre, page:'1'});
                    if (descriptor.collection) params.set('collection', descriptor.collection);
                    const response = await fetch('/catalog?' + params, {headers:{Accept:'application/json'}, signal});
                    if (!response.ok) throw new Error('Genre unavailable');
                    data = await response.json();
                    if (data.source !== 'tmdb' || !Array.isArray(data.results)) throw new Error('Invalid genre response');
                    cached = {expires:Date.now() + 300000, data};
                    discoverCache.set(key, cached);
                    if (typeof sessionStorage !== 'undefined') {
                        try { sessionStorage.setItem('void.genre.' + key, JSON.stringify(cached)); } catch {}
                    }
                }
                rows[index] = {...descriptor, items:data.results, pending:false, failed:false};
            } catch (error) {
                if (signal.aborted) throw error;
                rows[index] = {...descriptor, items:rows[index].items, pending:false, failed:true};
            }
            if (!signal.aborted) onProgress(rows, index);
        }
    }
    await Promise.all(Array.from({length:Math.min(4, plan.length)}, worker));
    if (signal.aborted) throw new Error('Discovery cancelled');
    const unavailable = rows.filter(item => item.failed).map(item => item.type + ':' + item.genre);
    return {
        source: unavailable.length === rows.length && !rows.some(item => item.items.length) ? 'unavailable' : 'tmdb',
        results: [...new Map(rows.flatMap(item => item.items).map(movie => [movie.id, movie])).values()],
        rows, page:1, has_more:false, unavailable,
    };
}

function syncNavCurrent() {
    document.querySelectorAll('[data-page]').forEach(button => {
        const active = button.dataset.page === page;
        button.classList?.toggle('active', active);
        button.setAttribute('aria-current', active ? 'page' : 'false');
    });
}

async function openGenreGallery(type, label, collection = 'popular') {
    page = type;
    genre = label;
    catalogCollection = collection;
    query = '';
    searchPending = false;
    $('#search').value = '';
    updateSearchClearButton();
    closeMoreGenres();
    syncNavCurrent();
    animateBrowseEntrance();
    await loadCatalog(false, true);
    if (page === type && genre === label && !query) {
        $('#browse').scrollIntoView({block:'start', behavior:reducedMotion.matches ? 'instant' : 'smooth'});
    }
}

function renderDiscoverRowMarkup(item, index) {
    const title = item.title || item.genre + (item.type === 'Movies' ? ' movies' : ' series');
    if (item.items.length) {
        return `<div data-row-index="${index}"${item.pending ? ` data-pending-row="${index}"` : ''}>${row(title, page === 'Discover' ? item.items.slice(0, 8) : item.items, true, item)}</div>`;
    }
    if (item.pending) {
        return `<section class="genre-section" data-row-index="${index}" data-pending-row="${index}"><div class="row-heading"><h2>${escapeHtml(title)}</h2></div><div class="poster-grid genre-posters" role="status" aria-label="Loading titles">${'<div class="poster skeleton-poster" aria-hidden="true"></div>'.repeat(6)}</div></section>`;
    }
    if (!item.failed) return `<div data-row-index="${index}" hidden></div>`;
    return `<section class="genre-section" data-row-index="${index}"><div class="row-heading"><h2>${escapeHtml(title)}</h2><button type="button" class="genre-explore" data-explore-type="${escapeHtml(item.type)}" data-explore-genre="${escapeHtml(item.genre)}" data-explore-collection="${escapeHtml(item.collection || 'popular')}">Try this genre ${cinemaIcon('arrowRight')}</button></div><p class="history-empty">This genre is temporarily unavailable.</p></section>`;
}

function renderDiscoverRows() {
    return discoverRows.map((item, index) => renderDiscoverRowMarkup(item, index)).join('');
}

function updateRowArrows(carousel) {
    const track = carousel.querySelector('.genre-posters');
    if (!track) return;
    const prev = carousel.querySelector('[data-row-direction="-1"]');
    const next = carousel.querySelector('[data-row-direction="1"]');
    if (prev) prev.disabled = track.scrollLeft <= 2;
    if (next) next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;
}
function initializeRowArrows(scope = $('#catalog')) {
    scope.querySelectorAll('.genre-carousel').forEach(carousel => {
        const track = carousel.querySelector('.genre-posters');
        if (!track) return;
        if (!track.dataset.arrowBound) {
            track.dataset.arrowBound = '1';
            track.addEventListener('scroll', () => updateRowArrows(carousel), {passive:true});
        }
        updateRowArrows(carousel);
    });
}
window.addEventListener('resize', () => $('#catalog').querySelectorAll('.genre-carousel').forEach(updateRowArrows));

function genreRows(items) {
    const priority = ['Horror','Romance','Sci-Fi','Fantasy','Sci-Fi & Fantasy','Action','Adventure','Action & Adventure','Comedy','Animation','Drama','Thriller','Crime','Mystery','Family','Documentary'];
    const rows = [];
    for (const type of ['Movies','Series']) {
        const groups = new Map();
        for (const movie of items.filter(item => item.type === type)) {
            let labels = movie.genres?.length ? movie.genres : movie.genre && !['Movie','Series'].includes(movie.genre) ? [movie.genre] : ['Other'];
            if (genre !== 'All') {
                const selected = type === 'Series' && ['Sci-Fi','Fantasy'].includes(genre) ? 'Sci-Fi & Fantasy'
                    : type === 'Series' && ['Action','Adventure'].includes(genre) ? 'Action & Adventure' : genre;
                labels = labels.filter(label => label === selected);
            }
            for (const label of new Set(labels)) {
                if (!groups.has(label)) groups.set(label, []);
                groups.get(label).push(movie);
            }
        }
        const rank = label => priority.includes(label) ? priority.indexOf(label) : priority.length;
        [...groups.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)).forEach(label => {
            rows.push(row(label + (type === 'Movies' ? ' movies' : ' series'), groups.get(label), !catalogGallery));
        });
    }
    return rows.join('');
}

function closeMoreGenres() {
    const panel = $('#more-genres-panel');
    const toggle = $('#more-genres-toggle');
    if (panel) panel.hidden = true;
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
}

function updateGenreFilters() {
    let reset = false;
    let activeExtraLabel = null;
    let visibleExtras = 0;
    document.querySelectorAll('[data-genre]').forEach(button => {
        const available = !((page === 'Movies' || page === 'Series') && !(button.dataset.types || '').includes(page));
        button.hidden = !available;
        if (button.hidden && button.dataset.genre === genre) reset = true;
        if (button.dataset.extraGenre && available) visibleExtras++;
    });
    if (reset) genre = 'All';
    document.querySelectorAll('[data-genre]').forEach(button => {
        const isActive = button.dataset.genre === genre;
        button.classList?.toggle('active', isActive);
        button.setAttribute('aria-pressed', String(isActive));
        if (isActive && button.dataset.extraGenre) activeExtraLabel = button.dataset.genre;
    });
    const moreToggle = $('#more-genres-toggle');
    const moreLabel = $('#more-genres-label');
    if (moreToggle) {
        moreToggle.hidden = visibleExtras === 0;
        moreToggle.classList?.toggle('active', Boolean(activeExtraLabel));
        if (moreLabel) moreLabel.textContent = activeExtraLabel ? `More: ${activeExtraLabel}` : 'More genres';
    }
}

function handleImageErrors(container) {
    container.querySelectorAll('img').forEach(image => {
        if (image.dataset.errBound) return;
        image.dataset.errBound = '1';
        image.addEventListener('error', () => {
            image.outerHTML = '<span class="poster-placeholder" role="img" aria-label="Poster unavailable">V<span>THE VOID</span></span>';
        }, {once:true});
    });
}

const renderedMarkup = new WeakMap();
function replaceChangedMarkup(container, markup) {
    if (renderedMarkup.get(container) === markup) return false;
    container.innerHTML = markup;
    renderedMarkup.set(container, markup);
    return true;
}

function updateHeaderSurface() {
    const header = $('header');
    if (!header) return;
    const heroVisible = !$('.hero')?.hidden;
    const scrolled = !heroVisible || (window.scrollY || 0) > 24;
    header.classList?.toggle('is-scrolled', scrolled);
    header.dataset.surface = scrolled ? 'translucent' : 'transparent';
}

function updateSearchClearButton() {
    const input = $('#search');
    const clearBtn = $('#search-clear');
    const hasValue = Boolean(input?.value);
    if (clearBtn) clearBtn.hidden = !hasValue;
    $('.search')?.classList?.toggle('has-value', hasValue);
}

function renderEmptyState() {
    if (page === 'My list' && watchlistLoads.has(activeProfile?.id)) {
        return '<div class="empty-state"><p>Loading your saved titles…</p></div>';
    }
    if (loading || searchPending) {
        const label = query ? `Searching catalog for “${escapeHtml(query)}”…` : 'Finding your next story…';
        return `<div class="search-loading" role="status"><p class="history-empty">${label}</p><div class="poster-grid">${'<div class="poster skeleton-poster" aria-hidden="true"></div>'.repeat(6)}</div></div>`;
    }
    if (page === 'My list') {
        if (watchlistErrors.has(activeProfile?.id)) {
            return '<div class="empty-state"><h2>Couldn’t sync My list</h2><p>Your saved list couldn’t sync right now. Please try again.</p></div>';
        }
        return `<div class="empty-state"><span class="empty-state-icon" aria-hidden="true">${cinemaIcon('bookmark')}</span><h2>Your list is empty</h2><p>${query || genre !== 'All' ? 'No saved titles match your current search or genre filter.' : 'Save movies and series as you browse to keep them ready for movie night.'}</p><div class="empty-actions">${query || genre !== 'All' ? '<button type="button" class="primary" data-empty-clear="1">Clear search &amp; filters</button>' : ''}<button type="button" class="${query || genre !== 'All' ? 'secondary' : 'primary'}" data-empty-discover="1">Browse Discover</button></div></div>`;
    }
    if (hasMore) {
        return '<div class="empty-state"><h2>No matches on this page</h2><p>Explore more titles below or try another filter.</p></div>';
    }
    if (requestFailed || unavailableSources.length) {
        return '<div class="empty-state"><h2>Search is incomplete</h2><p>The catalog could not be reached. Please try again.</p></div>';
    }
    const heading = query
        ? `No titles match “${escapeHtml(query)}”${genre !== 'All' ? ` in ${escapeHtml(genre)}` : ''}`
        : `No ${escapeHtml(genre)} titles found`;
    return `<div class="empty-state"><span class="empty-state-icon" aria-hidden="true">${cinemaIcon('search')}</span><h2>${heading}</h2><p>Try clearing the genre filter, checking spelling, or browsing popular releases.</p><div class="empty-actions"><button type="button" class="primary" data-empty-clear="1">Clear search &amp; filters</button><button type="button" class="secondary" data-empty-discover="1">Browse Discover</button></div></div>`;
}

function render(patchedRowIndex = null) {
    if (typeof renderWatchHistory === 'function') renderWatchHistory();
    if (typeof renderLivePartiesStrip === 'function') renderLivePartiesStrip();
    const local = page === 'My list' || catalogMode !== 'tmdb';
    let filtered = page === 'My list' ? saved().map(id => titleIndex.get(id)).filter(Boolean) : catalog;
    if (local) {
        filtered = filtered.filter(movie => (genre === 'All' || (movie.genres?.length ? movie.genres : [movie.genre]).includes(genre)
            || (movie.type === 'Series' && ['Sci-Fi','Fantasy'].includes(genre) && movie.genres?.includes('Sci-Fi & Fantasy'))
            || (movie.type === 'Series' && ['Action','Adventure'].includes(genre) && movie.genres?.includes('Action & Adventure')))
            && movie.title.toLowerCase().includes(query.toLowerCase())
            && (page === 'Discover' || page === 'My list' || movie.type === page));
    }
    const filteredDiscover = page === 'Discover' && genre !== 'All' && !query;
    const showHero = page === 'Discover' && genre === 'All' && !query;
    $('.hero').hidden = !showHero;
    if (typeof refreshReleaseRotation === 'function') refreshReleaseRotation();
    $('#browse').style.paddingTop = showHero ? '0' : 'var(--header-offset, 80px)';
    updateHeaderSurface();
    $('.discovery-heading').hidden = showHero;
    if ($('#clear-genre-filter')) $('#clear-genre-filter').hidden = !(genre !== 'All' && !query);
    $('.catalog-status').hidden = showHero && !requestFailed && !unavailableSources.length;
    $('#section-title').textContent = query
        ? (page === 'My list' ? `My list — “${query}”` : `Results for “${query}”`)
        : filteredDiscover
            ? `${genre} — Movies & Series`
            : page === 'My list'
                ? 'My list'
                : page === 'Discover'
                    ? 'Find your kind of story.'
                    : genre !== 'All'
                        ? `${genre} ${page.toLowerCase()}`
                        : page;

    const catalogElement = $('#catalog');
    const usingDiscoverRows = page !== 'My list' && genre === 'All' && !query && Boolean(discoverRows);
    if (usingDiscoverRows && patchedRowIndex !== null && catalogElement.querySelector) {
        const existingRow = catalogElement.querySelector(`[data-row-index="${patchedRowIndex}"]`);
        if (existingRow) {
            const tempHtml = renderDiscoverRowMarkup(discoverRows[patchedRowIndex], patchedRowIndex);
            existingRow.outerHTML = tempHtml;
            renderedMarkup.delete(catalogElement);
            const updatedRow = catalogElement.querySelector(`[data-row-index="${patchedRowIndex}"]`) || catalogElement;
            initializeRowArrows(updatedRow);
            handleImageErrors(updatedRow);
            updateSaveButtons();
            observeCatalogRows();
            updateCatalogStatusUI();
            return;
        }
    }

    const rowPositions = [...catalogElement.querySelectorAll('.genre-posters')].map(track => track.scrollLeft);
    const markup = usingDiscoverRows
        ? renderDiscoverRows()
        : filtered.length && !searchPending
            ? (page !== 'My list' && !query
                ? catalogCollection === 'recent'
                    ? row(page === 'Movies' ? 'New movie releases' : 'New series releases', filtered)
                    : genreRows(filtered)
                : row(page === 'My list' ? 'Saved for later' : 'Search results', filtered))
            : renderEmptyState();

    if (replaceChangedMarkup(catalogElement, markup)) {
        catalogElement.querySelectorAll('.genre-posters').forEach((track, index) => { track.scrollLeft = rowPositions[index] || 0; });
        initializeRowArrows(catalogElement);
        handleImageErrors(catalogElement);
        updateSaveButtons();
    } else {
        updateSaveButtons();
    }
    observeCatalogRows();
    updateCatalogStatusUI();
}

function updateCatalogStatusUI() {
    $('#catalog').setAttribute('aria-busy', String((loading || searchPending) && !catalog.length));
    $('#load-more').hidden = page === 'My list' || !hasMore || searchPending;
    $('#load-more').disabled = loading;
    if ($('#load-more-label')) $('#load-more-label').textContent = loading ? 'Loading…' : 'Explore more titles';
    else $('#load-more').textContent = loading ? 'Loading…' : 'Explore more titles';
    $('#catalog-retry').hidden = page === 'My list' ? !watchlistErrors.has(activeProfile?.id) : !requestFailed && !unavailableSources.length;
    $('#catalog-status').textContent = page === 'My list'
        ? watchlistLoads.has(activeProfile?.id) ? 'Syncing your saved list…' : watchlistErrors.has(activeProfile?.id) ? 'Your saved list couldn’t sync. Please try again.' : 'Saved to your profile.'
        : (loading || searchPending) ? (catalog.length ? 'More genres load as you browse.' : 'Searching catalog…')
        : requestFailed ? (catalogMode === 'tmdb' ? 'Couldn’t load more titles. Your current collection is still here.' : 'TMDB is temporarily unavailable. Please try again.')
        : catalogMode === 'tmdb' ? (unavailableSources.length ? 'Part of the catalog is unavailable. Available titles are shown below.' : '')
        : '';
}

async function loadCatalog(append = false, gallery = false) {
    catalogGallery = append || gallery;
    discoverRows = null;
    updateGenreFilters();
    const version = ++requestVersion;
    requestController?.abort();
    catalogObserver?.disconnect();
    clearTimeout(searchTimer);
    searchPending = false;
    loading = false;
    if (page === 'My list') { render(); return; }
    requestController = new AbortController();
    const requestedPage = append ? catalogPage + 1 : 1;
    loading = true;
    requestFailed = false;
    if (!append && catalogMode === 'tmdb') { catalog = []; hasMore = false; }
    const params = new URLSearchParams({type: page === 'Movies' ? 'movie' : page === 'Series' ? 'tv' : 'all', genre, q:query, page:String(requestedPage), collection:catalogCollection});
    try {
        const plan = page !== 'My list' && genre === 'All' && !query && !append && !gallery && catalogCollection === 'popular' ? discoverPlan() : [];
        let data;
        if (plan.length) {
            data = await fetchDiscoverRows(plan, requestController.signal, (rows, patchedIndex = null) => {
                if (version !== requestVersion) return;
                discoverRows = rows.slice();
                catalog = [...new Map(rows.flatMap(item => item.items).map(movie => [movie.id, movie])).values()];
                catalog.forEach(movie => titleIndex.set(movie.id, movie));
                catalogMode = 'tmdb';
                unavailableSources = rows.filter(item => item.failed).map(item => item.type + ':' + item.genre);
                render(patchedIndex);
            });
        } else {
            const key = params.toString();
            const cached = params.get('q') ? searchCache.get(key) : null;
            if (cached?.expires > Date.now()) {
                data = cached.data;
            } else {
                render();
                const response = await fetch('/catalog?' + params, {headers:{Accept:'application/json'}, signal:requestController.signal});
                if (!response.ok) throw new Error('Catalog unavailable');
                data = await response.json();
                if (params.get('q') && data.source === 'tmdb' && Array.isArray(data.results) && !data.unavailable?.length) {
                    if (searchCache.size >= 40) searchCache.delete(searchCache.keys().next().value);
                    searchCache.set(key, {expires:Date.now() + 300000, data});
                }
            }
        }
        if (version !== requestVersion) return;
        if (data.source !== 'tmdb' || !Array.isArray(data.results)) throw new Error('Invalid response');
        catalogMode = 'tmdb';
        discoverRows = data.rows || null;
        unavailableSources = data.unavailable || [];
        data.results.forEach(movie => titleIndex.set(movie.id, movie));
        catalog = [...new Map([...(append ? catalog : []), ...data.results].map(movie => [movie.id, movie])).values()];
        catalogPage = data.page;
        hasMore = data.has_more;
    } catch (error) {
        if (version !== requestVersion || error.name === 'AbortError') return;
        requestFailed = true;
        if (!append) { catalogMode = 'unavailable'; catalog = []; hasMore = false; }
    } finally {
        if (version === requestVersion) { loading = false; render(); }
    }
}

function isAnimeTitle(movie) {
    return movie?.genre === 'Anime' || movie?.genres?.includes('Anime');
}
function playbackCredit(movie) {
    return 'Backup player available if the primary stream stalls.';
}
function sourceCredit(movie) {
    const url = movie.source_url;
    if (typeof url !== 'string' || !/^https:\/\/(en\.wikipedia\.org\/wiki\/|www\.tvmaze\.com\/shows\/|www\.themoviedb\.org\/(movie|tv)\/)[^\s]+$/.test(url)) return '';
    const label = url.startsWith('https://en.wikipedia.org/') ? 'Wikipedia · adapted synopsis' : url.startsWith('https://www.themoviedb.org/') ? 'TMDB · title information' : 'TVmaze · adapted metadata';
    return `<p class="playback-note"><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${label}</a></p>`;
}

function showDetails(id) {
    currentMovie = titleIndex.get(id);
    if (!currentMovie) return;
    const playerConnection = $('#player-connection');
    if (playerConnection) playerConnection.rel = 'preconnect';
    const movie = currentMovie;
    const backdrop = typeof movie.backdrop === 'string' && /^https:\/\/image\.tmdb\.org\//.test(movie.backdrop) ? movie.backdrop : null;
    const genresMeta = (movie.genres || [movie.genre]).filter(Boolean).slice(0, 3).join(', ');
    $('#detail-content').innerHTML = `<div class="detail-band">${backdrop ? `<img src="${escapeHtml(backdrop)}" alt="">` : poster(movie)}</div><div class="detail-layout"><div class="detail-poster">${poster(movie)}</div><div class="detail-info"><h2 id="detail-title">${escapeHtml(movie.title)}</h2><div class="metadata">${movie.rating && movie.rating !== '—' ? `<span class="rating-inline tabular-nums">${cinemaIcon('star')}${escapeHtml(movie.rating)} TMDB</span><span aria-hidden="true">·</span>` : ''}<span>${escapeHtml(movie.release_date ? String(movie.release_date).slice(0, 4) : movie.year)}</span><span aria-hidden="true">·</span><span>${movie.type === 'Series' ? 'Series' : 'Movie'}</span>${genresMeta ? `<span aria-hidden="true">·</span><span>${escapeHtml(genresMeta)}</span>` : ''}</div><p class="detail-overview">${escapeHtml(movie.description)}</p><div class="detail-actions"><button type="button" class="primary" id="detail-watch">${cinemaIcon('play')}<span>Watch now</span></button><button type="button" class="secondary" id="detail-party">${cinemaIcon('plus')}<span>Watch party</span></button><button type="button" class="secondary" id="detail-save"></button></div></div></div><div class="detail-footer">${sourceCredit(movie)}<p class="playback-note">Metadata by TMDB · ${playbackCredit(movie)} Availability and ads are controlled by the external provider.</p></div>`;
    $('#detail-save').addEventListener('click', () => toggleSave(id));
    $('#detail-watch').addEventListener('click', () => openPlayer(id));
    $('#detail-party').addEventListener('click', () => typeof openAndStartWatchParty === 'function' ? openAndStartWatchParty(id) : openPlayer(id));
    handleImageErrors($('#detail-content'));
    updateSaveButtons();
    $('#details').showModal();
}

/* Delegated Catalog Interactions (No per-card listener rebuilds) */
$('#catalog').addEventListener('click', event => {
    const saveBtn = event.target?.closest?.('[data-save-title]');
    if (saveBtn) { toggleSave(saveBtn.dataset.saveTitle); return; }
    const movieBtn = event.target?.closest?.('[data-movie]');
    if (movieBtn) { showDetails(movieBtn.dataset.movie); return; }
    const exploreBtn = event.target?.closest?.('[data-explore-genre]');
    if (exploreBtn) { openGenreGallery(exploreBtn.dataset.exploreType, exploreBtn.dataset.exploreGenre, exploreBtn.dataset.exploreCollection); return; }
    const arrowBtn = event.target?.closest?.('[data-row-direction]');
    if (arrowBtn && !arrowBtn.disabled) {
        const track = arrowBtn.closest?.('.genre-carousel')?.querySelector?.('.genre-posters');
        if (track) track.scrollBy({left: Number(arrowBtn.dataset.rowDirection) * track.clientWidth, behavior: reducedMotion.matches ? 'instant' : 'smooth'});
        return;
    }
    if (event.target?.closest?.('[data-empty-clear]')) {
        query = '';
        genre = 'All';
        catalogCollection = 'popular';
        searchPending = false;
        if ($('#search')) $('#search').value = '';
        updateSearchClearButton();
        closeMoreGenres();
        loadCatalog();
        return;
    }
    if (event.target?.closest?.('[data-empty-discover]')) {
        page = 'Discover';
        genre = 'All';
        query = '';
        catalogCollection = 'popular';
        searchPending = false;
        if ($('#search')) $('#search').value = '';
        updateSearchClearButton();
        closeMoreGenres();
        syncNavCurrent();
        loadCatalog();
    }
});

for (const field of [$('#new-pin'), $('#confirm-new-pin')]) {
    field.addEventListener('beforeinput', event => {
        if (event.data && /\D/.test(event.data)) event.preventDefault();
    });
    field.addEventListener('input', () => {
        if (/\D/.test(field.value)) field.value = field.value.replace(/\D/g, '');
        setFieldInvalid(field, false);
        updatePinMatchHint();
    });
}
$('#new-name')?.addEventListener('input', () => { setFieldInvalid($('#new-name'), false); updateAvatarPreviewInitial(); });
document.querySelectorAll('input[name="avatar-choice-radio"]').forEach(radio => {
    radio.addEventListener('change', () => { if (radio.checked) setAvatarChoice(radio.value); });
});

$('#add-profile').addEventListener('submit', async event => {
    event.preventDefault();
    const name = $('#new-name').value.trim();
    if (!name || !profilesReady || profileBusy) return;
    if (!editingProfileId && $('#new-pin').value !== $('#confirm-new-pin').value) {
        $('#profile-form-error').textContent = 'PINs do not match.';
        setFieldInvalid($('#confirm-new-pin'), true);
        return;
    }
    setFieldInvalid($('#new-name'), false);
    setFieldInvalid($('#new-pin'), false);
    setFieldInvalid($('#confirm-new-pin'), false);
    const wasEditing = Boolean(editingProfileId);
    const id = editingProfileId || crypto.randomUUID();
    profileBusy = true;
    $('#profile-form-error').textContent = '';
    renderProfiles();
    try {
        const result = await profileRequest('/profiles/' + encodeURIComponent(id), 'PUT', {
            name, avatar:$('#avatar-choice').value,
            ...(editingProfileId ? {} : {pin:$('#new-pin').value, pin_confirmation:$('#confirm-new-pin').value}),
        });
        const index = profiles.findIndex(profile => profile.id === id);
        if (index >= 0) profiles[index] = result.profile;
        else profiles.push(result.profile);
        if (activeProfile?.id === id) { activeProfile = result.profile; updateProfile(); }
        write('void.profiles', profiles);
        resetProfileForm();
        $('#profile-error').textContent = '';
        notify(wasEditing ? 'Profile updated.' : `Profile “${result.profile.name}” created.`);
    } catch (error) {
        $('#profile-form-error').textContent = error.message;
        if (/name/i.test(error.message)) setFieldInvalid($('#new-name'), true);
        else if (/pin/i.test(error.message)) { setFieldInvalid($('#new-pin'), true); setFieldInvalid($('#confirm-new-pin'), true); }
    }
    finally { profileBusy = false; renderProfiles(); }
});
$('#open-add-profile').addEventListener('click', () => {
    if (!profilesReady || profileBusy) return;
    resetProfileForm();
    $('#profile-editor').showModal();
    $('#new-name').focus();
});
$('#mobile-add-profile').addEventListener('click', () => $('#open-add-profile').click());

function setProfileSearch(open) {
    const input = $('#profile-search');
    const isDesktop = !window.matchMedia?.('(max-width: 700px)').matches;
    input.hidden = isDesktop ? profiles.length <= 6 : !open;
    $('#toggle-profile-search').setAttribute('aria-expanded', String(open));
    if (open) input.focus();
    else {
        input.value = '';
        renderProfiles();
    }
}
$('#toggle-profile-search').addEventListener('click', () => setProfileSearch($('#profile-search').hidden));
$('#profile-search').addEventListener('input', renderProfiles);
$('#profiles').addEventListener('close', () => setProfileSearch(false));
window.matchMedia('(max-width: 700px)').addEventListener('change', event => {
    if (!event.matches) setProfileSearch(false);
});
$('#profile-editor').addEventListener('cancel', event => { event.preventDefault(); if (!profileBusy) resetProfileForm(); });
$('#cancel-edit').addEventListener('click', () => { if (!profileBusy) resetProfileForm(); });
$('#retry-profiles').addEventListener('click', loadProfiles);
$('#profiles').addEventListener('cancel', event => { if (!activeProfile) event.preventDefault(); });

$('#entry-pin')?.addEventListener('input', () => {
    setFieldInvalid($('#entry-pin'), false);
    if (pinLockoutRemaining === 0 && $('#profile-transition-error')) $('#profile-transition-error').textContent = '';
});
$('#profile-confirm-form')?.addEventListener('submit', event => {
    event.preventDefault();
    confirmProfileTransition();
});
$('#toggle-entry-pin')?.addEventListener('click', () => {
    const input = $('#entry-pin');
    const toggle = $('#toggle-entry-pin');
    if (!input || !toggle) return;
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    toggle.setAttribute('aria-pressed', String(!showing));
    toggle.setAttribute('aria-label', showing ? 'Show PIN' : 'Hide PIN');
    toggle.innerHTML = cinemaIcon(showing ? 'eye' : 'eyeOff');
});
$('#cancel-profile-transition').addEventListener('click', () => {
    if (!profileBusy) {
        clearPinLockout();
        profileTransition = null;
        $('#profile-confirmation').close();
        renderProfiles();
    }
});
$('#profile-confirmation').addEventListener('cancel', event => {
    if (profileBusy) event.preventDefault();
    else { clearPinLockout(); profileTransition = null; renderProfiles(); }
});
$('#entry-pin-keypad')?.querySelectorAll('[data-entry-digit]').forEach(button => button.addEventListener('click', () => {
    if (!profileBusy && $('#entry-pin').value.length < 12) $('#entry-pin').value += button.dataset.entryDigit;
}));
$('#entry-pin-clear')?.addEventListener('click', () => { if (!profileBusy) $('#entry-pin').value = ''; });
$('#entry-pin-backspace')?.addEventListener('click', () => { if (!profileBusy) $('#entry-pin').value = $('#entry-pin').value.slice(0, -1); });

$('.close').addEventListener('click', () => $('#details').close());
$('#details').addEventListener('click', event => {
    if (event.target !== $('#details')) return;
    const rect = $('#details').getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) $('#details').close();
});
document.querySelectorAll('a.brand[href="/"]').forEach(link => link.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (!activeProfile) return;
    $('[data-page="Discover"]').click();
    window.scrollTo({top:0, behavior:'instant'});
}));

document.querySelectorAll('[data-page]').forEach(button => button.addEventListener('click', () => {
    const targetPage = button.dataset.page;
    if (page === targetPage && genre === 'All' && !query && !catalogGallery) {
        if (targetPage === 'My list' && activeProfile) syncWatchlist(activeProfile.id);
        return;
    }
    page = targetPage;
    catalogCollection = 'popular';
    closeMoreGenres();
    if (page === 'Discover' || page === 'My list') {
        genre = 'All';
        query = '';
        searchPending = false;
        $('#search').value = '';
        updateSearchClearButton();
    }
    syncNavCurrent();
    animateBrowseEntrance();
    if (page === 'My list' && activeProfile) syncWatchlist(activeProfile.id);
    loadCatalog();
}));

document.querySelectorAll('[data-genre]').forEach(button => button.addEventListener('click', () => {
    if (genre !== button.dataset.genre) animateBrowseEntrance();
    genre = button.dataset.genre;
    catalogCollection = 'popular';
    closeMoreGenres();
    updateGenreFilters();
    loadCatalog();
    if ((window.scrollY || 0) > 80) window.scrollTo?.({top: 0, behavior: reducedMotion.matches ? 'instant' : 'smooth'});
}));

$('#clear-genre-filter')?.addEventListener('click', () => {
    genre = 'All';
    catalogCollection = 'popular';
    closeMoreGenres();
    updateGenreFilters();
    animateBrowseEntrance();
    loadCatalog();
    if ((window.scrollY || 0) > 80) window.scrollTo?.({top: 0, behavior: reducedMotion.matches ? 'instant' : 'smooth'});
});

function positionMoreGenresPanel() {
    const panel = $('#more-genres-panel');
    if (!panel || panel.hidden || !panel.style) return;
    panel.classList?.remove('align-left');
    panel.style.left = '';
    panel.style.right = '';
    if ((window.innerWidth || 0) <= 700 || typeof panel.getBoundingClientRect !== 'function') return;
    const pad = 16;
    const vw = window.innerWidth;
    let rect = panel.getBoundingClientRect();
    if (rect.left < pad) {
        panel.classList?.add('align-left');
        rect = panel.getBoundingClientRect();
        if (rect.right > vw - pad) {
            const shift = rect.right - (vw - pad);
            panel.style.left = `${Math.round(-shift)}px`;
        }
    }
}

$('#more-genres-toggle')?.addEventListener('click', () => {
    const panel = $('#more-genres-panel');
    if (!panel) return;
    const opening = panel.hidden;
    panel.hidden = !opening;
    $('#more-genres-toggle').setAttribute('aria-expanded', String(opening));
    if (opening) positionMoreGenresPanel();
});
window.addEventListener?.('resize', () => {
    if (!$('#more-genres-panel')?.hidden) positionMoreGenresPanel();
});
$('#more-genres-close')?.addEventListener('click', closeMoreGenres);
document.addEventListener('click', event => {
    const wrap = $('.more-genres-wrap');
    if (wrap && !$('#more-genres-panel')?.hidden && !wrap.contains(event.target)) closeMoreGenres();
});

$('#search').addEventListener('input', event => {
    query = event.target.value.trim();
    catalogCollection = 'popular';
    updateSearchClearButton();
    clearTimeout(searchTimer);
    requestVersion++;
    requestController?.abort();
    loading = false;
    if (page === 'My list') { searchPending = false; render(); return; }
    catalog = [];
    hasMore = false;
    searchPending = true;
    render();
    searchTimer = setTimeout(() => loadCatalog(), 250);
});

$('#search-clear')?.addEventListener('click', () => {
    $('#search').value = '';
    query = '';
    searchPending = false;
    updateSearchClearButton();
    clearTimeout(searchTimer);
    requestVersion++;
    requestController?.abort();
    loadCatalog();
    $('#search').focus();
});

$('#search')?.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if ($('#search').value) {
        $('#search').value = '';
        query = '';
        searchPending = false;
        updateSearchClearButton();
        clearTimeout(searchTimer);
        requestVersion++;
        requestController?.abort();
        loadCatalog();
    } else {
        $('#search').blur();
    }
});

/* Scoped Keyboard Navigation — Never Hijacks Desktop ArrowUp/ArrowDown Scroll or Form Inputs */
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !$('#more-genres-panel')?.hidden) {
        closeMoreGenres();
        $('#more-genres-toggle')?.focus();
        return;
    }
    if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const tag = document.activeElement?.tagName;
        if (['INPUT','TEXTAREA','SELECT'].includes(tag) || ['#profiles','#details','#player','#superadmin','#profile-confirmation','#profile-editor'].some(sel => $(sel)?.open)) return;
        event.preventDefault();
        $('#search')?.focus();
        return;
    }
    if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    const active = document.activeElement;
    if (active && ['INPUT','TEXTAREA','SELECT'].includes(active.tagName)) return;

    const tvMode = Boolean(window.matchMedia?.('(pointer: none)').matches);
    const horizontalGroup = active?.closest?.('.browse-nav, .filters, .profile-cards-stage, .hero-buttons, .party-actions, .party-quick-chips, .mobile-player-tabs');
    if (horizontalGroup && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        const items = Array.from(horizontalGroup.querySelectorAll('button:not([disabled]), a[href]'))
            .filter(el => !el.hidden && !el.closest?.('[hidden]') && (typeof el.offsetParent === 'undefined' || el.offsetParent !== null));
        const idx = items.indexOf(active);
        if (idx !== -1) {
            const next = items[idx + (event.key === 'ArrowRight' ? 1 : -1)];
            if (next) {
                event.preventDefault();
                next.focus();
                next.scrollIntoView?.({block:'nearest', inline:'center', behavior:reducedMotion.matches ? 'instant' : 'smooth'});
            }
        }
        return;
    }
    if (!tvMode) return;

    const dialogIds = ['#pin-settings','#admin-reset','#admin-pin-settings','#party-leave-confirm','#profile-confirmation','#profile-editor','#superadmin','#player','#details','#profiles'];
    const openDialog = dialogIds.map(id => $(id)).find(dlg => dlg?.open);
    const scope = openDialog || document;
    const candidates = Array.from(scope.querySelectorAll?.('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled])') || [])
        .filter(el => !el.hidden && !el.closest?.('[hidden]') && (typeof el.offsetParent === 'undefined' || el.offsetParent !== null));
    if (!candidates.length) return;
    const currentIndex = candidates.indexOf(active);
    if (currentIndex === -1) {
        event.preventDefault();
        candidates[0].focus();
        return;
    }
    if (typeof active?.getBoundingClientRect === 'function') {
        const rect = active.getBoundingClientRect();
        const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
        let best = null, bestScore = Infinity;
        for (const el of candidates) {
            if (el === active) continue;
            const r = el.getBoundingClientRect?.();
            if (!r || (r.width === 0 && r.height === 0)) continue;
            const tx = r.left + r.width / 2, ty = r.top + r.height / 2;
            const dx = tx - cx, dy = ty - cy;
            const valid = event.key === 'ArrowRight' ? dx > 6 && Math.abs(dy) < Math.max(rect.height, dx * 1.2)
                : event.key === 'ArrowLeft' ? dx < -6 && Math.abs(dy) < Math.max(rect.height, -dx * 1.2)
                : event.key === 'ArrowDown' ? dy > 6
                : dy < -6;
            if (!valid) continue;
            const primary = (event.key === 'ArrowLeft' || event.key === 'ArrowRight') ? Math.abs(dx) : Math.abs(dy);
            const secondary = (event.key === 'ArrowLeft' || event.key === 'ArrowRight') ? Math.abs(dy) : Math.abs(dx);
            const score = primary + secondary * 2.5;
            if (score < bestScore) { bestScore = score; best = el; }
        }
        if (best) {
            event.preventDefault();
            best.focus();
            best.scrollIntoView?.({block:'nearest', inline:'center', behavior:reducedMotion.matches ? 'instant' : 'smooth'});
            return;
        }
    }
    const delta = (event.key === 'ArrowRight' || event.key === 'ArrowDown') ? 1 : -1;
    const fallback = candidates[currentIndex + delta];
    if (fallback) {
        event.preventDefault();
        fallback.focus();
        fallback.scrollIntoView?.({block:'nearest', inline:'center', behavior:reducedMotion.matches ? 'instant' : 'smooth'});
    }
});

$('#load-more').addEventListener('click', () => loadCatalog(true));
$('#catalog-retry').addEventListener('click', () => {
    if (page === 'My list' && activeProfile) { syncWatchlist(activeProfile.id); updateSaveButtons(); render(); return; }
    loadCatalog(!unavailableSources.length && catalogMode === 'tmdb' && catalogPage > 0);
});
window.addEventListener('scroll', updateHeaderSurface, {passive:true});

syncNavCurrent();
updateSearchClearButton();
renderProfiles();
updateProfile();
render();
loadCatalog();
$('#profiles').showModal();
loadProfiles();
