const playerOrigin = 'https://bingeapi.st';
const playerBackupOrigin = 'https://cinesrc.st';
const animeOrigin = 'https://aniembed.se';
const animeBackupOrigin = 'https://anisrc.ru';
const animeCooldownKey = 'void.aniembed.retryAt';
const animeProviders = new Map([[animeOrigin,'AniEmbed'],[animeBackupOrigin,'AniSrc']]);
let selectedPlayerOrigin = null;
let selectedAnimeOrigin = null;
let sourceSession = null;
const animeCooldown = 10 * 60 * 1000;
let animeRetryAt = 0;
const isAnime = () => playbackData?.anime || isAnimeTitle(playbackTitle);
let playbackVersion = 0, playbackController, playbackTitle, playbackData, playbackProfileId;
let playbackSeason = 1, playbackEpisode = 1, lastProgressWrite = 0, latestPlaybackTime = null;
let playbackStarted = false, playbackPlaying = false, playerReady = false, playerPartyCode = null, lastHistoryWrite = 0;
let episodeRequestVersion = 0, episodeController, seasonEpisodes = [];
let activeParty = null, partyPollTimer = null, pendingPartyCode = null, applyingPartyState = false, partyBusy = false;
let partyPollRequest = null, partyStateWrite = Promise.resolve();
let partyInvitations = [], invitationPollTimer = null, invitationPollController = null;
let invitationPanelPinned = false, renderedInvitationList = '';
let invitedProfileIds = new Set(), invitedPartyCode = null;
let partyEndConfirming = false, partyReconnectAttempts = 0, mobilePlayerTab = 'participants';

try {
    for (let index = localStorage.length - 1; index >= 0; index--) {
        const key = localStorage.key(index);
        if (key?.startsWith('void.sources.v1:') || key?.startsWith('void.sourceTitles.v1:')) localStorage.removeItem(key);
    }
} catch {}

try {
    const partyParam = new URLSearchParams(window.location?.search || '').get('party');
    if (partyParam && /^[A-Za-z0-9]{6,24}$/.test(partyParam)) pendingPartyCode = partyParam;
} catch {}

function formatClock(totalSeconds) {
    const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = String(seconds % 60).padStart(2, '0');
    return hrs ? `${hrs}:${String(mins).padStart(2, '0')}:${secs}` : `${String(mins).padStart(2, '0')}:${secs}`;
}

const episodeDateFormat = new Intl.DateTimeFormat(undefined, {month:'short', day:'numeric', year:'numeric'});
function formatEpisodeDate(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const parsed = new Date(raw + (raw.includes('T') ? '' : 'T00:00:00Z'));
    return Number.isNaN(parsed.getTime()) ? raw : episodeDateFormat.format(parsed);
}

const playbackProgress = () => {
    const progress = read('void.playback.v1', {});
    return progress && typeof progress === 'object' && !Array.isArray(progress) ? progress : {};
};
function playerProgressKey() { return playbackProfileId + ':' + playbackTitle.id; }

function hidePlaybackRecovery() {
    if ($('#playback-recovery')) $('#playback-recovery').hidden = true;
    $('#retry-player').hidden = true;
    if ($('#recovery-switch-player')) $('#recovery-switch-player').hidden = true;
}

function showPlaybackRecovery(message) {
    const pos = Math.floor(latestPlaybackTime?.position || 0);
    const timeLabel = pos > 0 ? formatClock(pos) : '';
    if ($('#playback-recovery')) $('#playback-recovery').hidden = false;
    if ($('#playback-recovery-text')) {
        $('#playback-recovery-text').textContent = message || (timeLabel
            ? `Your playback position (${timeLabel}) is saved. Switch to the backup player or reload this stream without losing your place.`
            : 'Switch to the backup player or reload this stream.');
    }
    const retryBtn = $('#retry-player');
    retryBtn.hidden = false;
    retryBtn.textContent = timeLabel ? `Reload at ${timeLabel}` : 'Try again';
    const switchBtn = $('#recovery-switch-player');
    if (switchBtn) {
        const canSwitch = isAnime()
            ? Boolean(sourceSession?.match && !sourceSession.mapping?.signal?.aborted)
            : Boolean(playbackData && sourceSession?.origin);
        const onBackup = isAnime()
            ? sourceSession?.origin === animeBackupOrigin
            : sourceSession?.origin === playerBackupOrigin;
        switchBtn.hidden = !canSwitch;
        switchBtn.textContent = onBackup ? 'Switch to primary player' : 'Switch to backup player';
    }
}

function setPartyEndConfirm(open) {
    partyEndConfirming = Boolean(open && activeParty?.is_host);
    if ($('#party-end-confirm')) $('#party-end-confirm').hidden = !partyEndConfirming;
    if ($('#party-end')) $('#party-end').hidden = partyEndConfirming;
    if (partyEndConfirming && $('#party-end-confirm-text')) {
        const count = Array.isArray(activeParty?.members) && activeParty.members.length ? activeParty.members.length : 1;
        $('#party-end-confirm-text').textContent = `End for all ${count} ${count === 1 ? 'viewer' : 'viewers'}?`;
    }
}

function setPartyReconnecting(attempts) {
    partyReconnectAttempts = attempts;
    const banner = $('#party-reconnecting');
    if (!banner) return;
    banner.hidden = !activeParty || attempts <= 0;
    if (!banner.hidden && $('#party-reconnecting-text')) {
        const owner = activeParty.is_host ? 'your' : `${activeParty.host_name}’s`;
        $('#party-reconnecting-text').textContent = `Connection lost · Reconnecting to ${owner} Watch Party (attempt ${attempts})…`;
    }
}

function syncMobilePlayerTabs() {
    const tabs = $('#mobile-player-tabs');
    const workspace = $('.player-workspace');
    if (!tabs || !workspace) return;
    const hasParty = Boolean(activeParty);
    const hasEpisodes = Boolean(playbackData?.type === 'tv' && !$('#episode-controls').hidden);
    tabs.hidden = !(hasParty && hasEpisodes);
    if (!hasParty && hasEpisodes) mobilePlayerTab = 'episodes';
    else if (hasParty && !hasEpisodes) mobilePlayerTab = 'participants';
    workspace.dataset.mobileTab = tabs.hidden ? '' : mobilePlayerTab;
    $('#tab-participants')?.setAttribute('aria-selected', String(mobilePlayerTab === 'participants'));
    $('#tab-episodes')?.setAttribute('aria-selected', String(mobilePlayerTab === 'episodes'));
    if ($('#mobile-episode-count')) {
        $('#mobile-episode-count').textContent = seasonEpisodes.length ? `(${seasonEpisodes.length})` : '';
    }
}

function requestGuestLeave() {
    if (!activeParty || activeParty.is_host) return;
    if ($('#party-leave-title')) $('#party-leave-title').textContent = `Leave ${activeParty.host_name}’s Watch Party?`;
    if ($('#party-leave-description')) {
        $('#party-leave-description').textContent = `Closing the player will disconnect you from room #${activeParty.code}. You can rejoin any time while the host is watching.`;
    }
    if ($('#party-leave-confirm') && typeof $('#party-leave-confirm').showModal === 'function') {
        $('#party-leave-confirm').showModal();
    } else {
        closePlayer(true);
    }
}

function requestClosePlayer() {
    if (activeParty && !activeParty.is_host) {
        requestGuestLeave();
        return;
    }
    closePlayer(true);
}

function closePlayer(leaveParty = true) {
    if (document.fullscreenElement === $('#player-screen')) document.exitFullscreen().catch(() => {});
    clearTimeout(sourceSession?.animeTimeout);
    sourceSession?.mapping?.abort();
    sourceSession = null;
    setPartyEndConfirm(false);
    hidePlaybackRecovery();
    if ($('#party-leave-confirm')?.open) $('#party-leave-confirm').close();
    if (activeParty?.is_host && playbackData && playbackPlaying) pushPartyState(null, false);
    persistPlaybackProgress(false, true);
    playbackVersion++;
    playbackController?.abort();
    episodeRequestVersion++;
    episodeController?.abort();
    $('#player-frame').innerHTML = '';
    $('#player').close();
    playbackData = null;
    seasonEpisodes = [];
    if (leaveParty && activeParty && !activeParty.is_host) leaveWatchParty();
}

