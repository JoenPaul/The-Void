let releaseMovies = [], releaseIndex = 0, releaseTimer, releasePaused = false, releaseHovered = false, releaseFocused = false, releasesLoading = false;
const releaseMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const releaseIntervalMs = 8000;

function canRotateReleases() {
    return releaseMovies.length > 1 && !releasePaused && !releaseHovered && !releaseFocused && !releaseMotion.matches
        && !document.hidden && !$('.hero').hidden && !['#profiles','#details','#player'].some(selector => $(selector).open);
}
function refreshReleaseRotation() {
    clearTimeout(releaseTimer);
    if (canRotateReleases()) releaseTimer = setTimeout(() => { if (canRotateReleases()) changeRelease(1); }, releaseIntervalMs);
}
function showRelease(index) {
    if (!releaseMovies.length) return;
    releaseIndex = ((index % releaseMovies.length) + releaseMovies.length) % releaseMovies.length;
    const track = $('#release-track');
    track.classList?.add('is-transitioning');
    track.style.transform = `translateX(-${releaseIndex * 100}%)`;
    track.querySelectorAll('.release-slide').forEach((slide, position) => {
        slide.inert = position !== releaseIndex;
        slide.setAttribute('aria-hidden', String(position !== releaseIndex));
    });
    $('#release-dots').querySelectorAll('button').forEach((button, position) => button.setAttribute('aria-current', String(position === releaseIndex)));
    $('#release-count').textContent = `${String(releaseIndex + 1).padStart(2, '0')} / ${String(releaseMovies.length).padStart(2, '0')}`;
    refreshReleaseRotation();
}
function changeRelease(direction) { showRelease(releaseIndex + direction); }

function renderReleases() {
    $('#release-track').innerHTML = releaseMovies.map((movie, index) => {
        const image = typeof movie.backdrop === 'string' && /^https:\/\/image\.tmdb\.org\//.test(movie.backdrop) ? movie.backdrop : null;
        const genresText = (movie.genres || []).slice(0, 3).join(', ');
        return `<article class="release-slide" aria-roledescription="slide" aria-label="${index + 1} of ${releaseMovies.length}: ${escapeHtml(movie.title)}" ${index ? 'inert aria-hidden="true"' : ''}>
            ${image ? `<img class="release-art" src="${escapeHtml(image)}" alt="" ${index ? 'loading="lazy"' : 'fetchpriority="high"'}>` : ''}<div class="hero-shade"></div>
            <div class="hero-content">
                <h1>${escapeHtml(movie.title)}</h1>
                <div class="metadata">
                    ${movie.rating && movie.rating !== '—' ? `<span class="rating-inline tabular-nums">${cinemaIcon('star')}${escapeHtml(movie.rating)} TMDB</span><span aria-hidden="true">·</span>` : ''}
                    <span>${escapeHtml(movie.release_date ? String(movie.release_date).slice(0, 4) : movie.year)}</span>
                    <span aria-hidden="true">·</span>
                    <span>Movie</span>
                    ${genresText ? `<span class="meta-sep-genres" aria-hidden="true">·</span><span class="meta-genres">${escapeHtml(genresText)}</span>` : ''}
                </div>
                <p class="hero-description">${escapeHtml(movie.description)}</p>
                <div class="hero-buttons">
                    <button type="button" class="primary" data-release-watch="${escapeHtml(movie.id)}">${cinemaIcon('play')}<span>Watch now</span></button>
                    <button type="button" class="secondary" data-release-party="${escapeHtml(movie.id)}">${cinemaIcon('plus')}<span>Watch party</span></button>
                    <button type="button" class="secondary hero-save" data-save-title="${escapeHtml(movie.id)}">${cinemaIcon('bookmark')}<span class="btn-label">My list</span></button>
                    <button type="button" class="ghost" data-release="${escapeHtml(movie.id)}" aria-label="Details for ${escapeHtml(movie.title)}">${cinemaIcon('info')}<span class="btn-label">Details</span></button>
                </div>
            </div>
        </article>`;
    }).join('');
    $('#release-track').querySelectorAll('[data-release]').forEach(button => button.addEventListener('click', () => showDetails(button.dataset.release)));
    $('#release-track').querySelectorAll('[data-release-watch]').forEach(button => button.addEventListener('click', () => openPlayer(button.dataset.releaseWatch)));
    $('#release-track').querySelectorAll('[data-release-party]').forEach(button => button.addEventListener('click', () => typeof openAndStartWatchParty === 'function' ? openAndStartWatchParty(button.dataset.releaseParty) : openPlayer(button.dataset.releaseParty)));
    bindSaveButtons($('#release-track'));
    $('#release-track').querySelectorAll('img').forEach(image => image.addEventListener('error', () => image.remove(), {once:true}));
    $('#release-dots').innerHTML = releaseMovies.map((movie, index) => `<button type="button" aria-label="Show release ${index + 1}: ${escapeHtml(movie.title)}" data-slide="${index}" aria-current="false"></button>`).join('');
    $('#release-dots').querySelectorAll('button').forEach(button => button.addEventListener('click', () => showRelease(Number(button.dataset.slide))));
    ['#release-previous','#release-next','#release-pause'].forEach(selector => $(selector).disabled = releaseMovies.length < 2);
    showRelease(0);
}

async function loadReleases() {
    if (releasesLoading) return;
    releasesLoading = true;
    $('#retry-releases').hidden = true;
    $('#release-status').textContent = 'Finding the latest releases…';
    try {
        const response = await fetch('/releases', {headers:{Accept:'application/json'}});
        if (!response.ok) throw new Error('Releases unavailable');
        const data = await response.json();
        if (data.source !== 'tmdb' || !Array.isArray(data.results)) throw new Error('Invalid releases');
        releaseMovies = data.results.slice(0, 6);
        releaseMovies.forEach(movie => titleIndex.set(movie.id, movie));
        if (!releaseMovies.length) {
            $('#release-status').textContent = 'No recent releases are available right now.';
            $('#retry-releases').hidden = false;
            return;
        }
        renderReleases();
    } catch {
        $('#release-status').textContent = 'New releases couldn’t load. Please try again.';
        $('#retry-releases').hidden = false;
    } finally { releasesLoading = false; }
}

$('#release-track')?.addEventListener('transitionend', () => $('#release-track')?.classList?.remove('is-transitioning'));
$('#release-next').addEventListener('click', () => changeRelease(1));
$('#release-previous').addEventListener('click', () => changeRelease(-1));
$('#release-pause').addEventListener('click', () => {
    releasePaused = !releasePaused;
    $('#release-pause').innerHTML = cinemaIcon(releasePaused ? 'play' : 'pause');
    $('#release-pause').setAttribute('aria-label', releasePaused ? 'Play carousel' : 'Pause carousel');
    refreshReleaseRotation();
});
$('#retry-releases').addEventListener('click', loadReleases);
$('.hero').addEventListener('mouseenter', () => { releaseHovered = true; refreshReleaseRotation(); });
$('.hero').addEventListener('mouseleave', () => { releaseHovered = false; refreshReleaseRotation(); });
$('.hero').addEventListener('focusin', () => { releaseFocused = true; refreshReleaseRotation(); });
$('.hero').addEventListener('focusout', event => { releaseFocused = $('.hero').contains(event.relatedTarget); refreshReleaseRotation(); });
document.addEventListener('visibilitychange', refreshReleaseRotation);
releaseMotion.addEventListener('change', refreshReleaseRotation);
['#profiles','#details','#player'].forEach(selector => $(selector).addEventListener('close', refreshReleaseRotation));
loadReleases();
