const watchedByProfile = new Map(), historyLoaded = new Set(), historyLoading = new Set(), historyErrors = new Map();
const historyMutations = new Map(), historyWrites = new Map();

async function loadWatchHistory(profileId, force = false) {
    if (!profilesReady || historyLoading.has(profileId) || (!force && (historyLoaded.has(profileId) || historyErrors.has(profileId)))) { renderWatchHistory(); return; }
    historyLoading.add(profileId);
    historyErrors.delete(profileId);
    const mutation = historyMutations.get(profileId) || 0;
    renderWatchHistory();
    try {
        const data = await profileRequest('/profiles/' + encodeURIComponent(profileId) + '/history');
        if (!Array.isArray(data.entries)) throw new Error('Invalid history');
        if ((historyMutations.get(profileId) || 0) === mutation) watchedByProfile.set(profileId, data.entries);
        data.entries.forEach(movie => titleIndex.set(movie.id, movie));
        historyLoaded.add(profileId);
        restoreHistoryProgress(profileId, watchedByProfile.get(profileId) || []);
    } catch { historyErrors.set(profileId, 'Your recently watched titles couldn’t load. Please try again.'); }
    finally { historyLoading.delete(profileId); renderWatchHistory(); }
}

function restoreHistoryProgress(profileId, entries) {
    const progress = read('void.playback.v1', {});
    if (!progress || typeof progress !== 'object' || Array.isArray(progress)) return;
    let restored = false;
    entries.forEach(entry => {
        const key = profileId + ':' + entry.id;
        const remoteTime = Date.parse(entry.watched_at);
        if (!progress[key] || (progress[key].updatedAt && progress[key].updatedAt < remoteTime)) {
            progress[key] = {position:entry.finished ? 0 : entry.position, duration:entry.duration, season:entry.season, episode:entry.episode, updatedAt:remoteTime};
            restored = true;
        }
    });
    if (restored) write('void.playback.v1', progress);
}

const historyDateFormat = new Intl.DateTimeFormat(undefined, {month:'short', day:'numeric'});

function formatRemainingDuration(entry) {
    if (entry.finished) return 'Watched';
    const remainingSec = Math.max(0, (entry.duration || 0) - (entry.position || 0));
    const remainingMin = Math.ceil(remainingSec / 60);
    if (remainingMin >= 60) {
        const hours = Math.floor(remainingMin / 60);
        const mins = remainingMin % 60;
        return mins ? `${hours}h ${mins}m left · Resume` : `${hours}h left · Resume`;
    }
    if (remainingMin > 0 && entry.duration > 0) return `${remainingMin} min left · Resume`;
    const watchedMin = Math.floor((entry.position || 0) / 60);
    return watchedMin > 0 ? `${watchedMin} min watched · Resume` : 'Just started · Resume';
}

function recentBackdrop(entry) {
    const backdrop = typeof entry.backdrop === 'string' && /^https:\/\/image\.tmdb\.org\//.test(entry.backdrop) ? entry.backdrop : null;
    if (backdrop) return `<img src="${escapeHtml(backdrop)}" decoding="async" loading="lazy" alt="${escapeHtml(entry.title)} scene">`;
    return poster(entry, true);
}

function renderWatchHistory() {
    const visible = !!activeProfile && page === 'Discover' && genre === 'All' && !query;
    $('#recently-watched').hidden = !visible;
    if (!visible) return;
    const id = activeProfile.id;
    const entries = watchedByProfile.get(id) || [];
    $('#recent-profile').textContent = 'For ' + activeProfile.name;
    $('#recent-status').textContent = historyErrors.get(id) || (historyLoading.has(id) ? 'Loading your recent titles…' : '');
    $('#retry-history').hidden = !historyErrors.has(id);
    const markup = entries.length ? `<div class="recent-grid">${entries.map(entry => {
        const date = new Date(entry.watched_at);
        const when = Number.isNaN(date.getTime()) ? '' : historyDateFormat.format(date);
        const badge = entry.type === 'Series' ? `S${String(entry.season).padStart(2, '0')} · E${String(entry.episode).padStart(2, '0')}` : 'Movie';
        const caption = entry.finished && when ? `Watched · ${when}` : formatRemainingDuration(entry);
        const percent = Math.max(0, Math.min(100, entry.finished ? 100 : (entry.position / (entry.duration || 1)) * 100));
        return `<article class="recent-shell"><button type="button" class="recent-card" data-movie="${escapeHtml(entry.id)}" aria-label="Resume ${escapeHtml(entry.title)}"><div class="recent-thumb">${recentBackdrop(entry)}<span class="recent-ep-badge tabular-nums">${escapeHtml(badge)}</span><span class="recent-play-indicator" aria-hidden="true">${cinemaIcon('play')}</span><span class="recent-progress" aria-hidden="true"><span style="width:${percent}%"></span></span></div><div class="recent-meta"><div class="recent-meta-text"><h4>${escapeHtml(entry.title)}</h4><p class="recent-caption">${escapeHtml(caption)}</p></div></div></button><button type="button" class="recent-details-btn" data-recent-details="${escapeHtml(entry.id)}" aria-label="Details for ${escapeHtml(entry.title)}">${cinemaIcon('info')}</button></article>`;
    }).join('')}</div>` : !historyLoading.has(id) && !historyErrors.has(id) ? '<p class="history-empty">Your next movie night starts here. Titles appear after you begin watching.</p>' : '';
    if (!replaceChangedMarkup($('#recent-content'), markup)) return;
    $('#recent-content').querySelectorAll('[data-movie]').forEach(button => button.addEventListener('click', () => openPlayer(button.dataset.movie)));
    $('#recent-content').querySelectorAll('[data-recent-details]').forEach(button => button.addEventListener('click', () => showDetails(button.dataset.recentDetails)));
    handleImageErrors($('#recent-content'));
}

async function queueWatchHistory(profileId, movie, progress) {
    const key = profileId + ':' + movie.id;
    let state = historyWrites.get(key);
    if (state) { state.pending = progress; return state.promise; }
    state = {pending:progress, promise:null};
    historyWrites.set(key, state);
    state.promise = (async () => {
        try {
            while (state.pending) {
                const next = state.pending;
                state.pending = null;
                const data = await profileRequest('/profiles/' + encodeURIComponent(profileId) + '/history/' + encodeURIComponent(movie.id), 'PUT', {...titlePayload(movie), ...next}, {keepalive:true});
                historyMutations.set(profileId, (historyMutations.get(profileId) || 0) + 1);
                const entries = watchedByProfile.get(profileId) || [];
                watchedByProfile.set(profileId, [data.entry, ...entries.filter(entry => entry.id !== movie.id)].slice(0, 100));
                titleIndex.set(movie.id, movie);
                historyErrors.delete(profileId);
                renderWatchHistory();
            }
        } catch { historyErrors.set(profileId, 'Couldn’t save your latest viewing activity. Your previous history is still here.'); renderWatchHistory(); }
        finally { historyWrites.delete(key); }
    })();
    return state.promise;
}

$('#retry-history').addEventListener('click', () => { if (activeProfile) loadWatchHistory(activeProfile.id, true); });
renderWatchHistory();
if (activeProfile && profilesReady) loadWatchHistory(activeProfile.id);