async function openPlayer(id, partyProgress = null) {
    if (activeParty && !activeParty.is_host && !partyProgress) {
        notify('Only the watch party host can change the movie. Leave the party first to watch on your own.');
        if (!$('#player').open) $('#player').showModal();
        return;
    }
    const movie = titleIndex.get(id);
    if (!movie || !activeProfile || !profilesReady) return;
    persistPlaybackProgress(false, true);
    const version = ++playbackVersion;
    playbackController?.abort();
    episodeRequestVersion++;
    episodeController?.abort();
    seasonEpisodes = [];
    playbackController = new AbortController();
    playbackTitle = movie;
    selectedPlayerOrigin = null;
    selectedAnimeOrigin = null;
    $('#playback-provider').textContent = playbackCredit(movie);
    playbackProfileId = activeProfile.id;
    playbackData = null;
    resetEpisodeControls();
    $('#player-connection').href = isAnime() ? preferredAnimeOrigin() : preferredPlayerOrigin();
    $('#player-connection').rel = 'preconnect';
    sourceSession = null;
    latestPlaybackTime = null;
    playbackPlaying = playbackStarted = playerReady = false;
    $('#player-title').textContent = movie.title;
    $('#player-status').textContent = 'Preparing your player…';
    $('#player-frame').innerHTML = '';
    $('#episode-controls').hidden = true;
    renderPartyBar();
    syncMobilePlayerTabs();
    if ($('#details').open) $('#details').close();
    if (!$('#player').open) $('#player').showModal();
    try {
        const resumeProgress = partyProgress || playbackProgress()[playerProgressKey()];
        if (/^movie:[1-9][0-9]{0,9}$/.test(id)) {
            playbackData = {type:'movie', id:id.slice(6), seasons:[]};
            mountPlayer(resumeProgress);
            if (activeParty?.is_host && !applyingPartyState) await pushPartyState();
            return;
        }
        const mapping = fetch('/playback/' + encodeURIComponent(id), {headers:{Accept:'application/json'}, signal:playbackController.signal});
        const expectedSeason = Number.isInteger(resumeProgress?.season) && resumeProgress.season >= 0 && resumeProgress.season <= 1000 ? resumeProgress.season : 1;
        const pendingSeason = /^tv:[1-9][0-9]{0,9}$/.test(id) ? requestSeason(id.slice(3), expectedSeason) : null;
        const response = await mapping;
        if (!response.ok) throw new Error('Playback matching unavailable');
        const data = await response.json();
        if (version !== playbackVersion) return;
        if (!['movie','tv'].includes(data.type) || !/^[1-9][0-9]{0,9}$/.test(String(data.id)) || !Array.isArray(data.seasons)) throw new Error('Invalid playback response');
        playbackData = data;
        if (data.type === 'tv') {
            if (!data.seasons.length || data.seasons.some(season => !Number.isInteger(season.number) || season.number < 0 || !Number.isInteger(season.episodes) || season.episodes < 1 || season.episodes > 5000)) throw new Error('Invalid seasons');
            $('#player-season').innerHTML = data.seasons.map(season => `<option value="${season.number}">${escapeHtml(season.name || 'Season ' + season.number)} (${season.episodes} ${season.episodes === 1 ? 'episode' : 'episodes'})</option>`).join('');
            const resumeSeason = data.seasons.find(season => season.number === resumeProgress?.season);
            if (partyProgress && !resumeSeason) throw new Error('Party season unavailable');
            playbackSeason = (resumeSeason || data.seasons.find(season => season.number > 0) || data.seasons[0]).number;
            $('#player-season').value = String(playbackSeason);
            $('#episode-controls').hidden = false;
            renderPartyBar();
            syncMobilePlayerTabs();
            await loadSeasonEpisodes(resumeProgress, true, false, pendingSeason);
        } else {
            mountPlayer(resumeProgress);
            if (activeParty?.is_host && !applyingPartyState) await pushPartyState();
        }
    } catch (error) {
        if (version !== playbackVersion || error.name === 'AbortError') return;
        episodeController?.abort();
        playbackData = null;
        $('#player-status').textContent = 'We couldn’t prepare this title. Please try again later.';
        showPlaybackRecovery('We couldn’t prepare this title. Reload to try again.');
    }
}

function selectedSeason() { return playbackData.seasons.find(season => season.number === Number($('#player-season').value)); }
function requestSeason(series, season) {
    episodeController?.abort();
    episodeController = new AbortController();
    const response = fetch('/playback/tv/' + series + '/season/' + season, {
        headers:{Accept:'application/json'}, signal:episodeController.signal,
    }).catch(() => null);
    return {series:String(series), season, response};
}

async function loadSeasonEpisodes(progress = null, autoPlay = false, keepPlayer = false, pending = null) {
    if (playbackData?.type !== 'tv') return false;
    const season = selectedSeason();
    if (!season) return false;
    const version = ++episodeRequestVersion, playerVersion = playbackVersion;
    const request = pending?.series === String(playbackData.id) && pending.season === season.number
        ? pending : requestSeason(playbackData.id, season.number);
    seasonEpisodes = [];
    playbackSeason = season.number;
    if (!keepPlayer) {
        resetEpisodeControls();
        sourceSession = null;
        playbackEpisode = 0;
        latestPlaybackTime = null;
        playbackStarted = false;
        playbackPlaying = false;
        $('#player-frame').innerHTML = '';
        $('#player-status').textContent = 'Choose an episode below.';
    }
    $('#episode-count').textContent = 'Loading episodes…';
    $('#episode-message').textContent = '';
    replaceChangedMarkup($('#episode-tiles'), '');
    $('#episode-tiles').setAttribute('aria-busy', 'true');
    $('#retry-episodes').hidden = true;
    try {
        const response = await request.response;
        if (!response?.ok) throw new Error('Episodes unavailable');
        const data = await response.json();
        if (version !== episodeRequestVersion || playerVersion !== playbackVersion) return false;
        if (data.season !== season.number || !Array.isArray(data.episodes) || data.episodes.length > 5000
            || data.episodes.some(episode => !Number.isInteger(episode.number) || episode.number < 1 || episode.number > 5000)) throw new Error('Invalid episodes');
        seasonEpisodes = data.episodes;
        $('#episode-count').textContent = playbackEpisode > 0
            ? `Episode ${playbackEpisode} of ${seasonEpisodes.length}`
            : `${seasonEpisodes.length} ${seasonEpisodes.length === 1 ? 'episode' : 'episodes'}`;
        if (autoPlay && seasonEpisodes.length) {
            const resume = progress?.season === season.number && seasonEpisodes.find(episode => episode.number === progress.episode);
            if (!resume && activeParty && !activeParty.is_host) {
                renderEpisodeTiles();
                $('#player-status').textContent = 'The host’s episode is unavailable.';
                return false;
            }
            playSelectedEpisode(resume ? resume.number : seasonEpisodes[0].number, progress, true);
        } else {
            renderEpisodeTiles();
            if (!seasonEpisodes.length && !keepPlayer) $('#player-status').textContent = 'No episodes are listed for this season.';
        }
        syncMobilePlayerTabs();
        return true;
    } catch (error) {
        if (version !== episodeRequestVersion || playerVersion !== playbackVersion || error.name === 'AbortError') return false;
        $('#episode-count').textContent = 'Episode information unavailable';
        $('#episode-message').textContent = 'Couldn’t check the episode list. Please try again.';
        $('#retry-episodes').hidden = false;
        return false;
    } finally {
        if (version === episodeRequestVersion && playerVersion === playbackVersion) $('#episode-tiles').setAttribute('aria-busy', 'false');
    }
}

function renderEpisodeTiles() {
    const locked = Boolean(activeParty && !activeParty.is_host);
    const todayIso = new Date().toISOString().slice(0, 10);
    if (seasonEpisodes.length && playbackEpisode > 0) {
        $('#episode-count').textContent = `Episode ${playbackEpisode} of ${seasonEpisodes.length} playing`;
    }
    const markup = seasonEpisodes.map(episode => {
        const upcoming = episode.released === false || (typeof episode.air_date === 'string' && episode.air_date > todayIso);
        const isCurrent = episode.number === playbackEpisode;
        const formattedDate = formatEpisodeDate(episode.air_date);
        const releaseLabel = formattedDate
            ? (upcoming ? `Airs · ${formattedDate}` : `Aired · ${formattedDate}${isCurrent ? ' · Playing' : ''}`)
            : (isCurrent ? 'Playing' : 'Release date TBA');
        return `<button type="button" class="episode-tile${upcoming ? ' episode-upcoming' : ''}" data-episode="${episode.number}" aria-pressed="${isCurrent}" ${locked ? 'disabled' : ''}><span class="episode-number">E${String(episode.number).padStart(2, '0')}</span><strong>${escapeHtml(episode.name || 'Episode ' + episode.number)}</strong><span class="episode-release">${escapeHtml(releaseLabel)}</span></button>`;
    }).join('');
    replaceChangedMarkup($('#episode-tiles'), markup);
    if (playbackTitle && playbackData?.type === 'tv' && playbackEpisode > 0) {
        $('#player-title').textContent = `${playbackTitle.title} · S${playbackSeason} E${playbackEpisode}`;
    }
}

function playSelectedEpisode(number, progress, internalCall = false) {
    if (activeParty && !activeParty.is_host && !applyingPartyState && !internalCall) {
        notify('Only the watch party host can change the episode.');
        return;
    }
    const episode = seasonEpisodes.find(item => item.number === number);
    if (!episode || playbackData?.type !== 'tv') return;
    persistPlaybackProgress(false, true);
    playbackEpisode = episode.number;
    $('#episode-message').textContent = '';
    mountPlayer(progress);
    renderEpisodeTiles();
    if (activeParty?.is_host && !applyingPartyState) {
        pushPartyState();
    }
}

async function navigatePlayerEpisode(season, episode, progress = null) {
    if (activeParty && !activeParty.is_host && !progress) return;
    if (!playbackData.seasons.some(item => item.number === season) || !Number.isInteger(episode)) return;
    const version = playbackVersion;
    if (season !== playbackSeason) {
        persistPlaybackProgress(false, true);
        $('#player-season').value = String(season);
        if (!await loadSeasonEpisodes()) return;
    }
    if (version !== playbackVersion || season !== playbackSeason) return;
    if (!seasonEpisodes.some(item => item.number === episode)) {
        persistPlaybackProgress(false, true);
        $('#player-frame').innerHTML = '';
        latestPlaybackTime = null;
        playbackStarted = false;
        return;
    }
    playSelectedEpisode(episode, progress, true);
}

