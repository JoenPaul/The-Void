const playerOrigin = 'https://cinesrc.st';
const animeOrigin = 'https://aniembed.se';
const animeBackupOrigin = 'https://anisrc.ru';
const animeCooldownKey = 'void.aniembed.retryAt';
const animeProviders = new Map([[animeOrigin,'AniEmbed'],[animeBackupOrigin,'AniSrc']]);
let selectedAnimeOrigin = null;
const animeCooldown = 10 * 60 * 1000;
let animeRetryAt = 0;
const isAnime = () => playbackData?.anime || isAnimeTitle(playbackTitle);
const firstServer = 'nebula';
const minimumBackupScore = .9;
const sampleSeconds = 15;
let playbackVersion = 0, playbackController, playbackTitle, playbackData, playbackProfileId;
let playbackSeason = 1, playbackEpisode = 1, lastProgressWrite = 0, latestPlaybackTime = null;
let playbackStarted = false, playbackPlaying = false, playerReady = false, playerPartyCode = null, lastHistoryWrite = 0;
let episodeRequestVersion = 0, episodeController, seasonEpisodes = [];
let activeParty = null, partyPollTimer = null, pendingPartyCode = null, applyingPartyState = false, partyBusy = false;
let partyPollRequest = null, partyStateWrite = Promise.resolve();
let partyInvitations = [], invitationPollTimer = null, invitationPollController = null;
let invitationPanelPinned = false, renderedInvitationList = '';
let invitedProfileIds = new Set(), invitedPartyCode = null;

try {
    const partyParam = new URLSearchParams(window.location?.search || '').get('party');
    if (partyParam && /^[A-Za-z0-9]{6,24}$/.test(partyParam)) pendingPartyCode = partyParam;
} catch {}

