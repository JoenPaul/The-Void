<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="theme-color" content="#09080d">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    <title>The Void — Find your next obsession</title>
    <link rel="icon" href="{{ asset('favicon.ico') }}?v=1" sizes="16x16 32x32 48x48">
    <link rel="icon" href="{{ asset('favicon.svg') }}?v=1" type="image/svg+xml" sizes="any">
    <link rel="apple-touch-icon" href="{{ asset('apple-touch-icon.png') }}?v=1" sizes="180x180">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@400;500;600;700&display=swap">
    <link rel="preconnect" href="https://image.tmdb.org" crossorigin>
    <link id="player-connection" rel="dns-prefetch" href="https://bingeapi.st">
    <link rel="stylesheet" href="{{ asset('css/cinema.css') }}?v={{ @filemtime(public_path('css/cinema.css')) }}">
    <script src="{{ asset('js/cinema.js') }}?v={{ @filemtime(public_path('js/cinema.js')) }}" defer></script>
    <script src="{{ asset('js/profile-security.js') }}?v={{ @filemtime(public_path('js/profile-security.js')) }}" defer></script>
    <script src="{{ asset('js/history.js') }}?v={{ @filemtime(public_path('js/history.js')) }}" defer></script>
    <script src="{{ asset('js/releases.js') }}?v={{ @filemtime(public_path('js/releases.js')) }}" defer></script>
    <script src="{{ asset('js/playback.js') }}?v={{ @filemtime(public_path('js/playback.js')) }}" defer></script>