function followPlayerEpisode(season, episode) {
    const target = playbackData.seasons.find(item => item.number === season);
    if (!target || !Number.isInteger(episode) || episode < 1 || episode > 5000) return;
    if (season === playbackSeason && episode === playbackEpisode) return;
    persistPlaybackProgress(false, true);
    playbackEpisode = episode;
    latestPlaybackTime = null;
    lastProgressWrite = lastHistoryWrite = 0;
    playbackPlaying = playbackStarted = playerReady = false;
    const origin = sourceSession?.origin || preferredPlayerOrigin();
    resetEpisodeControls();
    sourceSession = {origin};
    updateSwitchPlayerButton(origin === playerOrigin);
    $('#episode-message').textContent = '';
    if (season !== playbackSeason) {
        $('#player-season').value = String(season);
        loadSeasonEpisodes(null, false, true);
    }
    renderEpisodeTiles();
    checkIntroMetadata();
    if (activeParty?.is_host) pushPartyState();
}

function introPreferenceKey() {
    return 'void.intro.v1:' + playbackProfileId + ':' + playbackData.id;
}
function validIntroEnd(seconds) {
    return Number.isInteger(seconds) && seconds >= 30 && seconds <= 180 && seconds % 15 === 0;
}
function resetEpisodeControls() {
    hidePlaybackRecovery();
    $('#switch-anime-player').hidden = true;
    clearTimeout(sourceSession?.animeTimeout);
    sourceSession?.mapping?.abort();
    $('#resume-choice').hidden = true;
    $('#up-next').hidden = true;
    $('#intro-controls').hidden = true;
}

async function fetchIntroStatus(signal) {
    const response = await fetch(`/playback/tv/${playbackData.id}/season/${playbackSeason}/episode/${playbackEpisode}/intro`, {
        headers:{Accept:'application/json'}, signal,
    });
    if (response.status >= 500) throw new Error('Intro metadata temporarily unavailable');
    return response.ok ? response.json() : {status:'unknown'};
}

async function checkIntroMetadata(retry = true) {
    if (playbackData?.type !== 'tv' || (activeParty && !activeParty.is_host)) return;
    const session = sourceSession;
    const signal = playbackController.signal;
    try {
        session.introStatus ??= fetchIntroStatus(signal);
        const metadata = await session.introStatus;
        if (session !== sourceSession || !playbackData) return;
        session.intro = metadata;
        updateEpisodeControls();
    } catch {
        session.introStatus = null;
        if (retry && !signal.aborted && session === sourceSession) {
            setTimeout(() => {
                if (!signal.aborted && session === sourceSession && playbackData) checkIntroMetadata(false);
            }, 1500);
        }
    }
}

function nearEpisodeEnd() {
    return playbackStarted && latestPlaybackTime?.duration > 20
        && latestPlaybackTime.duration - latestPlaybackTime.position <= 20;
}
function nextEpisodeTarget() {
    if (playbackData?.type !== 'tv' || !nearEpisodeEnd() || !sourceSession
        || sourceSession.cancelledNext || (activeParty && !activeParty.is_host)) return;
    const remaining = Math.ceil(latestPlaybackTime.duration - latestPlaybackTime.position);
    const next = seasonEpisodes.find(item => item.number === playbackEpisode + 1);
    if (next) {
        if (next.released === false) return;
        return {season:playbackSeason, episode:next.number, remaining};
    }
    if (playbackSeason > 0 && playbackEpisode === selectedSeason()?.episodes
        && playbackData.seasons.some(item => item.number === playbackSeason + 1)) {
        return {season:playbackSeason + 1, episode:1, remaining};
    }
}
function playNextEpisode() {
    const next = nextEpisodeTarget();
    if (!next) return;
    sourceSession.cancelledNext = true;
    $('#up-next').hidden = true;
    navigatePlayerEpisode(next.season, next.episode, {autoplay:true});
}

function activeIntro() {
    const intro = sourceSession?.intro;
    if (intro?.status === 'timed' && Number.isFinite(intro.start) && Number.isFinite(intro.end)
        && intro.start >= 0 && latestPlaybackTime?.position >= intro.start && latestPlaybackTime.position < intro.end
        && intro.end < latestPlaybackTime.duration) return intro;
}

function updateEpisodeControls() {
    const next = sourceSession?.origin === animeOrigin ? null : nextEpisodeTarget();
    const prompt = $('#up-next');
    if (prompt.hidden !== !next) prompt.hidden = !next;
    if (next) {
        const text = `Next episode · ${Math.max(0, next.remaining)}s`;
        if ($('#play-next').textContent !== text) $('#play-next').textContent = text;
    }
    const controls = $('#intro-controls');
    if (isAnime()) {
        controls.hidden = true;
        return;
    }
    const timed = activeIntro();
    const fallback = sourceSession?.intro?.status === 'missing' && latestPlaybackTime?.position < 180;
    const target = timed?.end ?? (fallback ? Number($('#intro-end').value) : 0);
    const visible = !next && playbackData?.type === 'tv' && playbackStarted && latestPlaybackTime
        && (!activeParty || activeParty.is_host) && !sourceSession?.nativeIntroUsed
        && latestPlaybackTime.duration > 30 && latestPlaybackTime.position < target;
    if (controls.hidden !== !visible) controls.hidden = !visible;
    if (!visible) return;
    if ($('#intro-end').hidden !== Boolean(timed)) $('#intro-end').hidden = Boolean(timed);
    const labelText = `Skip intro · ${formatClock(target)}`;
    if ($('#skip-intro-label') && $('#skip-intro-label').textContent !== labelText) {
        $('#skip-intro-label').textContent = labelText;
    }
    const disabled = (!timed && !validIntroEnd(target)) || target <= latestPlaybackTime.position || target >= latestPlaybackTime.duration;
    if ($('#skip-intro').disabled !== disabled) $('#skip-intro').disabled = disabled;
}

function chooseResume(restart) {
    if ($('#resume-choice').hidden || !sourceSession || !playbackData) return;
    const progress = sourceSession.progress;
    mountPlayer(restart ? {...progress, position:0} : progress, {resume:true});
}
$('#resume-continue').addEventListener('click', () => chooseResume(false));
$('#resume-restart').addEventListener('click', () => chooseResume(true));

function preferredPlayerOrigin() {
    return selectedPlayerOrigin || playerOrigin;
}
function updateSwitchPlayerButton(primary) {
    const button = $('#switch-anime-player');
    if (!button) return;
    button.textContent = primary ? 'Having trouble? Switch to backup player' : 'Switch to primary player';
    button.hidden = false;
}
function preferredAnimeOrigin() {
    if (selectedAnimeOrigin) return selectedAnimeOrigin;
    const now = Date.now();
    const retryAt = read(animeCooldownKey, animeRetryAt);
    return Number.isSafeInteger(retryAt) && retryAt > now && retryAt <= now + animeCooldown ? animeBackupOrigin : animeOrigin;
}
function useAnimeBackup(session) {
    if (session !== sourceSession || session.origin !== animeOrigin || session.mapping.signal.aborted) return;
    clearTimeout(session.animeTimeout);
    selectedAnimeOrigin = null;
    animeRetryAt = Date.now() + animeCooldown;
    write(animeCooldownKey, animeRetryAt);
    insertAnimePlayer(session, animeBackupOrigin, playbackPlaying || session.autoplay,
        Math.floor(latestPlaybackTime?.position ?? session.position));
}
function insertAnimePlayer(session, origin, autoplay, position) {
    clearTimeout(session.animeTimeout);
    session.origin = origin;
    const primary = origin === animeOrigin;
    const url = new URL(origin + (primary ? '/e/' : '/embed/anime/') + session.match.id + '/' + session.match.episode);
    const play = autoplay ? '1' : '0';
    url.search = new URLSearchParams(primary
        ? {lang:'sub', autoplay:play, t:String(position), hasNext:'0', hasPrev:'0'}
        : {theme:'royal', autoplay:play, autonext:'0', startAt:String(position)});
    playbackPlaying = playbackStarted = playerReady = false;
    $('#up-next').hidden = true;
    $('#intro-controls').hidden = true;
    insertPlayer(url);
    updateSwitchPlayerButton(primary);
    if (primary && playbackData.type === 'movie') {
        session.animeTimeout = setTimeout(() => {
            if (!playerReady && !playbackStarted) useAnimeBackup(session);
        }, 5000);
    }
}

function toggleAnimePlayer() {
    if (!isAnime() || !sourceSession?.match || sourceSession.mapping.signal.aborted) return;
    hidePlaybackRecovery();
    selectedAnimeOrigin = sourceSession.origin === animeOrigin ? animeBackupOrigin : animeOrigin;
    const position = Math.floor(latestPlaybackTime?.position ?? sourceSession.position);
    insertAnimePlayer(sourceSession, selectedAnimeOrigin, playbackPlaying, position);
}
function toggleStreamPlayer() {
    if (isAnime()) return toggleAnimePlayer();
    if (!playbackData || !sourceSession?.origin) return;
    hidePlaybackRecovery();
    selectedPlayerOrigin = sourceSession.origin === playerOrigin ? playerBackupOrigin : playerOrigin;
    const isGuest = Boolean(activeParty && !activeParty.is_host);
    const position = Math.floor(latestPlaybackTime?.position ?? sourceSession.position ?? 0);
    const resumeProgress = isGuest
        ? guestPartyProgress(activeParty)
        : {
            ...(sourceSession.progress || {}),
            position,
            duration: latestPlaybackTime?.duration || sourceSession.duration || sourceSession.progress?.duration || 0,
            season: playbackSeason,
            episode: playbackEpisode,
        };
    mountPlayer(resumeProgress, {
        resume: true,
        introStatus: sourceSession.introStatus,
        autoplayOverride: isGuest ? Boolean(activeParty.is_playing) : (playbackPlaying || sourceSession.autoplay),
    });
}
$('#switch-anime-player').addEventListener('click', toggleStreamPlayer);
$('#recovery-switch-player')?.addEventListener('click', toggleStreamPlayer);