const playbackProgress = () => {
    const progress = read('void.playback.v1', {});
    return progress && typeof progress === 'object' && !Array.isArray(progress) ? progress : {};
};
function playerProgressKey() { return playbackProfileId + ':' + playbackTitle.id; }
function closePlayer(leaveParty = true) {
    if (document.fullscreenElement === $('#player-screen')) document.exitFullscreen().catch(() => {});
    stopSourceChecks();
    clearTimeout(sourceSession?.animeTimeout);
    sourceSession?.mapping?.abort();
    if ($('#server-insights').open) $('#server-insights').close();
    sourceSession = null;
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
        notify('Only the watch party admin can change the movie. Leave the party first to watch on your own.');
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
    selectedAnimeOrigin = null;
    $('#playback-provider').textContent = playbackCredit(movie);
    playbackProfileId = activeProfile.id;
    playbackData = null;
    resetEpisodeControls();
    $('#player-connection').href = isAnime() ? preferredAnimeOrigin() : playerOrigin;
    $('#player-connection').rel = 'preconnect';
    sourceSession = null;
    latestPlaybackTime = null;
    playbackPlaying = playbackStarted = playerReady = false;
    $('#player-title').textContent = movie.title;
    $('#player-status').textContent = 'Preparing your player…';
    $('#player-frame').innerHTML = '';
    $('#episode-controls').hidden = true;
    $('#retry-player').hidden = true;
    renderPartyBar();
    if ($('#details').open) $('#details').close();
    if (!$('#player').open) $('#player').showModal();
    try {
        const resumeProgress = partyProgress || playbackProgress()[playerProgressKey()];
        if (/^movie:[1-9][0-9]{0,9}$/.test(id)) {
            playbackData = {type:'movie',id:id.slice(6),seasons:[]};
            mountPlayer(resumeProgress);
            if (activeParty?.is_host && !applyingPartyState) await pushPartyState();
            return;
        }
        const mapping = fetch('/playback/' + encodeURIComponent(id), {headers:{Accept:'application/json'},signal:playbackController.signal});
        const expectedSeason = Number.isInteger(resumeProgress?.season) && resumeProgress.season >= 0 && resumeProgress.season <= 1000 ? resumeProgress.season : 1;
        const pendingSeason = /^tv:[1-9][0-9]{0,9}$/.test(id) ? requestSeason(id.slice(3),expectedSeason) : null;
        const response = await mapping;
        if (!response.ok) throw new Error('Playback matching unavailable');
        const data = await response.json();
        if (version !== playbackVersion) return;
        if (!['movie','tv'].includes(data.type) || !/^[1-9][0-9]{0,9}$/.test(String(data.id)) || !Array.isArray(data.seasons)) throw new Error('Invalid playback response');
        playbackData = data;
        if (data.type === 'tv') {
            if (!data.seasons.length || data.seasons.some(season => !Number.isInteger(season.number) || season.number < 0 || !Number.isInteger(season.episodes) || season.episodes < 1 || season.episodes > 5000)) throw new Error('Invalid seasons');
            $('#player-season').innerHTML = data.seasons.map(season => `<option value="${season.number}">${escapeHtml(season.name || 'Season ' + season.number)} (${season.episodes})</option>`).join('');
            const resumeSeason = data.seasons.find(season => season.number === resumeProgress?.season);
            if (partyProgress && !resumeSeason) throw new Error('Party season unavailable');
            playbackSeason = (resumeSeason || data.seasons.find(season => season.number > 0) || data.seasons[0]).number;
            $('#player-season').value = String(playbackSeason);
            $('#episode-controls').hidden = false;
            renderPartyBar();
            await loadSeasonEpisodes(resumeProgress,true,false,pendingSeason);
        } else {
            mountPlayer(resumeProgress);
            if (activeParty?.is_host && !applyingPartyState) await pushPartyState();
        }
    } catch (error) {
        if (version !== playbackVersion || error.name === 'AbortError') return;
        episodeController?.abort();
        playbackData = null;
        $('#player-status').textContent = 'We couldn’t prepare this title. Please try again later.';
        $('#retry-player').hidden = false;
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
    $('#episode-tiles').innerHTML = '';
    $('#episode-tiles').setAttribute('aria-busy','true');
    $('#retry-episodes').hidden = true;
    try {
        const response = await request.response;
        if (!response?.ok) throw new Error('Episodes unavailable');
        const data = await response.json();
        if (version !== episodeRequestVersion || playerVersion !== playbackVersion) return false;
        if (data.season !== season.number || !Array.isArray(data.episodes) || data.episodes.length > 5000
            || data.episodes.some(episode => !Number.isInteger(episode.number) || episode.number < 1 || episode.number > 5000)) throw new Error('Invalid episodes');
        seasonEpisodes = data.episodes;
        $('#episode-count').textContent = `${seasonEpisodes.length} listed`;
        if (autoPlay && seasonEpisodes.length) {
            const resume = progress?.season === season.number && seasonEpisodes.find(episode => episode.number === progress.episode);
            if (!resume && activeParty && !activeParty.is_host) {
                renderEpisodeTiles();
                $('#player-status').textContent = 'The host’s episode is unavailable.';
                return false;
            }
            playSelectedEpisode(resume ? resume.number : seasonEpisodes[0].number,progress, true);
        } else {
            renderEpisodeTiles();
            if (!seasonEpisodes.length && !keepPlayer) $('#player-status').textContent = 'No episodes are listed for this season.';
        }
        return true;
    } catch (error) {
        if (version !== episodeRequestVersion || playerVersion !== playbackVersion || error.name === 'AbortError') return false;
        $('#episode-count').textContent = 'Episode information unavailable';
        $('#episode-message').textContent = 'Couldn’t check the episode release dates. Please try again.';
        $('#retry-episodes').hidden = false;
        return false;
    } finally {
        if (version === episodeRequestVersion && playerVersion === playbackVersion) $('#episode-tiles').setAttribute('aria-busy','false');
    }
}
function renderEpisodeTiles() {
    const locked = Boolean(activeParty && !activeParty.is_host);
    $('#episode-tiles').innerHTML = seasonEpisodes.map(episode => `<button class="episode-tile" data-episode="${episode.number}" aria-pressed="${episode.number === playbackEpisode}" ${locked ? 'disabled' : ''}><span class="episode-number">EP ${String(episode.number).padStart(2, '0')}${episode.number === playbackEpisode ? ' · CURRENT' : ''}</span><strong>${escapeHtml(episode.name || 'Episode ' + episode.number)}</strong><span class="episode-release">${episode.air_date ? 'Scheduled · ' + escapeHtml(episode.air_date) : 'Release date not announced'}</span></button>`).join('');
}
function playSelectedEpisode(number, progress, internalCall = false) {
    if (activeParty && !activeParty.is_host && !applyingPartyState && !internalCall) {
        notify('Only the watch party admin can change the episode.');
        return;
    }
    const episode = seasonEpisodes.find(item => item.number === number);
    if (!episode || playbackData?.type !== 'tv') return;
    persistPlaybackProgress(false,true);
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
    persistPlaybackProgress(false,true);
    if (season !== playbackSeason) {
        $('#player-season').value = String(season);
        if (!await loadSeasonEpisodes()) return;
    }
    if (version !== playbackVersion || season !== playbackSeason) return;
    if (!seasonEpisodes.some(item => item.number === episode)) {
        $('#player-frame').innerHTML = '';
        latestPlaybackTime = null;
        playbackStarted = false;
    }
    playSelectedEpisode(episode, progress, true);
}
function followPlayerEpisode(season, episode) {
    const target = playbackData.seasons.find(item => item.number === season);
    if (!target || !Number.isInteger(episode) || episode < 1 || episode > 5000) return;
    if (season === playbackSeason && episode === playbackEpisode) return;
    persistPlaybackProgress(false,true);
    playbackEpisode = episode;
    latestPlaybackTime = null;
    lastProgressWrite = lastHistoryWrite = 0;
    playbackPlaying = playbackStarted = playerReady = false;
    resetEpisodeControls();
    sourceSession = newSourceSession();
    $('#episode-message').textContent = '';
    if (season !== playbackSeason) {
        $('#player-season').value = String(season);
        loadSeasonEpisodes(null, false, true);
    }
    renderEpisodeTiles();
    checkIntroMetadata();
    if (activeParty?.is_host) pushPartyState();
}
let sourceSession = null;
let sourceCheckTimer = null;
let startupTimer = null;
const unsavedSourceHistory = new Map();
function cancelStartupCheck() {
    clearTimeout(startupTimer);
    startupTimer = null;
    if (sourceSession) {
        sourceSession.startingAt = null;
        sourceSession.probing = false;
    }
}
function stopSourceChecks() {
    stopDiscovery();
    cancelStartupCheck();
    clearTimeout(sourceCheckTimer);
    sourceCheckTimer = null;
}
function scheduleSourceCheck() {
    const session = sourceSession;
    if (sourceCheckTimer !== null || !session?.id || !playbackData || (!playbackPlaying && !session.probing) || document.hidden) return;
    sourceCheckTimer = setTimeout(() => {
        sourceCheckTimer = null;
        if (session !== sourceSession || !session.id || !playbackData || (!playbackPlaying && !session.probing) || document.hidden) return;
        const frame = $('#cinesrc-player')?.contentWindow;
        if (!frame) return;
        if (!playbackPlaying && session.startingAt == null) {
            frame.postMessage({type:'cinesrc:command', command:'getPaused', args:[]}, playerOrigin);
        } else if (!session.lastUpdate || Date.now() - session.lastUpdate >= 4500) {
            if (session.requestedAt != null && ++session.missedChecks === 4) {
                session.start = null;
                updateSourceIndicator();
            }
            session.requestedAt = Date.now();
            frame.postMessage({type:'cinesrc:command', command:'getCurrentTime', args:[]}, playerOrigin);
        }
        scheduleSourceCheck();
    }, 5000);
}
function newSourceSession(preferred = null, progress = null) {
    return {preferred, progress, id:null, start:null, rate:1, seeking:false, measured:new Set()};
}
function sourceHistoryKey(profileId = playbackProfileId) { return 'void.sources.v1:' + profileId; }
function titleHistoryKey(profileId = playbackProfileId) { return 'void.sourceTitles.v1:' + profileId; }
function saveSourceHistory(key, scores) {
    try {
        localStorage.setItem(key, JSON.stringify(scores));
        unsavedSourceHistory.delete(key);
    } catch {
        unsavedSourceHistory.set(key, scores);
    }
}
function rankedBackup(excluded = new Set(), history = rankedSources()) {
    return history.find(item => item.score >= minimumBackupScore && item.id.toLowerCase() !== firstServer
        && !excluded.has(item.id.toLowerCase()))?.id;
}
function nextRankedBackup(session, history) {
    if (!session?.preferred || session.retryCount >= 2 || session.switched || activeParty) return;
    const excluded = new Set(session.attempted);
    if (session.id) excluded.add(session.id.toLowerCase());
    return rankedBackup(excluded, history);
}
function stopDiscovery() {
    if (sourceSession?.discoveryTimer != null) {
        clearTimeout(sourceSession.discoveryTimer);
        sourceSession.discoveryTimer = null;
    }
    const button = $('#try-backup');
    if (!button.hidden) button.hidden = true;
}
function canRetryDiscovery(session) {
    return session && session === sourceSession && playbackData && !activeParty && !playbackStarted
        && !playerReady && !session.switched && session.retryCount < 2 && session.preferred;
}
function tryRankedBackup(session) {
    if (!canRetryDiscovery(session) || session.discoveryTimer == null || document.hidden) return;
    const backup = nextRankedBackup(session);
    if (!backup) {
        stopDiscovery();
        return;
    }
    mountPlayer(session.progress, {backup});
}
function startDiscovery(session) {
    if (!canRetryDiscovery(session) || document.hidden || session.discoveryTimer != null) return;
    const history = rankedSources();
    const backup = nextRankedBackup(session, history);
    if (!backup) return;
    const button = $('#try-backup');
    const label = sourceLabel(backup);
    button.textContent = 'Try ' + label.charAt(0).toUpperCase() + label.slice(1);
    button.hidden = false;
    // The embed can silently search several sources before reporting its first selection.
    const primary = history.find(item => sameSource(item.id, session.preferred));
    const consistentlySlow = primary?.checks >= 2 && primary.score < .6 && primary.latest < .6;
    const delay = session.retryCount ? 8000 : consistentlySlow ? 2000 : 4000;
    session.discoveryTimer = setTimeout(() => tryRankedBackup(session), delay);
}
function beginStartupCheck() {
    const session = sourceSession;
    if (!session?.id || session.started || startupTimer !== null || document.hidden || activeParty) return;
    session.startingAt = Date.now();
    const id = session.id;
    startupTimer = setTimeout(() => {
        startupTimer = null;
        if (sourceSession !== session || session.id !== id || session.started || !playbackData || activeParty || document.hidden) return;
        // Missing telemetry alone is not evidence that playback has stalled.
        if (!session.start || session.lastUpdate - session.start.time < 5000 || Date.now() - session.lastUpdate > 6000) return;
        handleStalledStart(session);
    }, sampleSeconds * 1000);
}
function handleStalledStart(session) {
    cancelStartupCheck();
    session.start = null;
    recordSourceScore(session.id,0);
    const backup = nextRankedBackup(session);
    if (!backup) return;
    mountPlayer(session.progress, {backup, resume:true});
    $('#player-status').textContent = 'Slow start. Trying ' + sourceLabel(backup) + '…';
}
function validSourceId(id) {
    return typeof id === 'string' && id.length <= 128 && id.trim().length > 0;
}
function compareSourceScores(a,b) {
    return b.score - a.score || b.updatedAt - a.updatedAt;
}
function sourceHistory(profileId = playbackProfileId) {
    const key = sourceHistoryKey(profileId);
    const history = unsavedSourceHistory.get(key) ?? read(key, []);
    const active = [], inactive = [];
    if (!Array.isArray(history)) return {active, inactive};
    const now = Date.now();
    const latest = new Map();
    for (const item of history) {
        if (!validSourceId(item?.id) || !Number.isFinite(item.score) || item.score < 0 || item.score > 1
            || !Number.isFinite(item.updatedAt) || item.updatedAt <= 0 || item.updatedAt > now) continue;
        const identity = item.id.trim().toLowerCase();
        if (!latest.has(identity) || latest.get(identity).updatedAt < item.updatedAt) latest.set(identity, {...item,id:item.id.trim()});
    }
    for (const item of latest.values()) {
        if (now - item.updatedAt >= 7 * 86400000) inactive.push(item);
        else active.push(item);
    }
    active.sort(compareSourceScores);
    inactive.sort((a,b) => b.updatedAt - a.updatedAt);
    return {active, inactive};
}
function rankedSources(profileId = playbackProfileId) { return sourceHistory(profileId).active; }
function sourceCount(value) { return Number.isSafeInteger(value) && value > 0 ? value : 0; }
function sourceRating(score) {
    if (score >= minimumBackupScore) return 'Excellent';
    if (score >= .8) return 'Good';
    if (score >= .6) return 'Fair';
    return 'Poor';
}
function sourceLabel(id) { return /^\d+$/.test(id) ? 'Server ' + id : id; }
function sameSource(a,b) { return a?.toLowerCase() === b?.toLowerCase(); }
function sourcePercent(score) { return Math.floor(score * 100 + 1e-9); }
function sourceMeasurementStatus() {
    return sourceSession?.missedChecks >= 4 ? 'No timing data' : 'Learning';
}
function updateSourceIndicator(snapshot) {
    const id = sourceSession?.id;
    if (id && sourceSession.missedChecks < 4) snapshot ??= sourceHistory();
    const item = id && sourceSession.missedChecks < 4 && snapshot.active.find(source => sameSource(source.id,id));
    const label = id ? sourceLabel(id) + ' · ' + (item ? sourcePercent(item.score) + '%' : sourceMeasurementStatus()) : '';
    const rating = item ? sourceRating(item.score) : 'Learning';
    const source = $('#player-source'), button = $('#player-insights');
    if (source.textContent !== label) source.textContent = label;
    if (button.dataset.rating !== rating) button.dataset.rating = rating;
    if ($('#server-insights').open) renderServerInsights(activeProfile?.id === playbackProfileId ? snapshot : undefined);
}
let renderedRankings = '';
let measurementDateFormat;
function renderServerInsights(snapshot) {
    if (!activeProfile) return;
    const {active:history, inactive} = snapshot ?? sourceHistory(activeProfile.id);
    const hasHistory = history.length + inactive.length > 0;
    const inPlayer = playbackData && !isAnime() && playbackProfileId === activeProfile.id;
    const current = inPlayer ? sourceSession?.id : null;
    const backup = inPlayer ? nextRankedBackup(sourceSession,history) : rankedBackup(undefined,history);
    const learning = current && (sourceSession.missedChecks >= 4 || !history.some(item => sameSource(item.id,current)));
    $('#insights-profile').textContent = activeProfile.name;
    $('#insights-summary').textContent = [
        history.length + ' active · ' + inactive.length + ' inactive',
        'Nebula first',
        backup ? 'Ranked backup · ' + sourceLabel(backup) : '',
        learning ? sourceLabel(current) + ' · ' + sourceMeasurementStatus() : '',
    ].filter(Boolean).join('  /  ');
    $('#insights-empty').hidden = hasHistory;
    $('#source-rankings').hidden = !hasHistory;
    $('#reset-rankings').hidden = !hasHistory || !$('#confirm-rankings').hidden;
    const rankings = (history.length ? `<h3>Active</h3><ol>${sourceRows(history,current,backup)}</ol>` : '')
        + (inactive.length ? `<h3>Inactive</h3><ul class="inactive-sources">${sourceRows(inactive)}</ul>` : '');
    if (rankings !== renderedRankings) {
        $('#source-rankings').innerHTML = rankings;
        renderedRankings = rankings;
    }
}
function sourceRows(items, current, backup) {
    measurementDateFormat ??= new Intl.DateTimeFormat(undefined,{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
    return items.map((item,index) => {
        const rating = sourceRating(item.score), percent = sourcePercent(item.score);
        const sessions = sourceCount(item.sessions), checks = sourceCount(item.checks);
        const lastUsed = measurementDateFormat.format(item.updatedAt);
        const latest = Number.isFinite(item.latest) && item.latest >= 0 && item.latest <= 1 ? 'Latest check ' + sourcePercent(item.latest) + '%' : '';
        const details = [sessions ? sessions + (sessions === 1 ? ' session' : ' sessions') : '',
            checks ? sourceCount(item.slow) + ' slow / ' + checks + (checks === 1 ? ' check' : ' checks') : '', latest, 'Last measured ' + lastUsed];
        return `<li data-rating="${rating}"><span class="source-rank">${String(index + 1).padStart(2,'0')}</span>
            <div class="source-details"><div class="source-heading"><strong>${escapeHtml(sourceLabel(item.id))}</strong>
            ${sameSource(item.id,current) ? '<span>Current</span>' : ''}${sameSource(item.id,backup) ? '<span>Backup</span>' : ''}</div>
            <meter min="0" max="100" value="${percent}" aria-label="Playback smoothness"></meter>
            <small>${escapeHtml(details.filter(Boolean).join(' · '))}</small></div>
            <div class="source-score">${percent}%<small>${rating}</small></div></li>`;
    }).join('');
}
function openServerInsights() {
    if (!activeProfile) return;
    $('#confirm-rankings').hidden = true;
    $('#insights-feedback').textContent = '';
    renderServerInsights();
    $('#server-insights').showModal();
    $('#source-rankings').scrollTop = 0;
}
function recordSourceScore(id, sample) {
    if (!validSourceId(id) || !Number.isFinite(sample) || sample < 0 || sample > 1) return;
    const {active:history, inactive} = sourceHistory();
    const previous = history.find(item => sameSource(item.id,id));
    const stats = previous ?? inactive.find(item => sameSource(item.id,id));
    if (!previous && stats && sample === 0) return;
    const remaining = history.filter(item => !sameSource(item.id,id));
    const score = Number((previous ? previous.score * .6 + sample * .4 : sample).toFixed(5));
    const sessions = sourceCount(stats?.sessions) + (previous && sourceSession?.measured.has(id.toLowerCase()) ? 0 : 1);
    sourceSession?.measured.add(id.toLowerCase());
    const measured = {id, score, latest:sample, updatedAt:Date.now(), sessions,
        checks:sourceCount(stats?.checks) + 1, slow:sourceCount(stats?.slow) + Number(sample < minimumBackupScore)};
    const active = remaining.slice(0,31);
    const rank = active.findIndex(item => compareSourceScores(measured,item) <= 0);
    active.splice(rank < 0 ? active.length : rank,0,measured);
    const archived = inactive.filter(item => !sameSource(item.id,id));
    saveSourceHistory(sourceHistoryKey(), active.concat(archived));
    updateSourceIndicator({active, inactive:archived});
}
function trackSourcePlayback(data) {
    const session = sourceSession;
    if (!session) return;
    if (data.type === 'cinesrc:sourceused') {
        const id = Number.isSafeInteger(data.sourceId) ? String(data.sourceId) : data.sourceId;
        if (!validSourceId(id) || sameSource(session.id,id.trim())) return;
        cancelStartupCheck();
        if (session.id) session.switched = true;
        session.id = id.trim();
        session.started = false;
        session.probing = !activeParty && !playbackPlaying && !document.hidden;
        session.start = null;
        session.seeking = false;
        session.requestedAt = session.lastUpdate = null;
        session.missedChecks = 0;
        updateSourceIndicator();
        scheduleSourceCheck();
        if (playbackPlaying) beginStartupCheck();
    }
    if (session.probing && data.type === 'cinesrc:response' && data.command === 'getPaused' && data.result === false) beginStartupCheck();
    if (data.type === 'cinesrc:play') beginStartupCheck();
    if (data.type === 'cinesrc:seeking' || data.type === 'cinesrc:seeked') cancelStartupCheck();
    if (data.type === 'cinesrc:ratechange' && Number.isFinite(data.playbackRate) && data.playbackRate > 0 && data.playbackRate !== session.rate) {
        session.rate = data.playbackRate;
        session.start = session.requestedAt = null;
    }
    if (data.type === 'cinesrc:seeking') session.seeking = true;
    if (data.type === 'cinesrc:seeked') session.seeking = false;
    if (['cinesrc:pause','cinesrc:ended','cinesrc:seeking','cinesrc:seeked'].includes(data.type)) {
        session.start = session.requestedAt = null;
    }
    if (!session.id || (!playbackPlaying && session.startingAt == null) || document.hidden) return;
    const now = Date.now();
    const requested = data.type === 'cinesrc:response' && data.command === 'getCurrentTime'
        && session.requestedAt != null && now - session.requestedAt < 5000;
    if (!requested && data.type !== 'cinesrc:timeupdate') return;
    const value = requested ? data.result : data.currentTime;
    const position = typeof value === 'string' && value.trim() ? Number(value) : value;
    if (!Number.isFinite(position) || position < 0 || position > 604800) return;
    if (Number.isFinite(data.duration) && data.duration > 0 && position > data.duration + 1) return;
    session.requestedAt = null;
    session.lastUpdate = now;
    const wasMissing = session.missedChecks >= 4;
    session.missedChecks = 0;
    if (wasMissing) updateSourceIndicator();
    if (session.seeking) {
        session.seeking = false;
        session.start = null;
    }

    // Estimate stalls from media time lost during uninterrupted foreground playback.
    const start = session.start;
    if (!start) {
        session.start = {time:now, position};
        return;
    }
    const seconds = (now - start.time) / 1000;
    const advanced = (position - start.position) / session.rate;
    if (seconds < 0 || seconds > 60 || advanced < 0 || advanced > seconds + 2) {
        session.start = {time:now, position};
        return;
    }
    if (!session.started && advanced > 0) {
        session.started = true;
        cancelStartupCheck();
    }
    if (seconds < sampleSeconds) return;
    if (!session.started && advanced === 0 && session.startingAt != null) {
        handleStalledStart(session);
        return;
    }
    // Allow for small differences in when the iframe delivers each update.
    recordSourceScore(session.id, advanced >= seconds - .1 ? 1 : advanced / seconds);
    session.start = {time:now, position};
}
function introPreferenceKey() {
    return 'void.intro.v1:' + playbackProfileId + ':' + playbackData.id;
}
function validIntroEnd(seconds) {
    return Number.isInteger(seconds) && seconds >= 30 && seconds <= 180 && seconds % 15 === 0;
}
function resetEpisodeControls() {
    $('#switch-anime-player').hidden = true;
    clearTimeout(sourceSession?.animeTimeout);
    sourceSession?.mapping?.abort();
    stopSourceChecks();
    $('#resume-choice').hidden = true;
    $('#player-insights').hidden = true;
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
function nextEpisodeTarget() {
    if (playbackData?.type !== 'tv' || !playbackStarted || !latestPlaybackTime || !sourceSession
        || sourceSession.cancelledNext || (activeParty && !activeParty.is_host)) return;
    const remaining = Math.ceil(latestPlaybackTime.duration - latestPlaybackTime.position);
    if (latestPlaybackTime.duration <= 20 || remaining > 20) return;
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
function playerIsFullscreen() {
    const screen = document.fullscreenElement;
    return Boolean(screen && (screen === $('#player-screen') || screen === $('#cinesrc-player')));
}
function activeIntro() {
    const intro = sourceSession?.intro;
    if (intro?.status === 'timed' && Number.isFinite(intro.start) && Number.isFinite(intro.end)
        && intro.start >= 0 && latestPlaybackTime?.position >= intro.start && latestPlaybackTime.position < intro.end
        && intro.end < latestPlaybackTime.duration && playerIsFullscreen()) return intro;
}
function updateEpisodeControls() {
    const next = sourceSession?.origin === animeOrigin ? null : nextEpisodeTarget();
    const prompt = $('#up-next');
    if (prompt.hidden !== !next) prompt.hidden = !next;
    if (next) {
        const text = `Next episode · ${Math.max(0,next.remaining)}s`;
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
    const disabled = (!timed && !validIntroEnd(target)) || target <= latestPlaybackTime.position || target >= latestPlaybackTime.duration;
    if ($('#skip-intro').disabled !== disabled) $('#skip-intro').disabled = disabled;
}
function chooseResume(restart) {
    if ($('#resume-choice').hidden || !sourceSession || !playbackData) return;
    const progress = sourceSession.progress;
    mountPlayer(restart ? {...progress,position:0} : progress, null, true);
}
$('#resume-continue').addEventListener('click', () => chooseResume(false));
$('#resume-restart').addEventListener('click', () => chooseResume(true));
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
        ? {lang:'sub',autoplay:play,t:String(position),hasNext:'0',hasPrev:'0'}
        : {theme:'royal',autoplay:play,autonext:'0',startAt:String(position)});
    playbackPlaying = playbackStarted = playerReady = false;
    $('#up-next').hidden = true;
    $('#intro-controls').hidden = true;
    insertPlayer(url);
    const button = $('#switch-anime-player');
    button.textContent = primary ? 'Switch to AniSrc' : 'Switch to AniEmbed';
    button.hidden = false;
    if (primary) {
        session.animeTimeout = setTimeout(() => {
            if (!playerReady && !playbackStarted) useAnimeBackup(session);
        }, 5000);
    }
}
$('#switch-anime-player').addEventListener('click', () => {
    if (!isAnime() || !sourceSession?.match || sourceSession.mapping.signal.aborted) return;
    selectedAnimeOrigin = sourceSession.origin === animeOrigin ? animeBackupOrigin : animeOrigin;
    const position = Math.floor(latestPlaybackTime?.position ?? sourceSession.position);
    insertAnimePlayer(sourceSession, selectedAnimeOrigin, playbackPlaying, position);
});
function animeUnavailable(session) {
    if (session !== sourceSession || !playbackData) return;
    clearTimeout(session.animeTimeout);
    session.mapping?.abort();
    $('#player-frame').innerHTML = '';
    $('#player-status').textContent = 'Anime playback unavailable. Please try again.';
    $('#retry-player').hidden = false;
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
            const response = await fetch('/playback/anime/' + path, {headers:{Accept:'application/json'},signal:session.mapping.signal});
            if (!response.ok) throw new Error('Anime unavailable');
            match = await response.json();
            if (session !== sourceSession || session.mapping.signal.aborted) return;
            if (!Number.isSafeInteger(match.id) || match.id < 1 || !Number.isSafeInteger(match.episode) || match.episode < 1) throw new Error('Invalid anime mapping');
            playbackData.animeMapping = {path,match};
        }
        clearTimeout(session.animeTimeout);
        Object.assign(session, {match,autoplay,position});
        insertAnimePlayer(session, preferredAnimeOrigin(), autoplay, position);
    } catch (error) {
        if (error.name !== 'AbortError') animeUnavailable(session);
    }
}
function mountPlayer(progress, retry = null, resumeChosen = false) {
    if (!playbackData) return;
    if (playbackData.type === 'tv') {
        playbackSeason = Number($('#player-season').value);
        if (!selectedSeason() || !seasonEpisodes.some(episode => episode.number === playbackEpisode)) return;
    }
    resetEpisodeControls();
    $('#retry-player').hidden = true;
    const previous = retry ? sourceSession : null;
    const preferred = isAnime() ? null : retry ? retry.backup : firstServer;
    sourceSession = newSourceSession(preferred, progress);
    sourceSession.introStatus = previous?.introStatus;
    sourceSession.retryCount = previous ? previous.retryCount + 1 : 0;
    sourceSession.attempted = new Set(previous?.attempted);
    if (previous?.id) sourceSession.attempted.add(previous.id.toLowerCase());
    if (preferred) sourceSession.attempted.add(preferred.toLowerCase());
    sourceSession.resume = Boolean(resumeChosen || retry?.resume || previous?.resume);
    const isGuest = Boolean(activeParty && !activeParty.is_host);
    playerPartyCode = isGuest ? activeParty.code : null;
    const advance = sourceSession.resume || (playbackData.type === 'tv' && progress?.autoplay === true);
    const sameEpisode = playbackData.type === 'movie' || (progress?.season === playbackSeason && progress?.episode === playbackEpisode);
    const startPosition = sameEpisode && Number.isFinite(progress?.position) && progress.position >= 0 && progress.position < 604800 ? Math.floor(progress.position) : 0;
    latestPlaybackTime = sameEpisode && Number.isFinite(progress?.position) && progress.position > 0 ? {position:Math.floor(progress.position), duration:progress.duration || 0} : null;
    lastProgressWrite = 0;
    playbackStarted = false;
    playbackPlaying = false;
    playerReady = false;
    lastHistoryWrite = 0;
    if (!retry && !activeParty && !advance && startPosition > 10
        && window.matchMedia('(max-width: 700px), (max-height: 500px), (pointer: coarse)').matches) {
        const hours = Math.floor(startPosition / 3600);
        const minutes = Math.floor(startPosition / 60) % 60;
        const seconds = String(startPosition % 60).padStart(2,'0');
        const time = hours ? hours + ':' + String(minutes).padStart(2,'0') + ':' + seconds : minutes + ':' + seconds;
        $('#player-frame').innerHTML = '';
        $('#player-status').textContent = '';
        $('#resume-label').textContent = 'Resume from ' + time + '?';
        $('#resume-choice').hidden = false;
        renderPartyBar();
        return;
    }
    const autoplay = isGuest ? activeParty.is_playing : advance;
    if (isAnime()) return mountAnime(sourceSession, autoplay, startPosition);
    const url = new URL(playerOrigin + '/embed/' + playbackData.type + '/' + playbackData.id);
    if (preferred) {
        url.searchParams.set('prioritize', 'true');
        url.searchParams.set('lastserver', preferred);
    }
    url.searchParams.set('color', '#9959ff');
    url.searchParams.set('autoplay', String(autoplay));
    if (isGuest || advance) url.searchParams.set('continueprompt', 'false');
    url.searchParams.set('autonext', 'false');
    url.searchParams.set('back', 'close');
    if (playbackData.type === 'tv') {
        url.searchParams.set('autoskip', 'false');
        const introEnd = read(introPreferenceKey(), 90);
        $('#intro-end').value = String(validIntroEnd(introEnd) ? introEnd : 90);
        url.searchParams.set('s', String(playbackSeason));
        url.searchParams.set('e', String(playbackEpisode));
    }
    if (isGuest || startPosition > 10 || (retry && startPosition)) url.searchParams.set('t', String(startPosition));
    insertPlayer(url, retry);
    startDiscovery(sourceSession);
    checkIntroMetadata();
}
function insertPlayer(url, retry = null) {
    const provider = animeProviders.get(url.origin) ?? 'CineSrc';
    $('#playback-provider').textContent = 'Playback provided by ' + provider + '.';
    $('#player-frame').innerHTML = `<iframe id="cinesrc-player" src="${escapeHtml(url.href)}" title="${escapeHtml(playbackTitle.title)} video player" allow="autoplay; fullscreen; picture-in-picture" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-presentation"></iframe>`;
    if (activeParty && !activeParty.is_host) $('#player-status').textContent = `Following ${activeParty.host_name}’s watch party.`;
    else if (isAnime()) $('#player-status').textContent = 'Press play in ' + provider + ' to start.';
    else if (retry?.backup) $('#player-status').textContent = 'Requesting ' + sourceLabel(retry.backup) + ' · Press play if prompted.';
    else $('#player-status').innerHTML = '<span class="playback-instruction">Press play in the player. If a source fails, try another server inside the player.</span>';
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
            const {player_info:info,player_status:status,player_progress:percent,player_duration:duration} = data.data ?? {};
            if (Number(info?.anilist) !== sourceSession.match.id || Number(info?.episode) !== sourceSession.match.episode) return;
            const type = {playing:playbackPlaying ? 'timeupdate' : 'play',paused:'pause',completed:'ended',seeked:'seeked'}[status];
            if (typeof type !== 'string' || !Number.isFinite(percent) || percent < 0 || percent > 100 || !Number.isFinite(duration)) return;
            return handlePlaybackEvent(type, {currentTime:duration * percent / 100,duration});
        }
        if (event.origin !== animeOrigin || data.source !== 'aniembed' || data.version !== 1 || data.type !== 'event') return;
        if (data.name === 'error') return useAnimeBackup(sourceSession);
        const type = {ready:'loadedmetadata',play:'play',progress:'timeupdate',pause:'pause',ended:'ended',seeked:'seeked'}[data.name];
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
    if (event.origin !== playerOrigin) return;
    if (data.type === 'cinesrc:close') { closePlayer(); return; }
    const firstAttempt = !activeParty && !playbackStarted && sourceSession?.preferred === firstServer && !sourceSession.switched;
    if (sourceSession?.discoveryTimer != null && (['cinesrc:ready','cinesrc:loadedmetadata','cinesrc:play','cinesrc:pause','cinesrc:seeking'].includes(data.type)
        || (data.type === 'cinesrc:timeupdate' && data.currentTime > 0))) {
        stopDiscovery();
    }
    // CineSrc can select an alternate source without sending a separate error.
    if (data.type === 'cinesrc:sourceused') {
        const selected = Number.isSafeInteger(data.sourceId) ? String(data.sourceId) : data.sourceId;
        if (validSourceId(selected)) {
            stopDiscovery();
            const backup = !playerReady && !playbackStarted && !sourceSession?.id
                && !sameSource(selected.trim(),sourceSession?.preferred) && nextRankedBackup(sourceSession);
            if (backup && !sameSource(backup,selected.trim())) {
                mountPlayer(sourceSession.progress, {backup});
                return;
            }
        }
    }
    if (data.type === 'cinesrc:error') {
        const recover = sourceSession?.started && playbackPlaying && latestPlaybackTime && !sourceSession.seeking;
        const backup = !document.hidden && (!sourceSession?.started || recover) && nextRankedBackup(sourceSession);
        const progress = recover ? {...latestPlaybackTime,season:playbackSeason,episode:playbackEpisode} : sourceSession?.progress;
        resetEpisodeControls();
        const failed = sourceSession?.id;
        if (failed) {
            sourceSession.attempted?.add(failed.toLowerCase());
            sourceSession.id = null;
            updateSourceIndicator();
        }
        if (backup || (firstAttempt && !document.hidden)) {
            mountPlayer(progress, {backup, resume:playbackPlaying});
            return;
        }
        $('#player-status').textContent = 'The provider couldn’t play this source. Try another server inside the player.';
        return;
    }
    const session = sourceSession;
    trackSourcePlayback(data);
    if (session !== sourceSession) return;
    if (data.type === 'cinesrc:nextepisode' && playbackData.type === 'tv') {
        if (activeParty && !activeParty.is_host) {
            if (data.internalNavigation) mountPlayer(guestPartyProgress(activeParty));
            return;
        }
        if (data.internalNavigation) followPlayerEpisode(data.season, data.episode);
        else navigatePlayerEpisode(data.season,data.episode);
        return;
    }
    if (data.type === 'cinesrc:skipintro' && playbackData.type === 'tv') {
        if (!Number.isFinite(data.time) || data.time < 0 || data.time >= 604800) return;
        if (sourceSession) {
            sourceSession.start = null;
            sourceSession.nativeIntroUsed = true;
        }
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
    if (Number.isFinite(data.currentTime) && Number.isFinite(data.duration) && data.duration > 0 && data.duration < 604800 && data.currentTime >= 0 && data.currentTime <= data.duration + 1) {
        latestPlaybackTime = {position:data.currentTime, duration:data.duration};
    }
    if (type === 'loadedmetadata') {
        playerReady = true;
        syncGuestPlayback(true);
    }
    if (type === 'play') {
        playbackStarted = true;
        playbackPlaying = true;
        if (!isAnime()) {
            scheduleSourceCheck();
            $('#player-insights').hidden = false;
            updateSourceIndicator();
        }
        $('#player-status').textContent = 'Now playing · ' + (animeProviders.get(sourceSession?.origin) ?? 'CineSrc');
        if (activeParty?.is_host) pushPartyState();
    }
    if (type === 'pause' || type === 'ended') {
        stopSourceChecks();
        playbackPlaying = false;
        if (activeParty?.is_host) pushPartyState();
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
    if (activeParty?.is_host && type === 'timeupdate') {
        pushPartyState();
    }
}
function persistPlaybackProgress(ended = false, syncHistory = false) {
    if (!playbackData || !latestPlaybackTime || (activeParty && !activeParty.is_host)) return;
    const progress = playbackProgress();
    const finished = ended || (latestPlaybackTime.duration > 0 && latestPlaybackTime.position / latestPlaybackTime.duration > .95);
    progress[playerProgressKey()] = {...latestPlaybackTime,position:finished ? 0 : latestPlaybackTime.position,season:playbackSeason,episode:playbackEpisode,updatedAt:Date.now()};
    write('void.playback.v1', progress);
    lastProgressWrite = Date.now();
    if (playbackStarted && latestPlaybackTime.position >= 5 && latestPlaybackTime.duration >= 5 && typeof queueWatchHistory === 'function' && (syncHistory || Date.now() - lastHistoryWrite >= 30000)) {
        lastHistoryWrite = Date.now();
        queueWatchHistory(playbackProfileId, playbackTitle, {
            position:Math.min(Math.floor(latestPlaybackTime.position),Math.floor(latestPlaybackTime.duration)), duration:Math.floor(latestPlaybackTime.duration),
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
function renderPartyRoster() {
    const drawer = $('#party-drawer');
    if (!drawer) return;
    if (!activeParty) {
        drawer.hidden = true;
        return;
    }
    drawer.hidden = false;
    if (invitedPartyCode !== activeParty.code) {
        invitedPartyCode = activeParty.code;
        invitedProfileIds = new Set();
        $('#toggle-room-controls').setAttribute('aria-expanded', 'false');
        $('#toggle-participants').setAttribute('aria-expanded', 'false');
    }
    const members = Array.isArray(activeParty.members) && activeParty.members.length
        ? activeParty.members
        : [{id: activeProfile?.id || 'me', name: activeProfile?.name || 'You', avatar: activeProfile?.avatar || 'violet'}];
    const countEl = $('#party-drawer-count');
    if (countEl) countEl.textContent = String(members.length);
    $('#mobile-party-count').textContent = String(members.length);
    const roster = $('#party-roster');
    if (roster) {
        replaceChangedMarkup(roster, members.map(member => {
            const isHostMember = member.id === activeParty.host_profile_id || (activeParty.is_host && member.id === activeProfile?.id);
            const isYou = member.id === activeProfile?.id;
            const roleLabel = isHostMember ? 'Host · Controlling playback' : 'Synced · Following host';
            return `<li class="party-roster-item"><span class="party-roster-avatar avatar-${avatarClass(member)}">${escapeHtml(avatarFor(member))}</span><div class="party-roster-meta"><strong>${escapeHtml(member.name)}${isYou ? ' (You)' : ''}</strong><span>${roleLabel}</span></div><span class="party-roster-dot${isHostMember ? ' is-host' : ''}" aria-hidden="true"></span></li>`;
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
                const label = joined ? `${profile.name} · In room` : sent ? `${profile.name} · Sent` : `＋ ${profile.name}`;
                return `<button type="button" class="party-quick-chip${sent || joined ? ' is-invited' : ''}" data-quick-invite="${escapeHtml(profile.id)}" ${joined ? 'disabled' : ''}>${escapeHtml(label)}</button>`;
            }).join(''));
        }
    }
}
function renderLivePartiesStrip() {
    const strip = $('#live-parties-strip');
    const cards = $('#live-parties-cards');
    if (!strip || !cards) return;
    const visibleInvitations = partyInvitations.filter(invitation => invitation.code !== activeParty?.code);
    const show = Boolean(activeProfile && page === 'Discover' && !query);
    strip.hidden = !show;
    if (!show) return;
    let markup;
    if (visibleInvitations.length) {
        markup = visibleInvitations.map(invitation => `<article class="live-party-card"><div class="live-party-info"><strong>${escapeHtml(invitation.title)}</strong><span>Hosted by ${escapeHtml(invitation.host_name)} · Room #${escapeHtml(invitation.code)}</span></div><button type="button" class="primary" data-live-join="${escapeHtml(invitation.code)}">Join #${escapeHtml(invitation.code.slice(0, 6))}</button></article>`).join('');
    } else if (activeParty) {
        markup = `<article class="live-party-card"><div class="live-party-info"><strong>${escapeHtml(activeParty.title?.title || 'Active Watch Party')}</strong><span>Room #${escapeHtml(activeParty.code)} · ${activeParty.is_host ? 'You are hosting' : 'Hosted by ' + escapeHtml(activeParty.host_name)}</span></div><button type="button" class="primary" data-live-return="1">Return to Room</button></article>`;
    } else {
        markup = `<article class="live-party-card"><div class="live-party-info"><strong>Start a Synchronized Watch Party</strong><span>Open any movie or series and click “＋ Watch party” to invite profiles</span></div></article>`;
    }
    replaceChangedMarkup(cards, markup);
}
function renderPartyBar() {
    if (activeParty) stopDiscovery();
    $('#mobile-party-start').hidden = Boolean(activeParty);
    $('#mobile-party-start').disabled = partyBusy;
    const locked = Boolean(activeParty && !activeParty.is_host);
    $('#player-season').disabled = locked;
    renderPartyInvitations();
    $('#party-invite').hidden = !activeParty?.is_host;
    $('#party-invite').disabled = !profiles.some(profile => profile.id !== activeProfile?.id);
    if (!activeParty?.is_host) {
        $('#party-invite-form').hidden = true;
        $('#party-invite').setAttribute('aria-expanded', 'false');
    }
    if (!activeParty) {
        $('#party-bar').hidden = true;
        $('#party-start').hidden = false;
        $('#party-start').disabled = partyBusy;
        if ($('#party-room-code')) $('#party-room-code').hidden = true;
        renderPartyRoster();
        return;
    }
    const isHost = Boolean(activeParty.is_host);
    $('#mobile-party-role').textContent = isHost ? 'Host' : 'Guest';
    const members = Array.isArray(activeParty.members) ? activeParty.members : [];
    $('#party-start').hidden = true;
    $('#party-bar').hidden = false;
    $('#party-role-badge').textContent = isHost ? 'ADMIN · HOST' : 'GUEST · LOCKED';
    const roomCodeEl = $('#party-room-code');
    if (roomCodeEl) {
        roomCodeEl.textContent = '#' + activeParty.code;
        roomCodeEl.hidden = !activeParty.code;
    }
    $('#party-summary').textContent = isHost
        ? `Room ${activeParty.code} · Only you can change or control the movie.`
        : `Hosted by ${activeParty.host_name} · Only the host can change or manipulate the movie.`;
    $('#party-members').textContent = `${members.length || 1} watching`;
    $('#party-sync').hidden = isHost;
    const endLabel = isHost ? 'End party' : 'Leave party';
    $('#party-end-label').textContent = endLabel;
    $('#party-end').setAttribute('aria-label', endLabel);
    $('#party-end').title = endLabel;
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
    if (!open) invitationPanelPinned = false;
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
function togglePartyInviteForm() {
    if (!activeParty?.is_host) return;
    const form = $('#party-invite-form');
    form.hidden = !form.hidden;
    $('#party-invite').setAttribute('aria-expanded', String(!form.hidden));
    if (form.hidden) return;
    const select = $('#party-invite-profile');
    select.innerHTML = '<option value="">Choose a profile</option>' + profiles.filter(profile => profile.id !== activeProfile.id)
        .map(profile => `<option value="${escapeHtml(profile.id)}">${escapeHtml(profile.name)}</option>`).join('');
    $('#party-invite-status').textContent = '';
    select.focus();
}
async function sendPartyInvitation(event) {
    event.preventDefault();
    const profileId = $('#party-invite-profile').value;
    const submit = $('#party-invite-send');
    if (!activeParty?.is_host || !profileId || submit.disabled) return;
    const code = activeParty.code;
    const status = $('#party-invite-status');
    submit.disabled = true;
    status.textContent = '';
    try {
        await profileRequest('/party/' + encodeURIComponent(code) + '/invitations', 'PUT', {profile_id:profileId});
        if (activeParty?.code === code) {
            invitedProfileIds.add(profileId);
            status.textContent = 'Invitation sent.';
            renderPartyRoster();
        }
    } catch (error) {
        if (activeParty?.code === code) status.textContent = error.status === 404 ? 'This watch party has ended.' : error.message;
    } finally {
        submit.disabled = false;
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
            notify('Invite link copied: ' + link);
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
        renderPartyBar();
        renderEpisodeTiles();
        schedulePartyPoll();
        await copyPartyInviteLink();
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
    if (!activeParty || !activeProfile || partyBusy) return;
    if (partyPollRequest) {
        await partyPollRequest;
        if (forceSync) return pollWatchParty(true);
        return;
    }
    partyPollRequest = refreshWatchParty(forceSync);
    try {
        await partyPollRequest;
    } finally {
        partyPollRequest = null;
    }
}
async function refreshWatchParty(forceSync) {
    const code = activeParty.code;
    try {
        const result = await profileRequest('/party/' + encodeURIComponent(code), 'GET');
        if (!activeParty || activeParty.code !== code) return;
        if (!activeParty.is_host) activeParty = result.party;
        else activeParty.members = result.party.members;
        renderPartyBar();
        if (!activeParty.is_host) {
            await applyPartyToPlayer(activeParty, forceSync);
        }
    } catch (error) {
        if (activeParty?.code === code && error.status === 404) {
            stopPartyPolling();
            if (!activeParty.is_host) closePlayer(false);
            activeParty = null;
            partyInvitations = partyInvitations.filter(invitation => invitation.code !== code);
            renderPartyBar();
            renderEpisodeTiles();
            notify('The watch party has ended.');
        }
    }
}
async function leaveWatchParty(silent = false) {
    if (!activeParty) return;
    const party = activeParty;
    if (party.is_host) {
        const endButton = $('#party-end');
        if (endButton.disabled) return;
        endButton.disabled = true;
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
            endButton.disabled = false;
        }
    }
    if (activeParty?.code !== party.code) return;
    stopPartyPolling();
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
$('#close-player').addEventListener('click', () => closePlayer());
$('#player').addEventListener('cancel', event => { event.preventDefault(); closePlayer(); });
$('#episode-tiles').addEventListener('click', event => {
    const button = event.target.closest('[data-episode]');
    if (button && !button.disabled) playSelectedEpisode(Number(button.dataset.episode),playbackProgress()[playerProgressKey()]);
});
$('#player-season').addEventListener('change', () => {
    if (Number($('#player-season').value) === playbackSeason) return;
    if (activeParty && !activeParty.is_host && !applyingPartyState) {
        $('#player-season').value = String(playbackSeason);
        notify('Only the watch party admin can change the season.');
        return;
    }
    persistPlaybackProgress(false,true);
    loadSeasonEpisodes();
});
$('#retry-episodes').addEventListener('click', () => activeParty && !activeParty.is_host ? pollWatchParty(true) : loadSeasonEpisodes(null, false, playbackEpisode > 0));
$('#retry-player').addEventListener('click', () => {
    if (isAnime() && playbackData && sourceSession) {
        const position = latestPlaybackTime ? {...latestPlaybackTime,season:playbackSeason,episode:playbackEpisode} : sourceSession.progress;
        return mountPlayer(activeParty && !activeParty.is_host ? guestPartyProgress(activeParty) : position, null, true);
    }
    return activeParty && !activeParty.is_host ? pollWatchParty(true) : openPlayer(playbackTitle.id);
});
$('#party-start').addEventListener('click', startWatchParty);
$('#mobile-party-start').addEventListener('click', startWatchParty);
$('#try-backup').addEventListener('click', () => tryRankedBackup(sourceSession));
$('#profile-insights').addEventListener('click', () => {
    closeProfileMenu();
    $('#switch-profile').focus();
    openServerInsights();
});
$('#player-insights').addEventListener('click', openServerInsights);
$('#close-insights').addEventListener('click', () => $('#server-insights').close());
$('#reset-rankings').addEventListener('click', () => {
    $('#reset-rankings').hidden = true;
    $('#confirm-rankings').hidden = false;
    $('#keep-rankings').focus();
});
$('#keep-rankings').addEventListener('click', () => {
    $('#confirm-rankings').hidden = true;
    renderServerInsights();
    $('#reset-rankings').focus();
});
$('#clear-rankings').addEventListener('click', () => {
    if (!activeProfile || !$('#server-insights').open || $('#confirm-rankings').hidden) return;
    try {
        localStorage.setItem(sourceHistoryKey(activeProfile.id), '[]');
        localStorage.setItem(titleHistoryKey(activeProfile.id), '[]');
        unsavedSourceHistory.delete(titleHistoryKey(activeProfile.id));
        unsavedSourceHistory.delete(sourceHistoryKey(activeProfile.id));
        if (sourceSession && playbackProfileId === activeProfile.id) {
            sourceSession.start = null;
            sourceSession.measured.clear();
        }
        $('#insights-feedback').textContent = 'CineSrc rankings cleared.';
    } catch {
        $('#insights-feedback').textContent = 'Couldn’t clear CineSrc rankings. Check browser storage.';
    }
    $('#confirm-rankings').hidden = true;
    updateSourceIndicator();
    $('#close-insights').focus();
});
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
        frame.postMessage({type:'cinesrc:command',command,args},playerOrigin);
    } else if (sourceSession?.origin === animeOrigin) {
        frame.postMessage({source:'aniembed',version:1,type:'command',name:command,requestId:crypto.randomUUID(),
            data:command === 'seek' ? {time:args[0]} : {}},animeOrigin);
    }
}
$('#skip-intro').addEventListener('click', () => {
    updateEpisodeControls();
    if ($('#intro-controls').hidden || $('#skip-intro').disabled) return;
    const target = activeIntro()?.end ?? Number($('#intro-end').value);
    const iframe = $('#cinesrc-player');
    if (!iframe?.contentWindow) return;
    sendPlayerCommand('seek',[target]);
    if (sourceSession) sourceSession.start = null;
    iframe.focus();
});
function syncFullscreenControls() {
    const overlay = $('#episode-overlay');
    // The embedded player's own fullscreen action puts the iframe above its siblings.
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
for (const selector of ['#toggle-room-controls', '#toggle-participants']) {
    const button = $(selector);
    button.addEventListener('click', () => button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true')));
}
$('#party-invite').addEventListener('click', togglePartyInviteForm);
$('#party-invite-form').addEventListener('submit', sendPartyInvitation);
$('#party-notification-toggle').addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse' && $('#profile-menu').hidden) showInvitationPanel(true);
});
$('#party-notifications').addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse' && !invitationPanelPinned && !$('#party-invitations').contains(document.activeElement)) showInvitationPanel(false);
});
$('#party-notification-toggle').addEventListener('click', () => {
    invitationPanelPinned = !invitationPanelPinned;
    showInvitationPanel(invitationPanelPinned);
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
$('#party-sync').addEventListener('click', () => pollWatchParty(true));
$('#party-end').addEventListener('click', () => leaveWatchParty(false));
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
    if (sourceSession) sourceSession.start = sourceSession.requestedAt = null;
    if (document.hidden) {
        if (sourceSession) sourceSession.resumeDiscovery = sourceSession.discoveryTimer != null;
        stopSourceChecks();
    } else {
        if (sourceSession?.resumeDiscovery) startDiscovery(sourceSession);
        scheduleSourceCheck();
    }
    if (!document.hidden && invitationPollTimer && invitationPollController && !invitationPollController.signal.aborted) pollPartyInvitations();
    if (!document.hidden && activeParty) {
        pollWatchParty();
        schedulePartyPoll();
    }
});