</head>
<body>
    <a class="skip-link" href="#browse">Skip to content</a>
    <header>
        <a class="brand" href="/" aria-label="The Void home"><span class="brand-icon" aria-hidden="true">V</span><span>THE VOID<span class="brand-dot" aria-hidden="true">.</span></span></a>
        <nav class="browse-nav" aria-label="Main navigation">
            <button type="button" class="nav-link active" data-page="Discover" aria-current="page"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m16 8-2 6-6 2 2-6 6-2Z"/></svg><span>Discover</span></button>
            <button type="button" class="nav-link" data-page="Movies" aria-current="false"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 5v14M16 5v14"/></svg><span>Movies</span></button>
            <button type="button" class="nav-link" data-page="Series" aria-current="false"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="18" height="12" rx="2"/><path d="M8 3v4M16 3v4"/></svg><span>Series</span></button>
            <button type="button" class="nav-link" data-page="My list" aria-current="false"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12v17l-6-4-6 4V4Z"/></svg><span>My list</span></button>
        </nav>
        <div class="header-actions">
            <label class="search">
                <svg class="ui-icon search-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
                <input id="search" type="search" maxlength="100" placeholder="Search titles…" aria-label="Search titles">
                <button id="search-clear" class="search-clear" type="button" aria-label="Clear search" hidden><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
                <kbd class="search-kbd" aria-hidden="true">/</kbd>
            </label>
            <div id="party-notifications" hidden>
                <button id="party-notification-toggle" type="button" aria-label="Watch party invitations" aria-expanded="false" aria-controls="party-invitations">
                    <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/></svg>
                    <span id="party-invitation-count" aria-hidden="true" hidden></span>
                </button>
                <section id="party-invitations" aria-labelledby="party-invitations-title" hidden>
                    <div class="invitations-header">
                        <h2 id="party-invitations-title">Watch party invitations</h2>
                        <span id="party-invitations-badge" class="invitations-badge" hidden></span>
                    </div>
                    <p id="party-invitations-empty">No active invitations.</p>
                    <ul id="party-invitations-list"></ul>
                    <form id="party-code-form" class="party-code-form" autocomplete="off">
                        <label for="party-code-input">Or join with room code</label>
                        <div class="party-code-row">
                            <input id="party-code-input" type="text" maxlength="120" placeholder="Paste code or link…" aria-label="Watch party room code">
                            <button id="party-code-submit" class="secondary" type="submit">Join</button>
                        </div>
                    </form>
                </section>
            </div>
            <div class="profile-menu-wrap">
                <button id="switch-profile" type="button" class="profile-switch" aria-haspopup="menu" aria-expanded="false" aria-controls="profile-menu">
                    <span id="profile-avatar" aria-hidden="true">J</span>
                    <span id="profile-name">Profile</span>
                    <svg class="ui-icon profile-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
                </button>
                <div id="profile-menu" role="menu" hidden>
                    <button id="profile-edit" type="button" role="menuitem"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg><span>Edit profile</span></button>
                    <button id="profile-change-pin" type="button" role="menuitem"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg><span>Change PIN</span></button>
                    <button id="profile-signout" type="button" role="menuitem"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4m7-4 4-4-4-4m4 4H9"/></svg><span>Sign out</span></button>
                </div>
            </div>
        </div>
    </header>
    <main id="browse" tabindex="-1">
        <section class="hero release-carousel" aria-label="Newly released movies" aria-roledescription="carousel">
            <div id="release-track" class="release-track">
                <div class="release-placeholder">
                    <h1>New stories await.</h1>
                    <p id="release-status" role="status">Finding the latest releases…</p>
                    <button id="retry-releases" type="button" class="secondary" hidden>Try again</button>
                </div>
            </div>
            <div class="hero-bottom release-bottom">
                <div class="hero-progress-group">
                    <span id="release-count" class="tabular-nums" aria-live="off"></span>
                    <div id="release-dots" class="release-dots" aria-label="Choose a movie"></div>
                </div>
                <div class="release-controls">
                    <button id="release-previous" type="button" class="secondary icon-btn" aria-label="Previous release" disabled><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button>
                    <button id="release-pause" type="button" class="secondary icon-btn" aria-label="Pause carousel" disabled><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg></button>
                    <button id="release-next" type="button" class="secondary icon-btn" aria-label="Next release" disabled><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button>
                </div>
            </div>
        </section>
        <section id="live-parties-strip" class="library live-parties-strip" aria-labelledby="live-parties-title" hidden>
            <div class="row-heading">
                <h2 id="live-parties-title"><span class="live-dot" aria-hidden="true"></span>Active Watch Parties</h2>
                <small>Jump into synchronized playback with a click or room code</small>
            </div>
            <div class="live-parties-layout">
                <div id="live-parties-cards" class="live-parties-grid"></div>
                <form id="strip-party-code-form" class="live-party-card live-party-code-card" autocomplete="off">
                    <div class="live-party-info">
                        <strong>Join by room code</strong>
                        <span>Enter a 6–24 character room code or invite link</span>
                    </div>
                    <div class="strip-code-controls">
                        <input id="strip-party-code-input" type="text" maxlength="120" placeholder="e.g. V9K2X4" aria-label="Enter watch party room code">
                        <button class="secondary" type="submit">Join room</button>
                    </div>
                </form>
            </div>
        </section>
        <section id="recently-watched" class="library recent-library" aria-labelledby="recent-title" hidden>
            <div class="row-heading">
                <div class="row-heading-main">
                    <h2 id="recent-title">Continue watching</h2>
                    <small id="recent-profile"></small>
                </div>
            </div>
            <div class="history-status-line">
                <p id="recent-status" role="status"></p>
                <button id="retry-history" type="button" class="secondary" hidden>Try again</button>
            </div>
            <div id="recent-content"></div>
        </section>
        <section class="library">
            <div class="discovery-heading">
                <div class="discovery-heading-row">
                    <h1 id="section-title">Find your kind of story.</h1>
                    <button id="clear-genre-filter" type="button" class="clear-filter-chip" hidden>
                        <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
                        <span>Clear filter</span>
                    </button>
                </div>
            </div>
            @php
                $primaryGenres = array_slice($genres, 0, 7);
                $extraGenres = array_slice($genres, 7);
            @endphp
            <div class="filters-bar">
                <div class="filters" role="group" aria-label="Filter by genre">
                    @foreach ($primaryGenres as $genre)
                        <button type="button" class="filter {{ $loop->first ? 'active' : '' }}" data-genre="{{ $genre }}" data-types="{{ in_array($genre, $movieGenres, true) ? 'Movies' : '' }} {{ in_array($genre, $seriesGenres, true) ? 'Series' : '' }}" aria-pressed="{{ $loop->first ? 'true' : 'false' }}">{{ $genre }}</button>
                    @endforeach
                    @if (count($extraGenres))
                        <div class="more-genres-wrap">
                            <button id="more-genres-toggle" type="button" class="filter filter-more" aria-expanded="false" aria-controls="more-genres-panel">
                                <span id="more-genres-label">More genres</span>
                                <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
                            </button>
                            <div id="more-genres-panel" class="more-genres-panel" role="group" aria-label="More genres" hidden>
                                <div class="more-genres-head">
                                    <span class="sheet-handle" aria-hidden="true"></span>
                                    <div class="more-genres-head-row">
                                        <strong>More genres</strong>
                                        <button id="more-genres-close" type="button" class="link-btn">Done</button>
                                    </div>
                                </div>
                                <div class="more-genres-grid">
                                    @foreach ($extraGenres as $genre)
                                        <button type="button" class="filter" data-genre="{{ $genre }}" data-extra-genre="true" data-types="{{ in_array($genre, $movieGenres, true) ? 'Movies' : '' }} {{ in_array($genre, $seriesGenres, true) ? 'Series' : '' }}" aria-pressed="false">{{ $genre }}</button>
                                    @endforeach
                                </div>
                            </div>
                        </div>
                    @endif
                </div>
            </div>
            <div class="catalog-status">
                <p id="catalog-status" role="status"></p>
                <button id="catalog-retry" type="button" class="secondary" hidden>Try again</button>
            </div>
            <div id="catalog" aria-busy="false"></div>
            <div class="load-more">
                <button id="load-more" type="button" class="secondary" hidden>
                    <span id="load-more-label">Explore more titles</span>
                    <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
                </button>
            </div>
        </section>
    </main>
    <footer>
        <a class="brand" href="/" aria-label="The Void home"><span>THE VOID<span class="brand-dot" aria-hidden="true">.</span></span></a>
        <span>A place to get lost in a good story.</span>
        <small id="catalog-source">Catalog by TMDB</small>
        <details class="credits">
            <summary>Credits</summary>
            <a href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer"><img src="https://www.themoviedb.org/assets/v4/logos/v2/blue_short-8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c.svg" alt="The Movie Database (TMDB)" width="90" loading="lazy"></a>
            <p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
            <p>Older saved titles retain their original source links. Previously imported Wikipedia descriptions and TVmaze metadata remain attributed under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA</a>.</p>
        </details>
    </footer>
    <dialog id="profiles" aria-labelledby="profiles-title">
        <div class="profile-screen">
            <div class="profile-screen-bar">
                <div class="brand" aria-label="The Void"><span class="brand-icon" aria-hidden="true">V</span><span>THE VOID<span class="brand-dot" aria-hidden="true">.</span></span></div>
                <button id="superadmin-open" type="button" class="secondary admin-launch">
                    <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6Z"/><path d="m9 12 2 2 4-4"/></svg>
                    <span>Admin</span>
                </button>
            </div>
            <div class="profile-screen-body">
                <div class="profile-hero-head">
                    <h1 id="profiles-title">Who’s watching?</h1>
                    <p id="profile-subtitle">Select your profile to resume watching or join a Watch Party.</p>
                </div>
                <input id="profile-search" type="search" placeholder="Search profiles…" aria-label="Search profiles" hidden>
                <div class="profile-cards-stage">
                    <div id="profile-cards" aria-busy="true"></div>
                    <button id="open-add-profile" class="profile-card profile-card-add" type="button" disabled>
                        <span class="avatar avatar-add" aria-hidden="true"><svg class="ui-icon" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></span>
                        <strong class="profile-card-name">Add profile</strong>
                        <span class="profile-card-status">Create new space</span>
                    </button>
                </div>
                <div class="profile-tools"><button id="retry-profiles" type="button" class="secondary" hidden>Try again</button></div>
                <p id="profile-search-empty" role="status" hidden>No matching profiles.</p>
                <div class="profile-mobile-actions">
                    <button id="mobile-add-profile" class="primary" type="button" disabled><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>Add profile</span></button>
                    <button id="toggle-profile-search" class="secondary" type="button" aria-controls="profile-search" aria-expanded="false"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span>Search</span></button>
                </div>
                <p id="profile-error" role="status"></p>
                <small class="profile-footer-note">Each profile keeps its own watchlist, history, and PIN protection.</small>
            </div>
        </div>
    </dialog>
    <dialog id="profile-editor" class="security-dialog" aria-labelledby="profile-form-label">
        <form id="add-profile">
            <h2 id="profile-form-label">Create profile</h2>
            <div class="profile-fields">
                <label class="security-field">Profile name
                    <input id="new-name" placeholder="e.g. Jordan" maxlength="24" required autocomplete="off">
                </label>
                <div id="new-pin-fields" class="pin-fields">
                    <label class="security-field">PIN (4–12 digits)
                        <input id="new-pin" type="password" inputmode="numeric" pattern="[0-9]{4,12}" maxlength="12" autocomplete="new-password" placeholder="Enter PIN" required>
                    </label>
                    <label class="security-field">Confirm PIN
                        <input id="confirm-new-pin" type="password" inputmode="numeric" pattern="[0-9]{4,12}" maxlength="12" autocomplete="new-password" placeholder="Re-enter PIN" required>
                    </label>
                    <p id="pin-match-hint" class="field-hint" aria-live="polite"></p>
                </div>
                <fieldset class="avatar-picker">
                    <legend>Choose avatar</legend>
                    <input id="avatar-choice" type="hidden" value="violet">
                    <div class="avatar-swatch-grid">
                        <label class="avatar-swatch">
                            <input type="radio" name="avatar-choice-radio" value="violet" checked>
                            <span class="avatar avatar-violet" id="avatar-preview-initial" aria-hidden="true">J</span>
                            <span>Violet</span>
                        </label>
                        <label class="avatar-swatch">
                            <input type="radio" name="avatar-choice-radio" value="moon">
                            <span class="avatar avatar-moon" aria-hidden="true"><svg class="ui-icon" viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg></span>
                            <span>Moon</span>
                        </label>
                        <label class="avatar-swatch">
                            <input type="radio" name="avatar-choice-radio" value="star">
                            <span class="avatar avatar-star" aria-hidden="true"><svg class="ui-icon" viewBox="0 0 24 24"><path d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4Z"/></svg></span>
                            <span>Star</span>
                        </label>
                        <label class="avatar-swatch">
                            <input type="radio" name="avatar-choice-radio" value="orbit">
                            <span class="avatar avatar-orbit" aria-hidden="true"><svg class="ui-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><ellipse cx="12" cy="12" rx="9" ry="4.5"/></svg></span>
                            <span>Orbit</span>
                        </label>
                    </div>
                </fieldset>
            </div>
            <p id="profile-form-error" class="alert-box" role="alert"></p>
            <div class="archive-actions">
                <button class="secondary" type="button" id="cancel-edit">Cancel</button>
                <button class="primary" type="submit" id="save-profile" disabled>Create profile</button>
            </div>
        </form>
    </dialog>
    <dialog id="profile-confirmation" class="security-dialog" aria-labelledby="profile-confirm-title" aria-describedby="profile-confirm-description">
        <form id="profile-confirm-form">
            <div id="profile-confirm-avatar" class="confirm-avatar avatar-violet" aria-hidden="true" hidden></div>
            <h2 id="profile-confirm-title"></h2>
            <p id="profile-confirm-description"></p>
            <div id="entry-pin-label" class="security-field">
                <label for="entry-pin">Profile PIN</label>
                <div class="pin-input-wrap">
                    <input id="entry-pin" type="password" inputmode="numeric" maxlength="12" autocomplete="current-password" placeholder="4–12 digits">
                    <button id="toggle-entry-pin" type="button" class="pin-visibility-btn" aria-label="Show PIN" aria-pressed="false">
                        <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>
                    </button>
                </div>
            </div>
            <div id="entry-pin-keypad" class="admin-keypad profile-keypad" aria-label="Profile PIN keypad" hidden>
                <button type="button" class="secondary" data-entry-digit="1">1</button>
                <button type="button" class="secondary" data-entry-digit="2">2</button>
                <button type="button" class="secondary" data-entry-digit="3">3</button>
                <button type="button" class="secondary" data-entry-digit="4">4</button>
                <button type="button" class="secondary" data-entry-digit="5">5</button>
                <button type="button" class="secondary" data-entry-digit="6">6</button>
                <button type="button" class="secondary" data-entry-digit="7">7</button>
                <button type="button" class="secondary" data-entry-digit="8">8</button>
                <button type="button" class="secondary" data-entry-digit="9">9</button>
                <button type="button" class="secondary" id="entry-pin-clear">Clear</button>
                <button type="button" class="secondary" data-entry-digit="0">0</button>
                <button type="button" class="secondary" id="entry-pin-backspace" aria-label="Delete last digit"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 6H9l-6 6 6 6h12a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1ZM17 9l-5 6m0-6 5 6"/></svg></button>
            </div>
            <p id="profile-transition-error" class="alert-box" role="alert"></p>
            <p id="entry-pin-help" class="field-help">Forgot your PIN? Ask your household admin to issue a temporary 4-digit reset code.</p>
            <div class="archive-actions">
                <button class="secondary" type="button" id="cancel-profile-transition">Cancel</button>
                <button class="primary tabular-nums" type="submit" id="confirm-profile-transition">Unlock profile</button>
            </div>
        </form>
    </dialog>
    <dialog id="details" aria-labelledby="detail-title">
        <button type="button" class="close icon-btn" aria-label="Close details"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
        <div id="detail-content"></div>
    </dialog>
    <dialog id="player" aria-labelledby="player-title">
        <div class="player-heading">
            <div class="player-heading-left">
                <button id="close-player" type="button" class="secondary player-back-btn" aria-label="Back to catalog">
                    <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
                    <span class="player-back-label">Back</span>
                </button>
                <div class="player-title-wrap">
                    <h2 id="player-title"></h2>
                    <div id="party-bar" class="party-status-pill" aria-label="Watch party status" hidden>
                        <span class="party-live-dot" aria-hidden="true"></span>
                        <span id="party-role-badge" class="party-badge">Host</span>
                        <span aria-hidden="true">·</span>
                        <span id="party-room-code" class="party-room-pill tabular-nums" hidden></span>
                        <span id="party-live-state" class="tabular-nums"></span>
                        <span id="party-members" class="party-members sr-only"></span>
                    </div>
                    <p id="party-summary" class="sr-only" role="status"></p>
                </div>
            </div>
            <div class="player-header-actions">
                <button id="party-start" class="secondary" type="button">
                    <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                    <span>Watch party</span>
                </button>
                <div id="party-actions" class="party-actions" hidden>
                    <button id="party-copy" class="secondary" type="button">
                        <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7 .5l4-4a5 5 0 0 0-7-7l-2.3 2.3m2.3 6.2a5 5 0 0 0-7-.5l-4 4a5 5 0 0 0 7 7l2.3-2.3"/></svg>
                        <span class="party-action-label">Copy invite link</span>
                    </button>
                    <button id="party-sync" class="secondary" type="button" hidden>
                        <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 4v5h-5M4 20v-5h5m-4.3-5a8 8 0 0 1 13.4-4L20 9m-16 6 1.9 3a8 8 0 0 0 13.4-4"/></svg>
                        <span class="party-action-label">Sync to host</span>
                    </button>
                    <button id="party-end" class="secondary party-danger" type="button">
                        <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 17H5V7h5m6 1 4 4-4 4m-7-4h11"/></svg>
                        <span id="party-end-label" class="party-action-label">End party</span>
                    </button>
                    <div id="party-end-confirm" class="party-end-confirm" role="group" aria-label="Confirm ending watch party" hidden>
                        <span id="party-end-confirm-text">End for all viewers?</span>
                        <button id="party-end-keep" type="button" class="secondary">Keep open</button>
                        <button id="party-end-yes" type="button" class="danger">End party</button>
                    </div>
                </div>
            </div>
        </div>
        <div id="party-reconnecting" class="reconnecting-banner" role="alert" hidden>
            <div class="reconnecting-banner-info">
                <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 9 16H3L12 3Zm0 6v4m0 4h.01"/></svg>
                <span id="party-reconnecting-text">Connection lost · Reconnecting to Watch Party…</span>
            </div>
            <button id="party-retry-connection" type="button" class="secondary">Retry now</button>
        </div>
        <div class="player-workspace">
            <div class="player-stage">
                <div id="player-screen">
                    <div id="resume-choice" role="group" aria-labelledby="resume-label" hidden>
                        <strong id="resume-label"></strong>
                        <div class="resume-actions">
                            <button type="button" class="primary" id="resume-continue">Continue</button>
                            <button type="button" class="secondary" id="resume-restart">Start over</button>
                        </div>
                    </div>
                    <div id="playback-recovery" class="playback-recovery" role="alert" hidden>
                        <span class="recovery-icon" aria-hidden="true"><svg class="ui-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/></svg></span>
                        <h3>This stream stopped responding</h3>
                        <p id="playback-recovery-text">Your playback position is saved. Switch to the backup player or reload without losing your place.</p>
                        <div class="recovery-actions">
                            <button type="button" id="recovery-switch-player" class="primary" hidden>Switch to backup player</button>
                            <button type="button" id="retry-player" class="secondary" hidden>Reload stream</button>
                        </div>
                    </div>
                    <div id="player-frame"></div>
                    <div id="episode-overlay">
                        <div id="intro-controls" hidden>
                            <select id="intro-end" aria-label="Intro end time">
                                @foreach ([30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180] as $seconds)
                                    <option value="{{ $seconds }}">{{ gmdate('i:s', $seconds) }}</option>
                                @endforeach
                            </select>
                            <button type="button" id="skip-intro">
                                <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5v14l11-7-11-7ZM19 5v14"/></svg>
                                <span id="skip-intro-label" class="tabular-nums">Skip intro · 01:30</span>
                            </button>
                        </div>
                        <div id="up-next" hidden>
                            <button type="button" id="play-next" class="tabular-nums"></button>
                            <button type="button" id="cancel-next" aria-label="Cancel automatic next episode"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
                        </div>
                    </div>
                    <button id="exit-fullscreen" type="button" aria-label="Exit fullscreen"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
                </div>
                <div class="player-info">
                    <p id="player-status" role="status"></p>
                    <button type="button" id="switch-anime-player" class="link-btn" hidden>Switch to backup player</button>
                </div>
                <div id="party-first-hint" class="party-first-hint" hidden>
                    <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4m0-4h.01"/></svg>
                    <span id="party-first-hint-text"></span>
                </div>
                <div class="mobile-player-actions">
                    <button id="mobile-fullscreen" type="button" class="secondary">Fullscreen</button>
                    <button id="mobile-party-start" type="button" class="secondary"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>Watch party</span></button>
                </div>
                <div id="mobile-player-tabs" class="mobile-player-tabs" role="tablist" aria-label="Player panels" hidden>
                    <button id="tab-participants" type="button" role="tab" aria-selected="true" aria-controls="party-drawer">Participants <span id="mobile-party-count" class="tabular-nums"></span></button>
                    <button id="tab-episodes" type="button" role="tab" aria-selected="false" aria-controls="episode-controls">Episodes <span id="mobile-episode-count" class="tabular-nums"></span></button>
                </div>
                <section id="episode-controls" aria-label="Series episodes" hidden>
                    <div class="episode-heading">
                        <select id="player-season" aria-label="Season"></select>
                        <p id="episode-count" class="tabular-nums" role="status"></p>
                    </div>
                    <div id="episode-tiles" class="episode-tiles" aria-busy="false"></div>
                    <p id="episode-message" role="status"></p>
                    <button id="retry-episodes" type="button" class="secondary" hidden>Retry episodes</button>
                </section>
                <p class="playback-note"><span id="playback-provider"></span> Availability and ads are controlled by the external provider.</p>
            </div>
            <aside id="party-drawer" class="party-drawer" aria-label="Watch party participants" hidden>
                <div class="party-drawer-head">
                    <h3>Participants</h3>
                    <span id="party-drawer-count" class="party-drawer-count tabular-nums">1</span>
                </div>
                <ul id="party-roster" class="party-roster"></ul>
                <div id="party-quick-invite" class="party-quick-invite" hidden>
                    <h4 class="party-subhead">Invite household profile</h4>
                    <div id="party-quick-chips" class="party-quick-chips"></div>
                </div>
            </aside>
        </div>
    </dialog>
    <dialog id="party-leave-confirm" class="security-dialog" aria-labelledby="party-leave-title" aria-describedby="party-leave-description">
        <span class="sheet-handle" aria-hidden="true"></span>
        <h2 id="party-leave-title">Leave Watch Party?</h2>
        <p id="party-leave-description">Closing the player will disconnect you from the room. You can rejoin any time while the host is watching.</p>
        <div class="archive-actions">
            <button id="party-leave-stay" type="button" class="secondary">Stay in party</button>
            <button id="party-leave-yes" type="button" class="danger">Leave party</button>
        </div>
    </dialog>
    <dialog id="pin-settings" class="security-dialog" aria-labelledby="pin-settings-title">
        <h2 id="pin-settings-title">Change your PIN</h2>
        <p id="pin-settings-description">Choose a PIN with 4–12 digits.</p>
        <form id="change-pin-form">
            <label id="current-pin-label" class="security-field">Current PIN
                <input id="current-pin" type="password" inputmode="numeric" maxlength="12" autocomplete="current-password" required>
            </label>
            <label class="security-field">New PIN
                <input id="changed-pin" type="password" inputmode="numeric" pattern="[0-9]{4,12}" maxlength="12" autocomplete="new-password" required>
            </label>
            <label class="security-field">Confirm new PIN
                <input id="changed-pin-confirm" type="password" inputmode="numeric" pattern="[0-9]{4,12}" maxlength="12" autocomplete="new-password" required>
            </label>
            <p id="pin-settings-error" class="alert-box" role="alert"></p>
            <div class="archive-actions">
                <button type="button" id="cancel-pin-settings" class="secondary">Cancel</button>
                <button type="submit" id="save-pin" class="primary">Save PIN</button>
            </div>
        </form>
    </dialog>
    <dialog id="superadmin" class="security-dialog" aria-labelledby="superadmin-title">
        <div class="admin-heading">
            <button id="admin-menu-toggle" type="button" class="secondary icon-btn" aria-label="Toggle workspace menu" aria-expanded="false" aria-controls="admin-sidebar" hidden>
                <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
            </button>
            <h2 id="superadmin-title">Household Admin</h2>
            <button id="superadmin-close" type="button" class="close icon-btn" aria-label="Close admin"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
        </div>
        <form id="superadmin-login">
            <label class="security-field">Superadmin PIN
                <input id="admin-pin" type="password" inputmode="numeric" pattern="[0-9]{6,12}" maxlength="12" autocomplete="current-password" placeholder="6–12 digits" required>
            </label>
            <div class="admin-keypad" id="admin-pin-keypad">
                <button type="button" class="secondary" data-admin-digit="1">1</button>
                <button type="button" class="secondary" data-admin-digit="2">2</button>
                <button type="button" class="secondary" data-admin-digit="3">3</button>
                <button type="button" class="secondary" data-admin-digit="4">4</button>
                <button type="button" class="secondary" data-admin-digit="5">5</button>
                <button type="button" class="secondary" data-admin-digit="6">6</button>
                <button type="button" class="secondary" data-admin-digit="7">7</button>
                <button type="button" class="secondary" data-admin-digit="8">8</button>
                <button type="button" class="secondary" data-admin-digit="9">9</button>
                <button type="button" class="secondary" id="admin-pin-clear">Clear</button>
                <button type="button" class="secondary" data-admin-digit="0">0</button>
                <button type="button" class="secondary" id="admin-pin-backspace" aria-label="Delete last digit"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 6H9l-6 6 6 6h12a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1ZM17 9l-5 6m0-6 5 6"/></svg></button>
            </div>
            <div class="archive-actions">
                <button class="primary" type="submit" id="admin-signin">Unlock</button>
            </div>
        </form>
        <div id="admin-workspace" hidden>
            <aside id="admin-sidebar" class="admin-sidebar">
                <nav aria-label="Superadmin navigation">
                    <button id="admin-nav-profiles" type="button" class="admin-nav-button" aria-current="page">
                        <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M3 19v-1.5a4.5 4.5 0 0 1 9 0V19"/><circle cx="17" cy="9.5" r="2.5"/><path d="M15 19v-1a3.5 3.5 0 0 1 6 0v1"/></svg>
                        <span>Profiles</span>
                    </button>
                    <button id="admin-nav-settings" type="button" class="admin-nav-button" aria-current="false">
                        <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>
                        <span>Settings</span>
                    </button>
                </nav>
                <button id="admin-logout" type="button" class="admin-signout secondary">
                    <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4m7-4 4-4-4-4m4 4H9"/></svg>
                    <span>Sign out</span>
                </button>
            </aside>
            <div class="admin-main">
                <section id="admin-accounts">
                    <div class="admin-profiles-header">
                        <div>
                            <h3>Profiles</h3>
                            <p id="admin-summary" class="admin-summary tabular-nums"></p>
                        </div>
                        <div class="admin-search">
                            <svg class="ui-icon search-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
                            <input id="admin-profile-search" type="search" placeholder="Search profiles…" aria-label="Search profiles" autocomplete="off">
                            <button id="admin-profile-search-clear" type="button" class="search-clear" aria-label="Clear profile search" hidden><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
                        </div>
                    </div>
                    <div class="admin-table-wrap">
                        <table>
                            <thead>
                                <tr><th>Profile</th><th>Date created</th><th>Status</th><th>Actions</th></tr>
                            </thead>
                            <tbody id="admin-profile-rows"></tbody>
                        </table>
                    </div>
                    <p id="admin-empty" class="admin-empty" hidden>No profiles yet.</p>
                    <div id="admin-pagination" class="admin-pagination" hidden>
                        <span id="admin-pagination-status" class="admin-pagination-status tabular-nums"></span>
                        <div class="admin-pagination-controls">
                            <button id="admin-page-prev" type="button" class="secondary">Previous</button>
                            <span id="admin-page-indicator" class="admin-page-indicator tabular-nums"></span>
                            <button id="admin-page-next" type="button" class="secondary">Next</button>
                        </div>
                    </div>
                    <p class="admin-footnote">Reset PIN generates a one-time 4-digit temporary code valid for the next sign-in.</p>
                </section>
                <section id="admin-settings-panel" hidden>
                    <h3>Settings</h3>
                    <p>Manage your household admin access.</p>
                    <div class="admin-setting-card">
                        <div>
                            <h4>Superadmin PIN</h4>
                            <p>Update the PIN you use to unlock this workspace.</p>
                        </div>
                        <button id="admin-change-pin" type="button" class="secondary">Change PIN</button>
                    </div>
                </section>
            </div>
        </div>
        <p id="admin-message" role="status"></p>
    </dialog>
    <dialog id="admin-pin-settings" class="security-dialog" aria-labelledby="admin-pin-title">
        <h2 id="admin-pin-title">Change superadmin PIN</h2>
        <p>Choose 6–12 digits.</p>
        <form id="admin-pin-form">
            <label class="security-field">Current PIN
                <input id="admin-current-pin" type="password" inputmode="numeric" maxlength="12" required autocomplete="current-password">
            </label>
            <label class="security-field">New PIN
                <input id="admin-new-pin" type="password" inputmode="numeric" pattern="[0-9]{6,12}" maxlength="12" required autocomplete="new-password">
            </label>
            <label class="security-field">Confirm new PIN
                <input id="admin-confirm-pin" type="password" inputmode="numeric" maxlength="12" required autocomplete="new-password">
            </label>
            <p id="admin-pin-error" class="alert-box" role="alert"></p>
            <div class="archive-actions">
                <button id="admin-pin-cancel" type="button" class="secondary">Cancel</button>
                <button id="admin-pin-save" type="submit" class="primary">Save PIN</button>
            </div>
        </form>
    </dialog>
    <dialog id="admin-reset" class="security-dialog" aria-labelledby="admin-reset-title">
        <h2 id="admin-reset-title">Reset PIN?</h2>
        <p id="admin-reset-description"></p>
        <p id="admin-reset-error" class="alert-box" role="alert"></p>
        <div class="archive-actions">
            <button id="admin-reset-cancel" type="button" class="secondary">Cancel</button>
            <button id="admin-reset-confirm" type="button" class="primary">Reset PIN</button>
        </div>
    </dialog>
    <div id="toast" popover="manual" role="status" aria-live="polite" aria-atomic="true"></div>
    <noscript><div class="noscript">Enable JavaScript to select a profile and browse the collection.</div></noscript>
</body>
</html>