function animeUnavailable(session) {
    if (session !== sourceSession || !playbackData) return;
    clearTimeout(session.animeTimeout);
    session.mapping?.abort();
    $('#player-frame').innerHTML = '';
    $('#player-status').textContent = 'Playback unavailable. Please try again.';
    showPlaybackRecovery('This stream could not be prepared right now. Reload to try again.');
}

async function mountAnime(session, autoplay, position) {
    const series = playbackData.type === 'tv';
    const path = [playbackData.type, playbackData.id, series ? playbackSeason : 1, series ? playbackEpisode : 1].join('/');
    session.mapping = new AbortController();
    session.animeTimeout = setTimeout(() => animeUnavailable(session), 15000);
    $('#player-frame').innerHTML = '<div aria-hidden="true"></div>';
    $('#player-status').textContent = 'Preparing your player…';
    try {
        let match = playbackData.animeMapping?.path === path ? playbackData.animeMapping.match : null;
        if (!match) {
            const response = await fetch('/playback/anime/' + path, {headers:{Accept:'application/json'}, signal:session.mapping.signal});
            if (!response.ok) throw new Error('Anime unavailable');
            match = await response.json();
            if (session !== sourceSession || session.mapping.signal.aborted) return;
            if (!Number.isSafeInteger(match.id) || match.id < 1 || !Number.isSafeInteger(match.episode) || match.episode < 1) throw new Error('Invalid anime mapping');
            playbackData.animeMapping = {path, match};
        }
        clearTimeout(session.animeTimeout);
        Object.assign(session, {match, autoplay, position});
        insertAnimePlayer(session, preferredAnimeOrigin(), autoplay, position);
    } catch (error) {
        if (error.name !== 'AbortError') animeUnavailable(session);
    }
}

function buildStreamUrl(origin, autoplay, startPosition, {isGuest, advance, resume}) {
    if (origin === playerOrigin) {
        const path = playbackData.type === 'tv'
            ? `/embed/tv/${playbackData.id}/${playbackSeason}/${playbackEpisode}`
            : `/embed/movie/${playbackData.id}`;
        const url = new URL(origin + path);
        url.searchParams.set('color', '7c3aed');
        url.searchParams.set('autoplay', autoplay ? '1' : '0');
        url.searchParams.set('autonext', '0');
        url.searchParams.set('next', '0');
        url.searchParams.set('episodes', '0');
        url.searchParams.set('resume', '0');
        if (playbackData.type === 'tv' || isGuest) url.searchParams.set('skip', '0');
        return url;
    }
    const url = new URL(origin + '/embed/' + playbackData.type + '/' + playbackData.id);
    url.searchParams.set('color', '#7c3aed');
    url.searchParams.set('autoplay', String(autoplay));
    if (isGuest || advance) url.searchParams.set('continueprompt', 'false');
    url.searchParams.set('autonext', 'false');
    url.searchParams.set('back', 'close');
    if (playbackData.type === 'tv') {
        url.searchParams.set('autoskip', 'false');
        url.searchParams.set('s', String(playbackSeason));
        url.searchParams.set('e', String(playbackEpisode));
    }
    if (isGuest || startPosition > 10 || (resume && startPosition)) url.searchParams.set('t', String(startPosition));
    return url;
}

function flushPendingSeek() {
    if (!sourceSession || sourceSession.origin !== playerOrigin || !Number.isFinite(sourceSession.pendingSeek) || sourceSession.pendingSeek <= 0) return false;
    const rawTarget = sourceSession.pendingSeek;
    const duration = sourceSession.duration || latestPlaybackTime?.duration || 0;
    const target = duration > 5 ? Math.min(rawTarget, Math.floor(duration - 1)) : rawTarget;
    sourceSession.pendingSeek = null;
    if (target <= 0) return false;
    sourceSession.seekingTo = target;
    sourceSession.seekSentAt = Date.now();
    sendPlayerCommand('seek', [target]);
    return true;
}

function mountPlayer(progress, {resume = false, introStatus, autoplayOverride = null} = {}) {
    if (!playbackData) return;
    if (playbackData.type === 'tv') {
        playbackSeason = Number($('#player-season').value);
        if (!selectedSeason() || !seasonEpisodes.some(episode => episode.number === playbackEpisode)) return;
    }
    resetEpisodeControls();
    sourceSession = {progress, introStatus};
    const isGuest = Boolean(activeParty && !activeParty.is_host);
    playerPartyCode = isGuest ? activeParty.code : null;
    const advance = resume || (playbackData.type === 'tv' && progress?.autoplay === true);
    const sameEpisode = playbackData.type === 'movie' || (progress?.season === playbackSeason && progress?.episode === playbackEpisode);
    const startPosition = sameEpisode && Number.isFinite(progress?.position) && progress.position >= 0 && progress.position < 604800 ? Math.floor(progress.position) : 0;
    latestPlaybackTime = startPosition > 0 ? {position:startPosition, duration:progress.duration || 0} : null;
    lastProgressWrite = 0;
    playbackStarted = false;
    playbackPlaying = false;
    playerReady = false;
    lastHistoryWrite = 0;
    if (!activeParty && !advance && startPosition > 10
        && window.matchMedia('(max-width: 700px), (max-height: 500px), (pointer: coarse)').matches) {
        const hours = Math.floor(startPosition / 3600);
        const minutes = Math.floor(startPosition / 60) % 60;
        const seconds = String(startPosition % 60).padStart(2, '0');
        const time = hours ? hours + ':' + String(minutes).padStart(2, '0') + ':' + seconds : minutes + ':' + seconds;
        $('#player-frame').innerHTML = '';
        $('#player-status').textContent = '';
        $('#resume-label').textContent = 'Resume from ' + time + '?';
        $('#resume-choice').hidden = false;
        renderPartyBar();
        return;
    }
    const anime = isAnime();
    const autoplay = autoplayOverride !== null
        ? Boolean(autoplayOverride)
        : (isGuest ? Boolean(activeParty.is_playing) : advance || (!anime && startPosition <= 10));
    if (anime) return mountAnime(sourceSession, autoplay, startPosition);
    const origin = preferredPlayerOrigin();
    sourceSession.origin = origin;
    sourceSession.autoplay = autoplay;
    sourceSession.position = startPosition;
    sourceSession.duration = sameEpisode && Number.isFinite(progress?.duration) && progress.duration > 0 ? progress.duration : 0;
    sourceSession.awaitingAutoplay = autoplay;
    sourceSession.pendingSeek = origin === playerOrigin && !isGuest && (startPosition > 10 || (resume && startPosition > 0))
        ? startPosition
        : null;
    if (playbackData.type === 'tv') {
        const introEnd = read(introPreferenceKey(), 90);
        $('#intro-end').value = String(validIntroEnd(introEnd) ? introEnd : 90);
    }
    $('#player-connection').href = origin;
    const url = buildStreamUrl(origin, autoplay, startPosition, {isGuest, advance, resume});
    insertPlayer(url);
    updateSwitchPlayerButton(origin === playerOrigin);
    checkIntroMetadata();
}

function insertPlayer(url) {
    const isBackup = url.origin === animeBackupOrigin || url.origin === playerBackupOrigin;
    const sandboxAttr = url.origin === playerOrigin ? '' : ' sandbox="allow-scripts allow-same-origin allow-presentation"';
    $('#playback-provider').textContent = isBackup
        ? 'Using backup stream player.'
        : 'Using primary stream player. Backup available.';
    $('#player-frame').innerHTML = `<iframe id="cinesrc-player" src="${escapeHtml(url.href)}" title="${escapeHtml(playbackTitle.title)} video player" allow="autoplay; fullscreen; picture-in-picture; encrypted-media" referrerpolicy="no-referrer"${sandboxAttr}></iframe>`;
    if (activeParty && !activeParty.is_host) {
        $('#player-status').textContent = `Playback synced to ${activeParty.host_name} · Only the host can control playback.`;
    } else if (activeParty?.is_host) {
        $('#player-status').textContent = 'Playback synced to host · Only the host can control playback.';
    } else if (isAnime()) {
        $('#player-status').textContent = 'Press play to start. Switch to the backup player if the stream stalls.';
    } else {
        $('#player-status').textContent = isBackup
            ? 'Press play if prompted. Switch servers inside the player or switch back to the primary player if needed.'
            : 'Press play if prompted. Switch servers inside the player or use the backup player if the stream stalls.';
    }
    renderPartyBar();
}

function handlePlayerMessage(event) {
    const iframe = $('#cinesrc-player');
    if (!playbackData || !iframe || event.source !== iframe.contentWindow || !event.data || typeof event.data !== 'object') return;
    const data = event.data;
    if (isAnime()) {
        if (!sourceSession?.match || event.origin !== sourceSession.origin) return;
        if (event.origin === animeBackupOrigin) {
            if (data.type !== 'PLAYER_EVENT') return;
            const {player_info:info, player_status:status, player_progress:percent, player_duration:duration} = data.data ?? {};
            if (Number(info?.anilist) !== sourceSession.match.id || Number(info?.episode) !== sourceSession.match.episode) return;
            const type = {playing:playbackPlaying ? 'timeupdate' : 'play', paused:'pause', completed:'ended', seeked:'seeked'}[status];
            if (typeof type !== 'string' || !Number.isFinite(percent) || percent < 0 || percent > 100 || !Number.isFinite(duration)) return;
            return handlePlaybackEvent(type, {currentTime:duration * percent / 100, duration});
        }
        if (event.origin !== animeOrigin || data.source !== 'aniembed' || data.version !== 1 || data.type !== 'event') return;
        if (data.name === 'error') {
            if (playbackData.type === 'tv' && (playerReady || selectedAnimeOrigin === animeOrigin)) {
                $('#player-status').textContent = 'The primary player reported an error. If playback stops, switch to the backup player.';
                return;
            }
            return useAnimeBackup(sourceSession);
        }
        const type = {ready:'loadedmetadata', play:'play', progress:'timeupdate', pause:'pause', ended:'ended', seeked:'seeked'}[data.name];
        if (typeof type !== 'string') return;
        if (['ready','play','progress'].includes(data.name)) {
            clearTimeout(sourceSession.animeTimeout);
            if (!playerReady && selectedAnimeOrigin === animeOrigin) {
                animeRetryAt = 0;
                write(animeCooldownKey, 0);
            }
            playerReady = true;
        }
        return handlePlaybackEvent(type, data.data ?? {});
    }
    const activeOrigin = sourceSession?.origin;
    if (activeOrigin !== playerOrigin && activeOrigin !== playerBackupOrigin) return;
    if (event.origin !== activeOrigin) return;
    if (activeOrigin === playerOrigin) {
        if (data.source !== 'bingeapi_player' || typeof data.event !== 'string') return;
        if (data.event === 'serverchange') {
            sourceSession.server = typeof data.info === 'string' ? data.info : '';
            return;
        }
        if (data.event === 'buffering') return;
        if (data.event === 'error') {
            sourceSession.awaitingAutoplay = false;
            if (playbackPlaying) {
                playbackPlaying = false;
                if (activeParty?.is_host) pushPartyState();
            }
            $('#player-status').textContent = 'This source stopped responding. Try another server inside the player, switch to the backup player, or reload.';
            showPlaybackRecovery();
            return;
        }
        if (data.event === 'duration') {
            const duration = Number(data.info);
            if (!Number.isFinite(duration) || duration <= 0 || duration >= 604800) return;
            sourceSession.duration = duration;
            if (latestPlaybackTime) latestPlaybackTime.duration = duration;
            handlePlaybackEvent('loadedmetadata', {});
            flushPendingSeek();
            return;
        }
        if (data.event === 'time') {
            const currentTime = Number(data.info);
            if (!Number.isFinite(currentTime) || currentTime < 0 || currentTime >= 604800) return;
            if (!playerReady) handlePlaybackEvent('loadedmetadata', {});
            if (flushPendingSeek()) return;
            if (Number.isFinite(sourceSession.seekingTo)) {
                const withinTarget = Math.abs(currentTime - sourceSession.seekingTo) <= 5;
                const expired = Date.now() - (sourceSession.seekSentAt || 0) > 3000;
                if (withinTarget || expired) sourceSession.seekingTo = null;
                else return;
            }
            const duration = sourceSession.duration || latestPlaybackTime?.duration || 0;
            handlePlaybackEvent('timeupdate', {currentTime, duration});
            return;
        }
        if (data.event === 'seek') {
            const currentTime = Number(data.info);
            if (!Number.isFinite(currentTime) || currentTime < 0 || currentTime >= 604800) return;
            sourceSession.pendingSeek = null;
            sourceSession.seekingTo = null;
            const duration = sourceSession.duration || latestPlaybackTime?.duration || 0;
            handlePlaybackEvent('seeked', {currentTime, duration});
            return;
        }
        if (data.event === 'play') {
            if (!playerReady) handlePlaybackEvent('loadedmetadata', {});
            flushPendingSeek();
            handlePlaybackEvent('play', {});
            return;
        }
        if (data.event === 'pause') {
            handlePlaybackEvent('pause', {});
            return;
        }
        if (data.event === 'ended') {
            const duration = sourceSession.duration || latestPlaybackTime?.duration || 0;
            handlePlaybackEvent('ended', duration > 0 ? {currentTime: duration, duration} : {});
        }
        return;
    }
    if (data.type === 'cinesrc:close') { requestClosePlayer(); return; }
    if (data.type === 'cinesrc:error') {
        if (sourceSession) sourceSession.awaitingAutoplay = false;
        if (playbackPlaying) {
            playbackPlaying = false;
            if (activeParty?.is_host) pushPartyState();
        }
        $('#player-status').textContent = 'This source stopped responding. Try another server inside the player, switch to the primary player, or reload.';
        showPlaybackRecovery();
        return;
    }
    if (data.type === 'cinesrc:nextepisode' && playbackData.type === 'tv') {
        if (activeParty && !activeParty.is_host) {
            if (data.internalNavigation) mountPlayer(guestPartyProgress(activeParty));
            return;
        }
        if (data.internalNavigation) followPlayerEpisode(data.season, data.episode);
        else navigatePlayerEpisode(data.season, data.episode);
        return;
    }
    if (data.type === 'cinesrc:skipintro' && playbackData.type === 'tv') {
        if (!Number.isFinite(data.time) || data.time < 0 || data.time >= 604800) return;
        if (sourceSession) sourceSession.nativeIntroUsed = true;
        $('#intro-controls').hidden = true;
        if (activeParty && !activeParty.is_host) {
            syncGuestPlayback(true);
            return;
        }
        if (latestPlaybackTime && data.time <= latestPlaybackTime.duration) {
            latestPlaybackTime.position = data.time;
            persistPlaybackProgress(false);
        }
        if (activeParty?.is_host) pushPartyState(data.time);
        return;
    }
    if (typeof data.type === 'string' && data.type.startsWith('cinesrc:')) {
        handlePlaybackEvent(data.type.slice(8), data);
    }
}

function handlePlaybackEvent(type, data) {
    if (type === 'ended' && playbackData.type === 'tv' && isAnime() && !nearEpisodeEnd()) return;
    let autoplayStarted = false;
    if (Number.isFinite(data.currentTime) && Number.isFinite(data.duration) && data.duration > 0 && data.duration < 604800 && data.currentTime >= 0 && data.currentTime <= data.duration + 1) {
        if (type === 'timeupdate' && sourceSession?.awaitingAutoplay) {
            autoplayStarted = sourceSession.lastTimeUpdate != null && data.currentTime > sourceSession.lastTimeUpdate;
            sourceSession.lastTimeUpdate = data.currentTime;
        }
        latestPlaybackTime = {position:data.currentTime, duration:data.duration};
    }
    if (sourceSession?.awaitingAutoplay && (autoplayStarted || ['play','pause','ended'].includes(type))) {
        sourceSession.awaitingAutoplay = false;
    }
    if (type === 'loadedmetadata') {
        playerReady = true;
        syncGuestPlayback(true);
    }
    if (type === 'play' || autoplayStarted) {
        playbackStarted = true;
        playbackPlaying = true;
        hidePlaybackRecovery();
        $('#player-status').textContent = activeParty
            ? (activeParty.is_host ? 'Playback synced to host · Only the host can control playback.' : `Playback synced to ${activeParty.host_name}.`)
            : 'Now playing';
        if (activeParty?.is_host) pushPartyState();
        updatePartyLiveState();
    }
    if (type === 'pause' || type === 'ended') {
        playbackPlaying = false;
        if (activeParty?.is_host) pushPartyState();
        updatePartyLiveState();
    }
    if (playbackData.type === 'tv' && ['play','timeupdate','seeked'].includes(type)) {
        updateEpisodeControls();
    }
    if (activeParty && !activeParty.is_host) return;
    if (!latestPlaybackTime || !['timeupdate','pause','seeked','ended'].includes(type)) return;
    if (activeParty?.is_host && type === 'seeked') pushPartyState();
    if (type === 'timeupdate' && Date.now() - lastProgressWrite < 10000) return;
    persistPlaybackProgress(type === 'ended', type !== 'timeupdate');
    if (type === 'ended' && playbackData.type === 'tv') playNextEpisode();
    if (activeParty?.is_host && type === 'timeupdate' && !autoplayStarted) {
        pushPartyState();
    }
}

function persistPlaybackProgress(ended = false, syncHistory = false) {
    if (!playbackData || !latestPlaybackTime || (activeParty && !activeParty.is_host)) return;
    const progress = playbackProgress();
    const finished = ended || (latestPlaybackTime.duration > 0 && latestPlaybackTime.position / latestPlaybackTime.duration > .95);
    const now = Date.now();
    progress[playerProgressKey()] = {...latestPlaybackTime, position:finished ? 0 : latestPlaybackTime.position, season:playbackSeason, episode:playbackEpisode, updatedAt:now};
    write('void.playback.v1', progress);
    lastProgressWrite = now;
    if (playbackStarted && latestPlaybackTime.position >= 5 && latestPlaybackTime.duration >= 5 && typeof queueWatchHistory === 'function' && (syncHistory || now - lastHistoryWrite >= 30000)) {
        lastHistoryWrite = now;
        queueWatchHistory(playbackProfileId, playbackTitle, {
            position:Math.min(Math.floor(latestPlaybackTime.position), Math.floor(latestPlaybackTime.duration)), duration:Math.floor(latestPlaybackTime.duration),
            season:playbackData.type === 'tv' ? playbackSeason : null, episode:playbackData.type === 'tv' ? playbackEpisode : null, finished,
        });
    }
}

function partyInviteUrl(code) {
    const origin = window.location?.origin || 'https://the-void.local';
    const path = window.location?.pathname || '/';
    return origin + path + '?party=' + encodeURIComponent(code);
}
function partyStatePayload(positionOverride = null, isPlayingOverride = null) {
    if (!playbackTitle) return null;
    const isSeries = playbackTitle.type === 'Series' || playbackData?.type === 'tv';
    const pos = positionOverride !== null ? positionOverride : Math.floor(latestPlaybackTime?.position || 0);
    return {
        title_key: playbackTitle.id,
        ...titlePayload(playbackTitle),
        type: isSeries ? 'Series' : 'Movies',
        season: isSeries ? Number(playbackSeason || 1) : null,
        episode: isSeries ? Number(playbackEpisode || 1) : null,
        position: Math.max(0, Math.min(604800, pos)),
        is_playing: isPlayingOverride !== null ? Boolean(isPlayingOverride) : playbackPlaying,
    };
}
function extractPartyCode(raw) {
    const value = String(raw || '').trim();
    if (!value) return '';
    try {
        if (/^https?:\/\//i.test(value)) {
            const param = new URL(value).searchParams.get('party') || '';
            return param.trim();
        }
    } catch {}
    return value.replace(/^#/, '').trim();
}

function updatePartyLiveState() {
    const stateEl = $('#party-live-state');
    if (!stateEl || !activeParty) return;
    const pos = activeParty.is_host
        ? Math.floor(latestPlaybackTime?.position ?? activeParty.position ?? 0)
        : Math.floor(activeParty.position || 0);
    const playing = activeParty.is_host ? playbackPlaying : Boolean(activeParty.is_playing);
    const statusWord = activeParty.is_host ? (playing ? 'Playing' : 'Paused') : (playing ? 'Synced' : 'Paused');
    stateEl.textContent = `· ${statusWord} ${formatClock(pos)}`;
}

function renderPartyRoster() {
    const drawer = $('#party-drawer');
    if (!drawer) return;
    if (!activeParty) {
        drawer.hidden = true;
        syncMobilePlayerTabs();
        return;
    }
    drawer.hidden = false;
    if (invitedPartyCode !== activeParty.code) {
        invitedPartyCode = activeParty.code;
        invitedProfileIds = new Set();
    }
    const members = Array.isArray(activeParty.members) && activeParty.members.length
        ? activeParty.members
        : [{id: activeProfile?.id || 'me', name: activeProfile?.name || 'You', avatar: activeProfile?.avatar || 'violet'}];
    const countEl = $('#party-drawer-count');
    if (countEl) countEl.textContent = String(members.length);
    if ($('#mobile-party-count')) $('#mobile-party-count').textContent = `(${members.length})`;
    const hostPos = formatClock(activeParty.is_host ? (latestPlaybackTime?.position ?? activeParty.position ?? 0) : (activeParty.position || 0));
    const roster = $('#party-roster');
    if (roster) {
        replaceChangedMarkup(roster, members.map(member => {
            const isHostMember = member.id === activeParty.host_profile_id || (activeParty.is_host && member.id === activeProfile?.id);
            const isYou = member.id === activeProfile?.id;
            const roleLabel = isHostMember ? 'Host · Controlling playback' : `Synced · ${hostPos}`;
            return `<li class="party-roster-item"><span class="party-roster-avatar avatar-${avatarClass(member)}" aria-hidden="true">${avatarMarkup(member)}</span><div class="party-roster-meta"><strong>${escapeHtml(member.name)}${isYou ? ' (You)' : ''}</strong><span>${escapeHtml(roleLabel)}</span></div><span class="party-roster-dot${isHostMember ? ' is-host' : ''}" aria-hidden="true"></span></li>`;
        }).join(''));
    }
    const quickWrap = $('#party-quick-invite');
    const quickChips = $('#party-quick-chips');
    if (quickWrap && quickChips) {
        const otherProfiles = profiles.filter(profile => profile.id !== activeProfile?.id);
        quickWrap.hidden = !activeParty.is_host || !otherProfiles.length;
        if (!quickWrap.hidden) {
            const memberIds = new Set(members.map(member => member.id));
            replaceChangedMarkup(quickChips, otherProfiles.map(profile => {
                const joined = memberIds.has(profile.id);
                const sent = invitedProfileIds.has(profile.id);
                const label = joined ? `${escapeHtml(profile.name)} · In room` : sent ? `${escapeHtml(profile.name)} · Invited` : `${cinemaIcon('plus')}<span>${escapeHtml(profile.name)}</span>`;
                return `<button type="button" class="party-quick-chip${sent || joined ? ' is-invited' : ''}" data-quick-invite="${escapeHtml(profile.id)}" ${joined ? 'disabled' : ''}>${label}</button>`;
            }).join(''));
        }
    }
    syncMobilePlayerTabs();
}

function renderLivePartiesStrip() {
    const strip = $('#live-parties-strip');
    const cards = $('#live-parties-cards');
    if (!strip || !cards) return;
    const visibleInvitations = partyInvitations.filter(invitation => invitation.code !== activeParty?.code);
    const show = Boolean(activeProfile && page === 'Discover' && genre === 'All' && !query && (visibleInvitations.length > 0 || activeParty));
    strip.hidden = !show;
    if (!show) return;
    const markup = visibleInvitations.length
        ? visibleInvitations.map(invitation => `<article class="live-party-card"><div class="live-party-info"><strong>${escapeHtml(invitation.title)}</strong><span>Hosted by ${escapeHtml(invitation.host_name)} · Room #${escapeHtml(invitation.code)}</span></div><button type="button" class="primary" data-live-join="${escapeHtml(invitation.code)}">Join #${escapeHtml(invitation.code.slice(0, 6))}</button></article>`).join('')
        : `<article class="live-party-card"><div class="live-party-info"><strong>${escapeHtml(activeParty.title?.title || 'Active Watch Party')}</strong><span>Room #${escapeHtml(activeParty.code)} · ${activeParty.is_host ? 'You are hosting' : 'Hosted by ' + escapeHtml(activeParty.host_name)}</span></div><button type="button" class="primary" data-live-return="1">Return to room</button></article>`;
    replaceChangedMarkup(cards, markup);
}

function renderPartyBar() {
    $('#mobile-party-start').hidden = Boolean(activeParty);
    $('#mobile-party-start').disabled = partyBusy;
    const locked = Boolean(activeParty && !activeParty.is_host);
    $('#player-season').disabled = locked;
    renderPartyInvitations();
    const firstHint = $('#party-first-hint');
    if (!activeParty) {
        $('#party-bar').hidden = true;
        if ($('#party-actions')) $('#party-actions').hidden = true;
        $('#party-start').hidden = false;
        $('#party-start').disabled = partyBusy;
        if ($('#party-room-code')) $('#party-room-code').hidden = true;
        if (firstHint) firstHint.hidden = true;
        setPartyEndConfirm(false);
        setPartyReconnecting(0);
        renderPartyRoster();
        return;
    }
    const isHost = Boolean(activeParty.is_host);
    const members = Array.isArray(activeParty.members) ? activeParty.members : [];
    $('#party-start').hidden = true;
    $('#party-bar').hidden = false;
    if ($('#party-actions')) $('#party-actions').hidden = false;
    $('#party-role-badge').textContent = isHost ? 'Host' : 'Guest';
    const roomCodeEl = $('#party-room-code');
    if (roomCodeEl) {
        roomCodeEl.textContent = '#' + activeParty.code;
        roomCodeEl.hidden = !activeParty.code;
    }
    updatePartyLiveState();
    $('#party-summary').textContent = isHost
        ? `Room #${activeParty.code} · Only the host can control playback.`
        : `Hosted by ${activeParty.host_name} · Only the host can control playback.`;
    $('#party-members').textContent = `${members.length || 1} watching`;
    $('#party-sync').hidden = isHost;
    const endLabel = isHost ? 'End party' : 'Leave party';
    $('#party-end-label').textContent = endLabel;
    $('#party-end').setAttribute('aria-label', endLabel);
    $('#party-end').title = endLabel;
    if (firstHint) {
        const seen = read('void.partyHintSeen.v1', false);
        firstHint.hidden = Boolean(seen);
        if (!seen && $('#party-first-hint-text')) {
            $('#party-first-hint-text').textContent = `How Watch Parties work: Share room code #${activeParty.code} or copy the invite link. Friends enter the code from the bell menu — playback automatically stays synced to the host.`;
        }
    }
    renderPartyRoster();
}

function renderPartyInvitations() {
    const visibleInvitations = partyInvitations.filter(invitation => invitation.code !== activeParty?.code);
    const count = visibleInvitations.length;
    const badge = $('#party-invitation-count');
    $('#party-notifications').hidden = !activeProfile;
    $('#party-notification-toggle').setAttribute('aria-label', count ? `Watch party invitations (${count})` : 'Watch party invitations');
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.hidden = count === 0;
    const headerBadge = $('#party-invitations-badge');
    if (headerBadge) {
        headerBadge.textContent = `${count} active`;
        headerBadge.hidden = count === 0;
    }
    $('#party-invitations-empty').hidden = count !== 0;
    const markup = visibleInvitations.map(invitation => `<li><div><strong>${escapeHtml(invitation.title)}</strong><br><small>Invited by ${escapeHtml(invitation.host_name)}</small></div><button type="button" class="secondary" data-party-join="${escapeHtml(invitation.code)}" aria-label="Join watch party for ${escapeHtml(invitation.title)}">Join</button></li>`).join('');
    if (renderedInvitationList !== markup) {
        const list = $('#party-invitations-list');
        const focusedCode = list.contains(document.activeElement) ? document.activeElement.dataset.partyJoin : null;
        list.innerHTML = markup;
        renderedInvitationList = markup;
        if (focusedCode && !$('#party-invitations').hidden) {
            const button = Array.from(list.querySelectorAll('[data-party-join]')).find(item => item.dataset.partyJoin === focusedCode);
            (button || $('#party-notification-toggle')).focus();
        }
    }
    renderLivePartiesStrip();
}

function showInvitationPanel(open) {
    const wasHidden = $('#party-invitations').hidden;
    $('#party-invitations').hidden = !open;
    $('#party-notification-toggle').setAttribute('aria-expanded', String(open));
    invitationPanelPinned = Boolean(open);
    if (open && wasHidden && invitationPollTimer !== null) pollPartyInvitations();
}

function stopPartyInvitationPolling() {
    invitationPollController?.abort();
    clearTimeout(invitationPollTimer);
    invitationPollTimer = null;
    partyInvitations = [];
    showInvitationPanel(false);
    renderPartyInvitations();
}
function startPartyInvitationPolling() {
    stopPartyInvitationPolling();
    invitationPollController = new AbortController();
    return pollPartyInvitations();
}
async function pollPartyInvitations() {
    clearTimeout(invitationPollTimer);
    invitationPollTimer = null;
    const {signal} = invitationPollController;
    const profileId = activeProfile?.id;
    const previousInvitations = partyInvitations;
    try {
        const result = await profileRequest('/party-invitations', 'GET', undefined, {signal});
        if (!signal.aborted && activeProfile?.id === profileId && previousInvitations === partyInvitations) {
            partyInvitations = Array.isArray(result.invitations) ? result.invitations : [];
            renderPartyInvitations();
        }
    } catch {} finally {
        if (!signal.aborted && activeProfile?.id === profileId) {
            const delay = document.hidden ? 60000 : ($('#party-invitations').hidden ? 15000 : 5000);
            invitationPollTimer = setTimeout(pollPartyInvitations, delay);
        }
    }
}

async function quickInviteProfile(profileId) {
    if (!activeParty?.is_host || !profileId) return;
    const code = activeParty.code;
    try {
        await profileRequest('/party/' + encodeURIComponent(code) + '/invitations', 'PUT', {profile_id:profileId});
        if (activeParty?.code === code) {
            invitedProfileIds.add(profileId);
            renderPartyRoster();
            const target = profiles.find(profile => profile.id === profileId);
            notify(`Invited ${target?.name || 'profile'} to your watch party.`);
        }
    } catch (error) {
        notify(error.status === 404 ? 'This watch party has ended.' : error.message);
    }
}

async function openAndStartWatchParty(id) {
    if (!activeProfile || !profilesReady) {
        if (!$('#profiles').open) $('#profiles').showModal();
        return;
    }
    await openPlayer(id);
    if (!activeParty && playbackTitle?.id === id && playbackData && (playbackData.type !== 'tv' || playbackEpisode)) {
        await startWatchParty();
    }
}

async function copyPartyInviteLink() {
    if (!activeParty) return;
    const link = partyInviteUrl(activeParty.code);
    try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(link);
            notify('Invite link copied');
            return;
        }
    } catch {}
    notify('Share this invite link: ' + link);
}

function stopPartyPolling() {
    if (partyPollTimer) {
        clearTimeout(partyPollTimer);
        partyPollTimer = null;
    }
}
function schedulePartyPoll() {
    stopPartyPolling();
    if (!activeParty) return;
    const delay = typeof document !== 'undefined' && document.hidden ? 12000 : 4000;
    partyPollTimer = setTimeout(async () => {
        await pollWatchParty();
        if (activeParty) schedulePartyPoll();
    }, delay);
}

async function startWatchParty() {
    if (partyBusy || !activeProfile || !playbackTitle || !playbackData) return;
    if (playbackData.type === 'tv' && !playbackEpisode) {
        notify('Select an episode before starting a watch party.');
        return;
    }
    partyBusy = true;
    renderPartyBar();
    try {
        const result = await profileRequest('/party', 'POST', partyStatePayload());
        activeParty = result.party;
        setPartyReconnecting(0);
        renderPartyBar();
        renderEpisodeTiles();
        schedulePartyPoll();
        await copyPartyInviteLink();
        write('void.partyHintSeen.v1', true);
    } catch (error) {
        notify(error.message);
    } finally {
        partyBusy = false;
        renderPartyBar();
    }
}

function pushPartyState(positionOverride = null, isPlayingOverride = null) {
    if (!activeParty || !activeParty.is_host || !playbackTitle) return;
    const code = activeParty.code;
    const payload = partyStatePayload(positionOverride, isPlayingOverride);
    partyStateWrite = partyStateWrite.then(async () => {
        if (activeParty?.code !== code) return;
        try {
            const result = await profileRequest('/party/' + encodeURIComponent(code), 'PUT', payload);
            if (activeParty?.code === code) {
                activeParty = result.party;
                setPartyReconnecting(0);
                renderPartyBar();
            }
        } catch (error) {
            if (activeParty?.code === code) notify(error.message);
        }
    });
    return partyStateWrite;
}

function guestPartyProgress(party) {
    return {
        position: Number(party.position || 0),
        season: party.season ?? 1,
        episode: party.episode ?? 1,
    };
}
function syncGuestPlayback(force = false) {
    if (!activeParty || activeParty.code !== playerPartyCode || !playerReady || playbackTitle?.id !== activeParty.title_key) return;
    if (playbackData.type === 'tv' && (playbackSeason !== activeParty.season || playbackEpisode !== activeParty.episode)) return;
    const iframe = $('#cinesrc-player');
    if (!iframe) return;
    const position = guestPartyProgress(activeParty).position;
    const drift = Math.abs((latestPlaybackTime?.position ?? 0) - position);
    if (!activeParty.is_playing && (playbackPlaying || force)) sendPlayerCommand('pause');
    if (force || drift > (activeParty.is_playing ? 3 : 1)) sendPlayerCommand('seek', [position]);
    if (activeParty.is_playing && !playbackPlaying) sendPlayerCommand('play');
}

async function applyPartyToPlayer(party, forceSync = false) {
    if (!party?.title || typeof party.title.id !== 'string') return;
    titleIndex.set(party.title.id, party.title);
    const targetProgress = guestPartyProgress(party);
    const titleChanged = !playbackTitle || playbackTitle.id !== party.title_key || !playbackData;
    const episodeChanged = party.title.type === 'Series' && (playbackSeason !== party.season || playbackEpisode !== party.episode);
    const needsMount = party.is_host || playerPartyCode !== party.code;
    if (!titleChanged && !episodeChanged && !needsMount) {
        syncGuestPlayback(forceSync);
        return;
    }
    applyingPartyState = true;
    try {
        if (titleChanged) {
            await openPlayer(party.title_key, targetProgress);
        } else if (episodeChanged && playbackData?.type === 'tv') {
            await navigatePlayerEpisode(party.season, party.episode, targetProgress);
        } else {
            mountPlayer(targetProgress);
        }
    } finally {
        applyingPartyState = false;
        renderPartyBar();
        renderEpisodeTiles();
    }
}

async function joinWatchParty(code) {
    if (!activeProfile || !profilesReady || partyBusy) return false;
    if (activeParty && activeParty.code !== code) {
        notify('Leave your current watch party before joining another.');
        return false;
    }
    partyBusy = true;
    try {
        const result = await profileRequest('/party/' + encodeURIComponent(code), 'GET');
        activeParty = result.party;
        setPartyReconnecting(0);
        renderPartyBar();
        await applyPartyToPlayer(activeParty, true);
        if (activeParty?.code !== code) return false;
        schedulePartyPoll();
        notify(activeParty.is_host ? 'Reconnected to your watch party.' : `Joined ${activeParty.host_name}’s watch party.`);
        return true;
    } catch (error) {
        if (error.status === 404) {
            partyInvitations = partyInvitations.filter(invitation => invitation.code !== code);
            notify('This watch party has ended or does not exist.');
        } else {
            notify(error.message);
        }
        return false;
    } finally {
        partyBusy = false;
        renderPartyBar();
    }
}

async function pollWatchParty(forceSync = false) {
    if (!activeParty || !activeProfile || partyBusy) return false;
    if (partyPollRequest) {
        await partyPollRequest;
        if (forceSync) return pollWatchParty(true);
        return true;
    }
    partyPollRequest = refreshWatchParty(forceSync);
    try {
        return await partyPollRequest;
    } finally {
        partyPollRequest = null;
    }
}

async function refreshWatchParty(forceSync) {
    const code = activeParty.code;
    try {
        const result = await profileRequest('/party/' + encodeURIComponent(code), 'GET');
        if (!activeParty || activeParty.code !== code) return false;
        setPartyReconnecting(0);
        if (!activeParty.is_host) activeParty = result.party;
        else activeParty.members = result.party.members;
        renderPartyBar();
        if (!activeParty.is_host) {
            await applyPartyToPlayer(activeParty, forceSync);
        }
        return true;
    } catch (error) {
        if (activeParty?.code === code && error.status === 404) {
            stopPartyPolling();
            if (!activeParty.is_host) closePlayer(false);
            activeParty = null;
            partyInvitations = partyInvitations.filter(invitation => invitation.code !== code);
            renderPartyBar();
            renderEpisodeTiles();
            notify('The watch party has ended.');
            return false;
        }
        if (activeParty?.code === code) {
            setPartyReconnecting(partyReconnectAttempts + 1);
        }
        return false;
    }
}

async function leaveWatchParty(silent = false) {
    if (!activeParty) return;
    const party = activeParty;
    if (party.is_host) {
        const confirmBtn = $('#party-end-yes') || $('#party-end');
        if (confirmBtn.disabled) return;
        confirmBtn.disabled = true;
        try {
            const result = await profileRequest('/party/' + encodeURIComponent(party.code), 'DELETE');
            if (!result.ended) throw new Error('The room is still open. Sign in as the host and try again.');
        } catch (error) {
            if (error.status !== 404) {
                if (silent) throw error;
                notify(error.message);
                return;
            }
        } finally {
            confirmBtn.disabled = false;
        }
    }
    if (activeParty?.code !== party.code) return;
    stopPartyPolling();
    setPartyEndConfirm(false);
    setPartyReconnecting(0);
    if (!party.is_host && $('#player').open) closePlayer(false);
    activeParty = null;
    renderPartyBar();
    renderEpisodeTiles();
    try {
        if (!party.is_host) await profileRequest('/party/' + encodeURIComponent(party.code), 'DELETE');
        if (!silent) {
            notify(party.is_host ? 'Watch party ended for everyone.' : 'You left the watch party.');
        }
    } catch (error) {
        if (!silent) notify(error.message);
    }
}

async function enterPendingWatchParty() {
    if (!pendingPartyCode || !activeProfile) return;
    const code = pendingPartyCode;
    pendingPartyCode = null;
    await joinWatchParty(code);
}

window.addEventListener('message', handlePlayerMessage);
window.addEventListener('pagehide', () => persistPlaybackProgress(false, true));
$('#close-player').addEventListener('click', () => requestClosePlayer());
$('#player').addEventListener('cancel', event => { event.preventDefault(); requestClosePlayer(); });
$('#party-leave-stay')?.addEventListener('click', () => $('#party-leave-confirm')?.close());
$('#party-leave-yes')?.addEventListener('click', () => {
    $('#party-leave-confirm')?.close();
    closePlayer(true);
});

$('#episode-tiles').addEventListener('click', event => {
    const button = event.target.closest('[data-episode]');
    if (button && !button.disabled) playSelectedEpisode(Number(button.dataset.episode), playbackProgress()[playerProgressKey()]);
});
$('#player-season').addEventListener('change', () => {
    if (Number($('#player-season').value) === playbackSeason) return;
    if (activeParty && !activeParty.is_host && !applyingPartyState) {
        $('#player-season').value = String(playbackSeason);
        notify('Only the watch party host can change the season.');
        return;
    }
    persistPlaybackProgress(false, true);
    loadSeasonEpisodes();
});
$('#retry-episodes').addEventListener('click', () => activeParty && !activeParty.is_host ? pollWatchParty(true) : loadSeasonEpisodes(null, false, playbackEpisode > 0));
$('#retry-player').addEventListener('click', () => {
    hidePlaybackRecovery();
    if (playbackData && sourceSession) {
        const position = latestPlaybackTime ? {...latestPlaybackTime, season:playbackSeason, episode:playbackEpisode} : sourceSession.progress;
        return mountPlayer(activeParty && !activeParty.is_host ? guestPartyProgress(activeParty) : position, {resume:true, introStatus:sourceSession.introStatus});
    }
    return activeParty && !activeParty.is_host ? pollWatchParty(true) : openPlayer(playbackTitle.id);
});
$('#party-start').addEventListener('click', startWatchParty);
$('#mobile-party-start').addEventListener('click', startWatchParty);
$('#play-next').addEventListener('click', playNextEpisode);
$('#cancel-next').addEventListener('click', () => {
    if (sourceSession) sourceSession.cancelledNext = true;
    $('#up-next').hidden = true;
});
$('#intro-end').addEventListener('change', () => {
    const target = Number($('#intro-end').value);
    if (playbackData?.type !== 'tv' || !validIntroEnd(target)) return;
    write(introPreferenceKey(), target);
    updateEpisodeControls();
});

function sendPlayerCommand(command, args = []) {
    const frame = $('#cinesrc-player')?.contentWindow;
    if (!frame) return;
    if (!isAnime()) {
        if (sourceSession?.origin === playerBackupOrigin) {
            frame.postMessage({type:'cinesrc:command', command, args}, playerBackupOrigin);
        } else if (sourceSession?.origin === playerOrigin) {
            const payload = args.length
                ? {source:'bingeapi_player_command', command, value:args[0]}
                : {source:'bingeapi_player_command', command};
            frame.postMessage(payload, playerOrigin);
        }
    } else if (sourceSession?.origin === animeOrigin) {
        frame.postMessage({source:'aniembed', version:1, type:'command', name:command, requestId:crypto.randomUUID(),
            data:command === 'seek' ? {time:args[0]} : {}}, animeOrigin);
    }
}
$('#skip-intro').addEventListener('click', () => {
    updateEpisodeControls();
    if ($('#intro-controls').hidden || $('#skip-intro').disabled) return;
    const target = activeIntro()?.end ?? Number($('#intro-end').value);
    const iframe = $('#cinesrc-player');
    if (!iframe?.contentWindow) return;
    sendPlayerCommand('seek', [target]);
    iframe.focus();
});

function syncFullscreenControls() {
    const overlay = $('#episode-overlay');
    if (document.fullscreenElement && document.fullscreenElement === $('#cinesrc-player') && overlay.showPopover) {
        overlay.popover = 'manual';
        if (!overlay.matches(':popover-open')) overlay.showPopover();
    } else if (overlay.popover) {
        overlay.hidePopover();
        overlay.removeAttribute('popover');
    }
    updateEpisodeControls();
}
document.addEventListener('fullscreenchange', syncFullscreenControls);
$('#exit-fullscreen').addEventListener('click', () => document.exitFullscreen());
$('#mobile-fullscreen').hidden = !document.fullscreenEnabled;
$('#mobile-fullscreen').addEventListener('click', async () => {
    try { await $('#player-screen').requestFullscreen(); }
    catch { notify('Use the fullscreen control inside the player.'); }
});

$('#tab-participants')?.addEventListener('click', () => {
    mobilePlayerTab = 'participants';
    syncMobilePlayerTabs();
});
$('#tab-episodes')?.addEventListener('click', () => {
    mobilePlayerTab = 'episodes';
    syncMobilePlayerTabs();
});

/* Click-only Watch Party Invitations Popover */
$('#party-notification-toggle').addEventListener('click', () => {
    showInvitationPanel($('#party-invitations').hidden);
});
$('#party-notifications').addEventListener('focusout', event => {
    if (event.relatedTarget && !$('#party-notifications').contains(event.relatedTarget)) showInvitationPanel(false);
});
document.addEventListener('pointerdown', event => {
    if (!$('#party-invitations').hidden && !$('#party-notifications').contains(event.target)) showInvitationPanel(false);
});
document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || $('#party-invitations').hidden) return;
    if ($('#party-notifications').contains(document.activeElement)) $('#party-notification-toggle').focus();
    showInvitationPanel(false);
});
$('#party-invitations-list').addEventListener('click', async event => {
    const button = event.target.closest('[data-party-join]');
    if (button && await joinWatchParty(button.dataset.partyJoin)) showInvitationPanel(false);
});

$('#party-copy').addEventListener('click', copyPartyInviteLink);
$('#party-sync').addEventListener('click', async () => {
    if (await pollWatchParty(true)) notify('Synced to host.');
});
$('#party-retry-connection')?.addEventListener('click', async () => {
    if (await pollWatchParty(true)) notify('Reconnected to Watch Party.');
});
$('#party-end').addEventListener('click', () => {
    if (!activeParty) return;
    if (activeParty.is_host) setPartyEndConfirm(true);
    else requestGuestLeave();
});
$('#party-end-keep')?.addEventListener('click', () => {
    setPartyEndConfirm(false);
    $('#party-end')?.focus();
});
$('#party-end-yes')?.addEventListener('click', () => leaveWatchParty(false));

$('#party-quick-chips')?.addEventListener('click', event => {
    const chip = event.target?.closest?.('[data-quick-invite]');
    if (chip && !chip.disabled) quickInviteProfile(chip.dataset.quickInvite);
});
$('#live-parties-cards')?.addEventListener('click', event => {
    const btn = event.target?.closest?.('[data-live-join]');
    if (btn) { joinWatchParty(btn.dataset.liveJoin); return; }
    const ret = event.target?.closest?.('[data-live-return]');
    if (ret && activeParty && !$('#player').open) $('#player').showModal();
});
$('#strip-party-code-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const input = $('#strip-party-code-input');
    const code = extractPartyCode(input?.value);
    if (!/^[A-Za-z0-9]{6,24}$/.test(code)) {
        notify('Enter a valid watch party code or invite link.');
        return;
    }
    if (await joinWatchParty(code) && input) input.value = '';
});
$('#party-code-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const input = $('#party-code-input');
    const code = extractPartyCode(input?.value);
    if (!/^[A-Za-z0-9]{6,24}$/.test(code)) {
        notify('Enter a valid watch party code or invite link.');
        return;
    }
    if (await joinWatchParty(code)) {
        if (input) input.value = '';
        showInvitationPanel(false);
    }
});
document.addEventListener('visibilitychange', () => {
    if (!document.hidden && invitationPollTimer && invitationPollController && !invitationPollController.signal.aborted) pollPartyInvitations();
    if (!document.hidden && activeParty) {
        pollWatchParty();
        schedulePartyPoll();
    }
});
