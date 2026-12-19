const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const source = readFileSync('public/js/cinema.js', 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));
const response = results => ({ ok: true, json: async () => ({source: 'tmdb', results, page: 1, has_more: true}) });
const title = (id, name) => ({id, title: name, type: 'Movies', year: '2024', genre: 'Drama', genres: ['Drama'], rating: '8', image: null, description: 'A story.'});

function setup(fetch, storage = new Map(), database = {profiles:new Map([['joen',{id:'joen',name:'Joen'}],['guest',{id:'guest',name:'Guest'}]]), lists:new Map(), failWrites:false}, withReleases = false, genreFilters = []) {
    database.history ||= new Map();
    const elements = new Map();
    const timers = new Map();
    let timerId = 0;
    const motion = {matches:false,addEventListener() {}};
    function element(selector) {
        if (!elements.has(selector)) elements.set(selector, {
            innerHTML: '', textContent: '', value: '', style: {}, dataset: {}, hidden: false, listeners: {},
            content: 'test-csrf', contentWindow:{}, setAttribute() {}, querySelectorAll() { return []; }, focus() {}, scrollIntoView() {}, contains() { return false; },
            addEventListener(event, handler) { this.listeners[event] = handler; },
            showModal() { this.open = true; }, close() { this.open = false; },
        });
        return elements.get(selector);
    }
    const context = vm.createContext({
        document: {querySelector: element, querySelectorAll: selector => selector === '[data-genre]' ? genreFilters : [],addEventListener() {}},
        localStorage: {getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value)},
        fetch: async (url, options = {}) => {
            if (url === '/profile-logout') return {ok:true,json:async () => ({logged_out:true})};
            if (!url.startsWith('/profiles')) return fetch(url, options);
            const parts = url.split('/').map(decodeURIComponent);
            const method = options.method || 'GET';
            const body = options.body ? JSON.parse(options.body) : null;
            const result = data => ({ok:true,json:async () => data});
            if (database.failWrites && method !== 'GET') return {ok:false,status:503,json:async () => ({})};
            if (parts.length === 2) return result({profiles:[...database.profiles.values()].filter(profile => !profile.archived).map(profile => ({...profile})),archived_ids:[...database.profiles.values()].filter(profile => profile.archived).map(profile => profile.id)});
            if (parts[3] === 'login') return body.pin === '4567'
                ? result({must_change_pin:!!database.mustChangePin, ...(options.headers['X-Viewer-Tab'] === '1' ? {viewer_token:`viewer-${parts[2]}`} : {})})
                : {ok:false,status:422,json:async () => ({errors:{pin:['Incorrect PIN. Please try again.']}})};
            if (parts[3] === 'pin') return result({changed:true});
            if (parts.length === 3) {
                if (method === 'DELETE') {
                    database.profiles.get(parts[2]).archived = true;
                    return result({archived:true});
                }
                const profile = {id:parts[2],...body}; database.profiles.set(parts[2],profile);
                return result({profile});
            }
            if (parts[3] === 'history') {
                if (!database.history.has(parts[2])) database.history.set(parts[2], new Map());
                const history = database.history.get(parts[2]);
                if (method === 'GET') return result({entries:[...history.values()].reverse()});
                const entry = {id:parts[4],...body,watched_at:new Date().toISOString()};
                history.delete(parts[4]); history.set(parts[4],entry);
                return result({entry});
            }
            if (!database.lists.has(parts[2])) database.lists.set(parts[2],new Map());
            const list = database.lists.get(parts[2]);
            if (method === 'GET') return result({titles:[...list.values()]});
            if (method === 'PUT') list.set(parts[4],{id:parts[4],...body});
            if (method === 'DELETE') list.delete(parts[4]);
            return result({saved:method === 'PUT'});
        }, AbortController, URLSearchParams, URL, window:{addEventListener() {},matchMedia:() => motion}, crypto: {randomUUID: () => 'new-profile'},
        setTimeout: (callback, delay) => { timers.set(++timerId,{callback,delay}); return timerId; }, clearTimeout: id => timers.delete(id),
    });
    vm.runInContext(source, context);
    vm.runInContext(readFileSync('public/js/profile-security.js','utf8'), context);
    vm.runInContext(readFileSync('public/js/history.js','utf8'), context);
    vm.runInContext(readFileSync('public/js/playback.js','utf8'), context);
    if (withReleases) vm.runInContext(readFileSync('public/js/releases.js','utf8'), context);
    return {run: code => vm.runInContext(code, context), element, storage, database,timers,motion};
}

test('a failed catalog request shows a retryable error without preview titles', async () => {
    let calls = 0;
    const app = setup(async () => { calls++; return calls === 1 ? {ok:false} : response([title('movie:42','Recovered title')]); });
    await settle();
    await signInRememberedProfile(app);
    assert.match(app.element('#catalog-status').textContent, /TMDB is temporarily unavailable/);
    assert.match(app.element('#catalog').innerHTML, /Search is incomplete/);
    assert.doesNotMatch(app.element('#catalog').innerHTML, /Interstellar|Dune/);
    await app.run('loadCatalog()');
    assert.match(app.element('#catalog').innerHTML, /Recovered title/);
});

test('a stale search response cannot overwrite the latest results', async () => {
    const pending = [];
    const app = setup(() => new Promise(resolve => pending.push(resolve)));
    const next = app.run("query = 'Latest'; loadCatalog();");
    pending[1](response([title('movie:2', 'Latest title')]));
    await next;
    pending[0](response([title('movie:1', 'Old result')]));
    await settle();
    await signInRememberedProfile(app);
    assert.match(app.element('#catalog').innerHTML, /Latest title/);
    assert.doesNotMatch(app.element('#catalog').innerHTML, /Old result/);
});

test('saved live titles survive reloads and stay separate between profiles', async () => {
    const storage = new Map([['void.active', JSON.stringify('joen')], ['void.lists', JSON.stringify({joen:[1]})]]);
    const app = setup(async () => response([title('movie:42', 'Saved live title')]), storage);
    await settle();
    await signInRememberedProfile(app);
    await app.run("toggleSave('movie:42');");
    assert.deepEqual(JSON.parse(storage.get('void.lists')).joen, ['movie:693134', 'movie:42']);
    const reloaded = setup(async () => ({ok: true, json: async () => ({source:'tmdb',results:[]})}), storage, app.database);
    await settle();
    await signInRememberedProfile(reloaded);
    reloaded.run("page = 'My list'; render();");
    assert.match(reloaded.element('#catalog').innerHTML, /Saved live title/);
    assert.match(reloaded.element('#catalog').innerHTML, /Dune: Part Two/);
    reloaded.run("activeProfile = profiles.find(profile => profile.id === 'guest'); render();");
    assert.doesNotMatch(reloaded.element('#catalog').innerHTML, /Saved live title/);
});

test('database watchlists survive clearing browser storage', async () => {
    const app = setup(async () => response([title('movie:42','A saved movie')]), new Map([['void.active',JSON.stringify('joen')]]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("toggleSave('movie:42')");
    const cleanBrowser = setup(async () => ({ok:true,json:async () => ({source:'tmdb',results:[]})}), new Map(), app.database);
    await settle();
    await signInRememberedProfile(cleanBrowser);
    await cleanBrowser.run("selectProfile('joen'); $('#entry-pin').value = '4567'; confirmProfileTransition()");
    await settle();
    cleanBrowser.run("page = 'My list'; render()");
    assert.match(cleanBrowser.element('#catalog').innerHTML, /A saved movie/);
});

test('failed saves do not change the list or claim success', async () => {
    const app = setup(async () => response([title('movie:42','A saved movie')]), new Map([['void.active',JSON.stringify('joen')]]));
    await settle();
    await signInRememberedProfile(app);
    app.database.failWrites = true;
    await app.run("toggleSave('movie:42')");
    assert.equal(app.run("saved().includes('movie:42')"),false);
    assert.match(app.element('#toast').textContent,/Could not reach/);
});

test('save feedback can undo a completed write without changing another profile', async () => {
    const app = setup(async () => response([title('movie:42','A saved movie')]), new Map([['void.active',JSON.stringify('joen')]]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("toggleSave('movie:42')");
    assert.equal(app.database.lists.get('joen').has('movie:42'), true);
    app.element('#toast-undo').listeners.click();
    await settle();
    assert.equal(app.database.lists.get('joen').has('movie:42'), false);
    await app.run("toggleSave('movie:42')");
    app.run("activeProfile = profiles.find(profile => profile.id === 'guest')");
    app.element('#toast-undo').listeners.click();
    await settle();
    assert.equal(app.database.lists.get('joen').has('movie:42'), true);
    assert.equal(app.run('saved().length'), 0);
});

test('poster save controls are separate buttons and omit missing ratings', async () => {
    const app = setup(async () => response([title('movie:42','A saved movie')]));
    await settle();
    const markup = app.run('card({...titleIndex.get("movie:42"), rating:"—"})');
    assert.match(markup, /<\/button><button class="poster-save/);
    assert.doesNotMatch(markup, /class="rating"/);
    assert.match(markup, /data-save-title="movie:42"/);
});

test('legacy import runs once and does not resurrect removed titles', async () => {
    const storage = new Map([['void.active',JSON.stringify('joen')],['void.lists',JSON.stringify({joen:[1]})]]);
    const app = setup(async () => ({ok:true,json:async () => ({source:'tmdb',results:[]})}),storage);
    await settle();
    await signInRememberedProfile(app);
    assert.equal(app.database.lists.get('joen').size,1);
    app.database.lists.get('joen').clear();
    const reloaded = setup(async () => ({ok:true,json:async () => ({source:'tmdb',results:[]})}),storage,app.database);
    await settle();
    await signInRememberedProfile(reloaded);
    assert.equal(reloaded.database.lists.get('joen').size,0);
    assert.equal(reloaded.run('saved().length'),0);
});

test('pagination deduplicates titles and failures preserve the current collection', async () => {
    let count = 0;
    const app = setup(async () => {
        count++;
        if (count === 3) return {ok: false};
        return {ok:true, json:async () => ({source:'tmdb',results:count === 1 ? [title('movie:42','First')] : [title('movie:42','First'),title('movie:43','Second')],page:count,has_more:true})};
    });
    await settle();
    await signInRememberedProfile(app);
    assert.match(app.element('#catalog').innerHTML, /genre-posters/);
    await app.run('loadCatalog(true)');
    assert.equal(app.run('catalog.length'), 2);
    assert.doesNotMatch(app.element('#catalog').innerHTML, /genre-posters|row-arrow/);
    assert.match(app.element('#catalog').innerHTML, /class="poster-grid"/);
    await app.run('loadCatalog(true)');
    assert.equal(app.run('catalog.length'), 2);
    assert.equal(app.element('#catalog-retry').hidden, false);
    assert.equal(app.element('#load-more').disabled, false);
    assert.doesNotMatch(app.element('#catalog').innerHTML, /genre-posters/);
    await app.run('loadCatalog()');
    assert.match(app.element('#catalog').innerHTML, /genre-posters/);
});

test('external titles are escaped and missing artwork has a placeholder', async () => {
    const app = setup(async () => response([title('movie:9', '<img src=x onerror=alert(1)>')]));
    await settle();
    await signInRememberedProfile(app);
    const html = app.element('#catalog').innerHTML;
    assert.match(html, /&lt;img/);
    assert.doesNotMatch(html, /<img src=x/);
    assert.match(html, /No poster available/);
});

test('new catalog artwork and source credits survive a watchlist reload', async () => {
    const movie = {...title('wiki:aaaaaaaaaaaaaaaaaaaaaaaa', 'Wikipedia movie'), image:'https://upload.wikimedia.org/poster.jpg', source_url:'https://en.wikipedia.org/wiki/Example'};
    const storage = new Map([['void.active', JSON.stringify('joen')]]);
    const app = setup(async () => response([movie]), storage);
    await settle();
    await signInRememberedProfile(app);
    await app.run("toggleSave('wiki:aaaaaaaaaaaaaaaaaaaaaaaa')");
    const reloaded = setup(async () => response([]), storage, app.database);
    await settle();
    await signInRememberedProfile(reloaded);
    reloaded.run("showDetails('wiki:aaaaaaaaaaaaaaaaaaaaaaaa')");
    assert.match(reloaded.element('#detail-content').innerHTML, /upload.wikimedia.org/);
    assert.match(reloaded.element('#detail-content').innerHTML, /Wikipedia · adapted synopsis/);
    assert.equal(reloaded.run("sourceCredit({source_url:'javascript:alert(1)'})"), '');
});

test('a partial catalog failure keeps available titles and offers retry', async () => {
    const app = setup(async () => ({ok:true,json:async () => ({source:'tmdb',results:[title('wiki:aaaaaaaaaaaaaaaaaaaaaaaa','Available movie')],page:1,has_more:false,unavailable:['tv']})}));
    await settle();
    await signInRememberedProfile(app);
    assert.match(app.element('#catalog').innerHTML, /Available movie/);
    assert.match(app.element('#catalog-status').textContent, /Part of the catalog/);
    assert.equal(app.element('#catalog-retry').hidden, false);
});

test('movie player uses a fixed sandboxed origin and resumes only trusted progress for the selected profile', async () => {
    const storage = new Map([['void.active', JSON.stringify('joen')]]);
    const app = setup(async url => url.startsWith('/playback/') ? {ok:true,json:async () => ({type:'movie',id:'42',seasons:[]})} : response([title('movie:42','Watch this')]), storage);
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('movie:42')");
    const html = app.element('#player-frame').innerHTML;
    assert.match(html, /https:\/\/cinesrc.st\/embed\/movie\/42/);
    assert.match(html, /autonext=false/);
    assert.equal(app.element('#playback-provider').textContent,'Playback provided by CineSrc.');
    assert.doesNotMatch(html, /autoskip/);
    assert.match(html, /sandbox="allow-scripts allow-same-origin allow-presentation"/);
    assert.doesNotMatch(html, /allow-popups|test-csrf|joen/);
    app.run("handlePlayerMessage({origin:'https://evil.example',source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:timeupdate',currentTime:120,duration:600}})");
    assert.equal(storage.has('void.playback.v1'),false);
    app.run("handlePlayerMessage({origin:'https://cinesrc.st',source:{},data:{type:'cinesrc:timeupdate',currentTime:120,duration:600}})");
    assert.equal(storage.has('void.playback.v1'),false);
    app.run("handlePlayerMessage({origin:'https://cinesrc.st',source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:timeupdate',currentTime:120,duration:600}})");
    app.run('closePlayer()');
    await app.run("openPlayer('movie:42')");
    assert.match(app.element('#player-frame').innerHTML, /t=120/);
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:play'}})");
    app.run("closePlayer(); activeProfile = profiles.find(profile => profile.id === 'guest')");
    await app.run("openPlayer('movie:42')");
    assert.doesNotMatch(app.element('#player-frame').innerHTML, /[?&]t=120/);
});

async function sourcePlayer() {
    const app = setup(async () => response([title('movie:42','Watch this')]), new Map([['void.active', JSON.stringify('joen')]]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('movie:42')");
    app.run('let clock = Date.now(); Date.now = () => clock');
    app.send = (type, fields = {}, seconds = 0) => app.run(`clock += ${seconds * 1000}; handlePlayerMessage({
        origin:playerOrigin, source:$('#cinesrc-player').contentWindow,
        data:${JSON.stringify({type:'cinesrc:' + type,duration:600,...fields})}
    })`);
    app.sample = (sourceId, advance) => {
        app.send('sourceused',{sourceId});
        app.send('play');
        app.send('timeupdate',{currentTime:0});
        app.send('timeupdate',{currentTime:advance},15);
    };
    return app;
}

async function animeMoviePlayer() {
    const movie = {...title('movie:42','DanMachi: Arrow of the Orion'),genres:['Drama','Anime']};
    const app = setup(async url => url === '/playback/anime/movie/42/1/1'
        ? {ok:true,json:async () => ({id:101166,episode:1})} : response([movie]), new Map([['void.active',JSON.stringify('joen')]]));
    app.run("window.location = {origin:'http://127.0.0.1:8000'}");
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('movie:42')");
    await settle();
    app.sendAnime = (event, fields = {}) => app.run("handlePlayerMessage({origin:animeOrigin,source:$('#cinesrc-player').contentWindow,data:" +
        JSON.stringify({source:'aniembed',version:1,type:'event',name:event,data:fields}) + "})");
    return app;
}

test('remounting the same anime reuses the mapping and keeps the resume point', async () => {
    const app = await animeMoviePlayer();
    app.run('let lookups = 0; fetch = async () => { lookups++; return {ok:false} }');
    await app.run('mountPlayer({position:190,duration:4940}, null, true)');
    assert.equal(app.run('lookups'),0);
    assert.match(app.element('#player-frame').innerHTML,/aniembed\.se\/e\/101166\/1\?.*t=190/);
});

test('DanMachi falls back after five seconds and retries AniEmbed on the next mount after ten minutes', async () => {
    const app = await animeMoviePlayer();
    const frame = app.element('#player-frame');
    assert.equal(app.element('#playback-provider').textContent,'Playback provided by AniEmbed.');
    assert.equal(app.element('#player-insights').hidden,true);
    assert.match(frame.innerHTML,/https:\/\/aniembed\.se\/e\/101166\/1\?/);
    const timer = app.timers.get(app.run('sourceSession.animeTimeout'));
    assert.equal(timer.delay,5000);
    assert.match(frame.innerHTML,/lang=sub.*hasNext=0.*hasPrev=0/);
    app.run('let now = Date.now(); Date.now = () => now');
    timer.callback();
    assert.equal(app.element('#playback-provider').textContent,'Playback provided by AniSrc.');
    assert.equal(app.element('#player-insights').hidden,true);
    assert.match(frame.innerHTML,/https:\/\/anisrc\.ru\/embed\/anime\/101166\/1\?/);
    assert.doesNotMatch(frame.innerHTML,/cinesrc.st|aniembed.se|lastserver/);
    assert.match(frame.innerHTML,/autonext=0/);
    assert.equal(app.timers.has(app.run('sourceSession.animeTimeout')),false);
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:play'}})");
    assert.equal(app.run('playbackPlaying'),false);
    app.sendAnime('play');
    assert.equal(app.run('playbackPlaying'),false);
    app.run('now += 599999');
    await app.run('mountPlayer({position:79,duration:4940})');
    assert.match(frame.innerHTML,/anisrc\.ru.*startAt=79/);
    assert.equal(app.element('#retry-player').hidden,true);
    assert.equal(app.run('sourceSession.discoveryTimer'),undefined);
    assert.equal(app.run('rankedSources().length'),0);
    app.run('now++');
    assert.match(frame.innerHTML,/anisrc\.ru/);
    await app.run('mountPlayer()');
    assert.match(frame.innerHTML,/aniembed\.se/);
});

test('only the primary iframe can signal readiness and a later provider error preserves position', async () => {
    const app = await animeMoviePlayer();
    const frame = app.element('#player-frame');
    const timerId = app.run('sourceSession.animeTimeout');
    const timer = app.timers.get(timerId);
    app.run("handlePlayerMessage({origin:animeOrigin,source:{},data:{source:'aniembed',version:1,type:'event',name:'ready'}})");
    app.run("handlePlayerMessage({origin:'https://example.com',source:$('#cinesrc-player').contentWindow,data:{source:'aniembed',version:1,type:'event',name:'error'}})");
    assert.equal(app.timers.has(timerId),true);
    app.sendAnime('ready');
    assert.equal(app.timers.has(timerId),false);
    timer.callback();
    assert.match(frame.innerHTML,/aniembed\.se/);
    app.sendAnime('play');
    app.sendAnime('progress',{currentTime:123.4,duration:4940});
    app.sendAnime('error');
    assert.match(frame.innerHTML,/anisrc\.ru.*autoplay=1.*startAt=123/);
    assert.equal(app.run('rankedSources().length'),0);
});

test('switching anime providers preserves the last reported position and ignores unrelated episodes', async () => {
    const app = await animeMoviePlayer();
    const button = app.element('#switch-anime-player');
    const frame = app.element('#player-frame');
    assert.equal(button.textContent,'Switch to AniSrc');
    app.sendAnime('play',{currentTime:120,duration:4940});
    button.listeners.click();
    assert.match(frame.innerHTML,/anisrc\.ru.*startAt=120/);
    assert.equal(button.textContent,'Switch to AniEmbed');
    const report = episode => app.run(`handlePlayerMessage({origin:animeBackupOrigin,source:$('#cinesrc-player').contentWindow,
        data:{type:'PLAYER_EVENT',data:{player_info:{anilist:'101166',episode:${episode}},player_status:'playing',player_duration:4940,player_progress:25}}})`);
    report(2);
    assert.equal(app.run('latestPlaybackTime.position'),120);
    report(1);
    assert.equal(app.run('latestPlaybackTime.position'),1235);
    button.listeners.click();
    assert.match(frame.innerHTML,/aniembed\.se.*autoplay=1.*t=1235/);
    assert.equal(app.run('rankedSources().length'),0);
});

test('closing the anime player cancels fallback without starting a cooldown', async () => {
    const app = await animeMoviePlayer();
    const timer = app.timers.get(app.run('sourceSession.animeTimeout'));
    app.run('closePlayer()');
    timer.callback();
    assert.equal(app.element('#player-frame').innerHTML,'');
    assert.equal(app.run('preferredAnimeOrigin()'), 'https://aniembed.se');
});

test('AniEmbed owns the opening and ending controls while the catalog advances once on completion', async () => {
    let introRequests = 0;
    const app = seriesPlayer(async () => seasonResponse(1,[{number:1},{number:2},{number:3}]),
        async () => {
            introRequests++;
            return {ok:true,json:async () => ({status:'missing'})};
        });
    await settle();
    await signInRememberedProfile(app);
    app.run(`window.location = {origin:'http://127.0.0.1:8000'};
        titleIndex.get('tv:42').genres = ['Anime'];
        const originalFetch = fetch;
        fetch = (url,options) => url.startsWith('/playback/anime/') ? Promise.resolve({ok:true,json:async () => ({id:21676,episode:Number(url.split('/').pop())})}) : originalFetch(url,options)`);
    await app.run("openPlayer('tv:42')");
    await settle();
    const frame = app.element('#player-frame');
    assert.match(frame.innerHTML,/aniembed\.se.*hasNext=0/);
    assert.doesNotMatch(frame.innerHTML,/hide=next/);
    const send = (event,time) => app.run(`handlePlayerMessage({origin:animeOrigin,source:$('#cinesrc-player').contentWindow,
        data:{source:'aniembed',version:1,type:'event',name:'${event}',data:{currentTime:${time},duration:1400}}})`);
    const commands = [];
    app.element('#cinesrc-player').contentWindow.postMessage = (message,origin) => commands.push([message.name,message.data.time,origin]);
    send('play',55);
    assert.equal(app.element('#intro-controls').hidden,true);
    assert.equal(introRequests,0);
    app.run("document.fullscreenElement = $('#cinesrc-player'); syncFullscreenControls()");
    send('progress',90);
    assert.equal(app.element('#intro-controls').hidden,true);
    assert.deepEqual(commands,[]);
    send('progress',1389);
    assert.equal(app.element('#up-next').hidden,true);
    assert.equal(app.run('playbackEpisode'),1);
    send('ended',1400);
    await settle();
    assert.equal(app.run('playbackEpisode'),2);
    send('error',0);
    assert.match(frame.innerHTML,/anisrc\.ru.*autonext=0/);
    app.run("handlePlayerMessage({origin:animeBackupOrigin,source:$('#cinesrc-player').contentWindow,data:{type:'PLAYER_EVENT',data:{player_info:{anilist:'21676',episode:2},player_status:'playing',player_duration:1400,player_progress:99}}})");
    assert.equal(app.element('#up-next').hidden,false);
});

test('anime episodes ignore stale matches and never use CineSrc on mapping failure', async () => {
    const app = seriesPlayer(async () => seasonResponse(1,[{number:1},{number:2}]));
    app.run("window.location = {origin:'http://127.0.0.1:8000'}");
    await settle();
    await signInRememberedProfile(app);
    app.run(`titleIndex.get('tv:42').genres = ['Anime'];
        const originalFetch = fetch;
        let finishMapping;
        fetch = url => url === '/playback/anime/tv/42/1/1' ? new Promise(resolve => finishMapping = resolve)
            : url === '/playback/anime/tv/42/1/2' ? Promise.resolve({ok:false}) : originalFetch(url)`);
    await app.run("openPlayer('tv:42')");
    assert.match(app.element('#player-frame').innerHTML,/aria-hidden="true"/);
    app.run('playSelectedEpisode(2); finishMapping({ok:true,json:async () => ({id:77,episode:1})})');
    await settle();
    assert.equal(app.element('#player-frame').innerHTML,'');
    assert.equal(app.element('#retry-player').hidden,false);
    app.run('fetch = async () => ({ok:true,json:async () => ({id:78,episode:8})})');
    await app.element('#retry-player').listeners.click();
    assert.match(app.element('#player-frame').innerHTML,/aniembed\.se\/e\/78\/8\?/);
    app.run("handlePlayerMessage({origin:animeOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'aniembed',version:1,type:'event',name:'error'}})");
    assert.match(app.element('#player-frame').innerHTML,/anisrc\.ru\/embed\/anime\/78\/8/);
});

test('repeated poor primary measurements shorten silent discovery only with a reliable backup', async () => {
    const app = await sourcePlayer();
    app.run("recordSourceScore('nebula',.3); recordSourceScore('nebula',.4); mountPlayer()");
    assert.equal(app.run('sourceSession.discoveryTimer'),undefined);
    app.run("recordSourceScore('mist',.98); mountPlayer()");
    const timer = app.timers.get(app.run('sourceSession.discoveryTimer'));
    assert.equal(timer.delay,2000);
    timer.callback();
    assert.match(app.element('#player-frame').innerHTML,/lastserver=mist/);
});

test('a CineSrc error during active playback resumes the ranked backup at the latest position', async () => {
    const app = await sourcePlayer();
    app.run("recordSourceScore('mist',.98); mountPlayer({position:70,duration:600})");
    app.send('sourceused',{sourceId:'nebula'});
    app.send('play');
    app.send('timeupdate',{currentTime:70});
    app.send('timeupdate',{currentTime:89},19);
    app.send('error');
    assert.match(app.element('#player-frame').innerHTML,/lastserver=mist.*autoplay=true.*t=89/);
});

test('mobile resume keeps both choices outside the embed and preserves the decision on retry', async () => {
    const app = await sourcePlayer();
    app.motion.matches = true;
    const frame = app.element('#player-frame');
    app.run("recordSourceScore('mist',.99); mountPlayer({position:322,duration:2760})");
    assert.equal(app.element('#resume-label').textContent,'Resume from 5:22?');
    assert.equal(app.element('#resume-choice').hidden,false);
    assert.equal(frame.innerHTML,'');
    assert.equal(app.element('#try-backup').hidden,true);
    app.element('#resume-continue').listeners.click();
    assert.equal(app.element('#resume-choice').hidden,true);
    assert.match(frame.innerHTML,/lastserver=nebula.*autoplay=true.*continueprompt=false.*t=322/);
    app.send('error');
    assert.match(frame.innerHTML,/lastserver=mist.*continueprompt=false.*t=322/);
    app.run('mountPlayer({position:3723,duration:7200})');
    assert.equal(app.element('#resume-label').textContent,'Resume from 1:02:03?');
    app.element('#resume-restart').listeners.click();
    assert.match(frame.innerHTML,/autoplay=true.*continueprompt=false/);
    assert.doesNotMatch(frame.innerHTML,/[?&]t=\d/);
    assert.equal(app.run('latestPlaybackTime'),null);
});

test('Nebula is always requested first and ranked backups use only recent profile history', async () => {
    const app = await sourcePlayer();
    const frame = app.element('#player-frame');
    assert.match(frame.innerHTML,/prioritize=true.*lastserver=nebula/);
    app.sample(12,15);
    app.sample('slower',8);
    app.send('sourceused',{sourceId:'unproven'});
    app.run('mountPlayer()');
    assert.match(frame.innerHTML,/lastserver=nebula/);
    app.send('error');
    assert.match(frame.innerHTML,/prioritize=true.*lastserver=12/);
    app.run("playbackProfileId = 'guest'; mountPlayer()");
    app.send('error');
    assert.doesNotMatch(frame.innerHTML,/lastserver/);
    app.run("playbackProfileId = 'joen'; clock += 7 * 86400000; mountPlayer()");
    app.send('error');
    assert.doesNotMatch(frame.innerHTML,/lastserver/);
});

test('inactive servers retain previous stats across writes and rejoin with a fresh score', async () => {
    const app = await sourcePlayer();
    app.sample('Mist',15);
    app.run('clock += 7 * 86400000; mountPlayer()');
    app.element('#player-insights').listeners.click();
    const list = app.element('#source-rankings');
    assert.match(list.innerHTML,/Inactive.*Mist.*1 session.*100%/s);
    assert.doesNotMatch(list.innerHTML,/Preferred|Current/);
    assert.equal(app.element('#insights-empty').hidden,true);
    assert.equal(app.element('#reset-rankings').hidden,false);
    app.sample('Nebula',14);
    app.run("recordSourceScore('Mist',0); mountPlayer()");
    assert.match(app.element('#player-frame').innerHTML,/lastserver=nebula/);
    assert.match(list.innerHTML,/Active.*Nebula.*Inactive.*Mist/s);
    assert.equal(app.run('rankedBackup()'),undefined);
    app.sample('Mist',9);
    assert.doesNotMatch(list.innerHTML,/Inactive/);
    assert.match(list.innerHTML,/Mist.*2 sessions.*1 slow \/ 2 checks.*60%/s);
    assert.equal(app.run("rankedSources().filter(item => item.id === 'Mist').length"),1);
    app.run('clock += 7 * 86400000; renderServerInsights()');
    app.element('#reset-rankings').listeners.click();
    app.element('#clear-rankings').listeners.click();
    assert.equal(list.innerHTML,'');
    assert.equal(app.element('#insights-empty').hidden,false);
});

test('Nebula leaves Learning despite repeated source and speed reports and missing duration', async () => {
    const app = await sourcePlayer();
    app.send('play');
    for (let second = 0; second <= 65; second += 5) {
        app.send('sourceused',{sourceId:'nebula'});
        app.send('ratechange',{playbackRate:1});
        app.send('timeupdate',{currentTime:String(454 + second),duration:null},5);
        if (second === 15) assert.equal(app.element('#player-source').textContent,'nebula · 100%');
    }
    assert.equal(app.run('rankedSources()[0].checks'),4);
    assert.equal(app.run('rankedSources()[0].sessions'),1);
});

test('quiet players are sampled through trusted position replies and polling stops on pause and close', async () => {
    const app = await sourcePlayer();
    const requests = [];
    app.element('#cinesrc-player').contentWindow.postMessage = (data,origin) => requests.push([data.command,origin]);
    const tick = (seconds = 5) => {
        const id = app.run('sourceCheckTimer');
        const timer = app.timers.get(id);
        app.timers.delete(id);
        app.run(`clock += ${seconds * 1000}`);
        timer.callback();
    };
    app.send('sourceused',{sourceId:'nebula'});
    app.send('play');
    for (const result of [454,459,464,469]) {
        tick();
        app.send('response',{command:'getCurrentTime',result});
    }
    assert.equal(requests.length,4);
    assert.deepEqual(requests[0],['getCurrentTime','https://cinesrc.st']);
    assert.equal(app.element('#player-source').textContent,'nebula · 100%');
    app.send('timeupdate',{currentTime:473},4);
    tick(1);
    assert.equal(requests.length,4);
    app.send('pause');
    assert.equal(app.run('sourceCheckTimer'),null);
    app.send('play');
    tick();
    app.send('sourceused',{sourceId:'mist'});
    app.send('response',{command:'getCurrentTime',result:479});
    assert.equal(app.run('sourceSession.start'),null);
    for (let index = 0; index < 5; index++) tick();
    assert.equal(app.element('#player-source').textContent,'mist · No timing data');
    app.send('timeupdate',{currentTime:504});
    assert.equal(app.element('#player-source').textContent,'mist · Learning');
    app.run('closePlayer()');
    assert.equal(app.run('sourceCheckTimer'),null);
});

test('lost timing replaces a stale percentage and recovery starts a fresh check', async () => {
    const app = await sourcePlayer();
    app.sample('mist',15);
    app.element('#cinesrc-player').contentWindow.postMessage = () => {};
    for (let i = 0; i < 5; i++) {
        app.run('clock += 5000');
        app.timers.get(app.run('sourceCheckTimer')).callback();
    }
    assert.equal(app.element('#player-source').textContent,'mist · No timing data');
    app.send('timeupdate',{currentTime:16});
    assert.equal(app.run('rankedSources()[0].checks'),1);
    app.send('timeupdate',{currentTime:30.96},15);
    assert.equal(app.element('#player-source').textContent,'mist · 100%');
    assert.equal(app.run('rankedSources()[0].checks'),2);
});

test('server names are matched consistently and a complete stall changes the next ranking', async () => {
    const app = await sourcePlayer();
    app.sample('Comet',15);
    app.sample('mist',14);
    app.send('sourceused',{sourceId:'comet'});
    app.send('timeupdate',{currentTime:20});
    app.send('sourceused',{sourceId:' Comet '},7);
    app.send('timeupdate',{currentTime:20},8);
    assert.equal(app.run('rankedSources().length'),2);
    assert.equal(app.run('rankedSources()[1].checks'),2);
    assert.equal(app.run('rankedSources()[1].score'),.6);
    assert.equal(app.run('rankedBackup()'),'mist');
    assert.equal(app.run('rankedSources()[1].sessions'),1);
});

test('a stalled reading at the timeout boundary only retries once and never credits the old frame', async () => {
    const app = await sourcePlayer();
    app.sample('mist',15);
    app.run('mountPlayer({position:75,duration:600})');
    app.send('sourceused',{sourceId:'nebula'});
    app.send('play');
    app.send('timeupdate',{currentTime:0});
    app.send('timeupdate',{currentTime:0},15);
    assert.match(app.element('#player-frame').innerHTML,/lastserver=mist.*t=75/);
    assert.equal(app.run('latestPlaybackTime.position'),75);
    assert.equal(app.run('rankedSources()[1].score'),0);
    assert.equal(app.run('rankedSources()[1].checks'),1);
    assert.equal(app.run('sourceSession.retryCount'),1);
});

test('a failed browser storage write still shows the measured score for this visit', async () => {
    const app = await sourcePlayer();
    app.run("localStorage.setItem = () => { throw new Error('Quota exceeded'); }");
    app.sample('nebula',12);
    assert.equal(app.element('#player-source').textContent,'nebula · 80%');
    assert.equal(app.run("rankedSources('guest').length"),0);
});

test('server insights follow the current source and refresh scores without remounting playback', async () => {
    const app = await sourcePlayer();
    const frame = app.element('#player-frame').innerHTML;
    app.send('sourceused',{sourceId:'Mist'});
    app.send('play');
    assert.equal(app.element('#player-source').textContent,'Mist · Learning');
    app.element('#player-insights').listeners.click();
    assert.equal(app.element('#server-insights').open,true);
    assert.equal(app.element('#insights-empty').hidden,false);
    app.sample('Mist',15);
    app.sample('<test>',9);
    const list = app.element('#source-rankings');
    assert.match(list.innerHTML,/Mist/);
    assert.doesNotMatch(list.innerHTML,/Backup/);
    assert.match(list.innerHTML,/&lt;test&gt;.*Current/s);
    assert.doesNotMatch(list.innerHTML,/<test>/);
    assert.match(list.innerHTML,/1 session · 1 slow \/ 1 check/);
    assert.equal(app.element('#player-insights').dataset.rating,'Fair');
    app.send('timeupdate',{currentTime:24},15);
    assert.match(list.innerHTML,/1 session · 1 slow \/ 2 checks/);
    app.element('#close-insights').listeners.click();
    assert.equal(app.element('#player-frame').innerHTML,frame);
    assert.equal(app.run('playbackPlaying'),true);
});

test('a live insights check reads rankings once and leaves unchanged rows mounted', async () => {
    const app = await sourcePlayer();
    app.sample('Mist',15);
    app.element('#player-insights').listeners.click();
    const list = app.element('#source-rankings');
    let html = list.innerHTML, writes = 0;
    Object.defineProperty(list,'innerHTML',{get:() => html, set:value => { html = value; writes++; }});
    app.run(`let rankingReads = 0;
        const originalGet = localStorage.getItem;
        localStorage.getItem = key => {
            if (key === sourceHistoryKey()) rankingReads++;
            return originalGet(key);
        }`);
    app.send('timeupdate',{currentTime:24},15);
    assert.equal(app.run('rankingReads'),1);
    assert.equal(writes,1);
    assert.match(html,/Latest check 60%/);
    assert.equal(app.element('#player-source').textContent,'Mist · 84%');
    app.run('updateSourceIndicator()');
    assert.equal(writes,1);
});

test('profile insights and confirmed resets affect only the selected profile', async () => {
    const app = await sourcePlayer();
    app.sample(12,15);
    app.run("closePlayer(); activeProfile = profiles.find(profile => profile.id === 'guest')");
    app.storage.set('void.sources.v1:guest',JSON.stringify([{id:'Nebula',score:.95,updatedAt:app.run('Date.now()')}]));
    app.element('#profile-insights').listeners.click();
    const list = app.element('#source-rankings');
    assert.match(list.innerHTML,/Nebula/);
    assert.doesNotMatch(list.innerHTML,/Current|Server 12/);
    app.element('#reset-rankings').listeners.click();
    app.element('#keep-rankings').listeners.click();
    assert.equal(app.run("rankedSources('guest').length"),1);
    app.element('#reset-rankings').listeners.click();
    app.element('#clear-rankings').listeners.click();
    assert.equal(app.run("rankedSources('guest').length"),0);
    assert.equal(app.run("rankedSources('joen').length"),1);
    assert.equal(app.element('#insights-empty').hidden,false);
});

test('movies share the current profile ranking even when a previous title had a different preference', async () => {
    const app = await sourcePlayer();
    const frame = app.element('#player-frame');
    app.sample('storm',14);
    app.run("playbackData.id = '99'; mountPlayer()");
    app.send('error');
    assert.match(frame.innerHTML,/lastserver=storm/);
    app.send('sourceused',{sourceId:'storm'});
    app.send('play');
    app.send('timeupdate',{currentTime:0});
    app.send('timeupdate',{currentTime:0},7);
    app.sample('mist',15);
    assert.equal(app.storage.has('void.sourceTitles.v1:joen'),false);
    app.run('mountPlayer()');
    app.send('error');
    assert.match(frame.innerHTML,/lastserver=mist/);
    app.run("playbackData.id = '42'; mountPlayer()");
    app.send('error');
    assert.match(frame.innerHTML,/lastserver=mist/);
    app.run("playbackData.id = '99'; playbackProfileId = 'guest'; mountPlayer()");
    app.send('error');
    assert.doesNotMatch(frame.innerHTML,/lastserver/);
});

test('the most recently measured server wins a tie, matching Server Insights', async () => {
    const app = await sourcePlayer();
    for (const [sourceId,delay] of [['mist',1],['storm',11]]) {
        app.send('sourceused',{sourceId});
        app.send('loadedmetadata',{},delay);
        app.sample(sourceId,15);
    }
    app.run('mountPlayer()');
    app.send('error');
    assert.match(app.element('#player-frame').innerHTML,/lastserver=storm/);
    assert.equal(app.run('rankedSources()[0].id'),'storm');
});

test('a confirmed stalled start retries a known alternative once and keeps resume time', async () => {
    const app = await sourcePlayer();
    app.sample('nebula',14);
    app.sample('storm',15);
    app.run('mountPlayer({position:75,duration:600})');
    const frame = app.element('#player-frame');
    const stall = id => {
        app.send('sourceused',{sourceId:id});
        app.send('play');
        app.send('timeupdate',{currentTime:75});
        app.send('timeupdate',{currentTime:75},10);
        const timer = app.timers.get(app.run('startupTimer'));
        assert.equal(timer.delay,15000);
        app.run('clock += 5000');
        timer.callback();
    };
    stall('nebula');
    assert.match(frame.innerHTML,/lastserver=storm.*autoplay=true.*t=75/);
    const retry = app.run('sourceSession');
    stall('storm');
    assert.equal(app.run('sourceSession'),retry);
    assert.equal(app.run('nextRankedBackup(sourceSession)'),undefined);
    assert.equal(app.run('rankedSources()[0].id'),'storm');
});

test('startup checks leave paused, playing, manually switched and party streams alone', async () => {
    const app = await sourcePlayer();
    app.sample('backup',14);
    app.sample('storm',15);
    app.run('mountPlayer()');
    app.send('sourceused',{sourceId:'storm'});
    assert.equal(app.run('startupTimer'),null);
    app.send('response',{command:'getPaused',result:true});
    assert.equal(app.run('startupTimer'),null);
    app.send('play');
    app.send('pause');
    assert.equal(app.run('startupTimer'),null);
    app.send('play');
    app.send('timeupdate',{currentTime:0});
    app.send('timeupdate',{currentTime:2},2);
    assert.equal(app.run('startupTimer'),null);
    app.send('sourceused',{sourceId:'other'});
    const session = app.run('sourceSession');
    app.send('timeupdate',{currentTime:2});
    app.send('timeupdate',{currentTime:2},10);
    app.timers.get(app.run('startupTimer')).callback();
    assert.equal(app.run('sourceSession'),session);
    app.run('activeParty = {is_host:false}');
    app.send('sourceused',{sourceId:'backup'});
    assert.equal(app.run('startupTimer'),null);
});

test('startup errors try two distinct ranked backups and preserve resume without looping', async () => {
    const app = await sourcePlayer();
    app.sample('backup',14);
    app.sample('best',15);
    app.run('mountPlayer({position:75,duration:600})');
    const frame = app.element('#player-frame');
    assert.match(frame.innerHTML,/lastserver=nebula/);
    app.send('sourceused',{sourceId:'nebula'});
    app.send('error');
    assert.match(frame.innerHTML,/lastserver=best/);
    assert.match(frame.innerHTML,/t=75/);
    app.send('sourceused',{sourceId:'best'});
    app.send('error');
    assert.match(frame.innerHTML,/lastserver=backup.*t=75/);
    app.send('error');
    assert.match(app.element('#player-status').textContent,/Try another server/);
    app.run('mountPlayer()');
    assert.match(frame.innerHTML,/lastserver=nebula/);
    app.send('error');
    assert.match(frame.innerHTML,/lastserver=best/);
});

test('a stalled first backup advances to the next ranked server for the same episode', async () => {
    const app = seriesPlayer(async () => seasonResponse(1,[{number:1},{number:2}]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    app.run("let clock = Date.now(); Date.now = () => clock; recordSourceScore('comet',1); recordSourceScore('mist',.99); recordSourceScore('light',.95); playSelectedEpisode(2,{season:1,episode:2,position:152,duration:2760})");
    const frame = app.element('#player-frame');
    app.timers.get(app.run('sourceSession.discoveryTimer')).callback();
    assert.match(frame.innerHTML,/lastserver=comet/);
    assert.equal(app.element('#try-backup').textContent,'Try Mist');
    const send = data => app.run(`handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:${JSON.stringify(data)}})`);
    const stall = id => {
        send({type:'cinesrc:sourceused',sourceId:id});
        send({type:'cinesrc:play'});
        send({type:'cinesrc:timeupdate',currentTime:152,duration:2760});
        app.run('clock += 10000');
        send({type:'cinesrc:timeupdate',currentTime:152,duration:2760});
        app.run('clock += 5000');
        app.timers.get(app.run('startupTimer')).callback();
    };
    stall('comet');
    assert.match(frame.innerHTML,/lastserver=mist.*autoplay=true.*s=1.*e=2.*t=152/);
    const last = app.run('sourceSession');
    stall('mist');
    assert.equal(app.run('sourceSession'),last);
    assert.equal(app.run('rankedBackup(sourceSession.attempted)'),'light');
});

test('silent discovery gives backups eight seconds and skips previously requested servers', async () => {
    const app = await sourcePlayer();
    app.sample('comet',15);
    app.sample('mist',14);
    app.run('mountPlayer()');
    app.timers.get(app.run('sourceSession.discoveryTimer')).callback();
    const second = app.timers.get(app.run('sourceSession.discoveryTimer'));
    assert.equal(second.delay,8000);
    second.callback();
    assert.match(app.element('#player-frame').innerHTML,/lastserver=mist/);
    assert.equal(app.element('#try-backup').hidden,true);
});

test('silent series discovery requests Mist once after four seconds and preserves the episode and progress', async () => {
    const app = seriesPlayer(async () => seasonResponse(1,[{number:1},{number:2}]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    app.run("recordSourceScore('mist',.96); playSelectedEpisode(2,{season:1,episode:2,position:79,duration:2400})");
    const frame = app.element('#player-frame');
    const button = app.element('#try-backup');
    assert.match(frame.innerHTML,/lastserver=nebula/);
    assert.equal(button.textContent,'Try Mist');
    assert.equal(button.hidden,false);
    const timer = app.timers.get(app.run('sourceSession.discoveryTimer'));
    assert.equal(timer.delay,4000);
    timer.callback();
    assert.match(frame.innerHTML,/lastserver=mist.*s=1.*e=2.*t=79/);
    assert.equal(button.hidden,true);
    const retry = app.run('sourceSession');
    timer.callback();
    assert.equal(app.run('sourceSession'),retry);
    assert.equal(app.run('rankedBackup()'),'mist');
});

test('manual discovery shortcut works immediately and stale timers cannot interrupt a ready player', async () => {
    const app = await sourcePlayer();
    app.sample('Mist',15);
    app.run('mountPlayer()');
    const button = app.element('#try-backup');
    assert.equal(button.textContent,'Try Mist');
    button.listeners.click();
    assert.match(app.element('#player-frame').innerHTML,/lastserver=Mist/);
    for (const event of ['ready','sourceused','loadedmetadata','play','pause','seeking']) {
        app.run('mountPlayer()');
        const session = app.run('sourceSession');
        const timer = app.timers.get(session.discoveryTimer);
        app.send(event,{sourceId:'nebula'});
        assert.equal(button.hidden,true);
        timer.callback();
        assert.equal(app.run('sourceSession'),session);
    }
});

test('an alternate source before startup requests the ranked backup only once', async () => {
    const app = await sourcePlayer();
    app.sample('mist',15);
    app.run('mountPlayer({position:120,duration:600})');
    app.send('sourceused',{sourceId:'storm'});
    assert.match(app.element('#player-frame').innerHTML,/lastserver=mist.*autoplay=false.*t=120/);
    const retry = app.run('sourceSession');
    app.send('sourceused',{sourceId:'comet'});
    assert.equal(app.run('sourceSession'),retry);
    assert.equal(retry.id,'comet');
    app.run('mountPlayer()');
    const initial = app.run('sourceSession');
    app.send('sourceused',{sourceId:'mist'});
    assert.equal(app.run('sourceSession'),initial);
    app.send('play');
    app.send('sourceused',{sourceId:'storm'});
    assert.equal(app.run('sourceSession'),initial);
    assert.equal(initial.id,'storm');
});

test('Nebula never becomes its own backup and manual changes are left alone', async () => {
    const app = await sourcePlayer();
    app.sample('Nebula',15);
    app.run('mountPlayer()');
    app.send('error');
    assert.doesNotMatch(app.element('#player-frame').innerHTML,/lastserver/);
    app.sample('mist',14);
    app.run('mountPlayer()');
    const initial = app.run('sourceSession');
    app.send('sourceused',{sourceId:'nebula'});
    app.send('sourceused',{sourceId:'storm'});
    assert.equal(app.run('sourceSession'),initial);
    assert.equal(initial.id,'storm');
});

test('an unreliable server alone does not override provider discovery', async () => {
    const app = await sourcePlayer();
    app.sample('slow',8);
    app.run('mountPlayer()');
    app.send('error');
    assert.doesNotMatch(app.element('#player-frame').innerHTML,/lastserver|prioritize/);
});

test('pauses, seeking and playback speed changes do not count as stalls', async () => {
    const app = await sourcePlayer();
    app.sample('smooth',15);
    app.send('pause');
    app.send('play',{},20);
    app.send('timeupdate',{currentTime:16});
    app.send('seeking');
    app.send('seeked',{currentTime:17},20);
    app.send('timeupdate',{currentTime:17});
    app.send('ratechange',{playbackRate:.5});
    app.send('timeupdate',{currentTime:18});
    app.send('timeupdate',{currentTime:26},16);
    assert.equal(app.run('rankedSources()[0].score'),1);
    app.send('timeupdate',{currentTime:27},16);
    assert.ok(app.run('rankedSources()[0].score') < 1);
});

test('closing the player cancels a late mapping response', async () => {
    const pending = [];
    const app = setup(async (url,options) => url.startsWith('/playback/') ? new Promise(resolve => pending.push({resolve,signal:options.signal})) : response([{...title('tv:42','Watch this'),type:'Series'}]), new Map([['void.active',JSON.stringify('joen')]]));
    await settle();
    await signInRememberedProfile(app);
    const opening = app.run("openPlayer('tv:42')");
    assert.equal(pending.length,2);
    app.run('closePlayer()');
    assert.ok(pending.every(request => request.signal.aborted));
    pending[1].resolve(seasonResponse(1,[{number:1}]));
    pending[0].resolve({ok:true,json:async () => ({type:'movie',id:'42',seasons:[]})});
    await opening;
    assert.equal(app.element('#player-frame').innerHTML,'');
    assert.equal(app.element('#player').open,false);
});

test('an empty partial response does not claim a complete search had no matches', async () => {
    const app = setup(async () => ({ok:true,json:async () => ({source:'tmdb',results:[],page:1,has_more:false,unavailable:['movie']})}));
    await settle();
    await signInRememberedProfile(app);
    assert.match(app.element('#catalog').innerHTML, /Search is incomplete/);
    assert.equal(app.element('#catalog-retry').hidden, false);
});

test('new-release carousel advances horizontally after its delay and pauses for interaction and dialogs', async () => {
    const releases = [{...title('movie:81','First release'),backdrop:'https://image.tmdb.org/t/p/w1280/art.jpg',release_date:'2026-10-20'},title('movie:82','Second release')];
    const app = setup(async url => url === '/releases' ? response(releases) : response([]),new Map([['void.active',JSON.stringify('joen')]]),undefined,true);
    await settle();
    await signInRememberedProfile(app);
    assert.match(app.element('#release-track').innerHTML, /First release/);
    assert.doesNotMatch(app.element('#release-track').innerHTML, /Dune: Part Two/);
    assert.match(app.element('#release-track').innerHTML, /data-release-watch="movie:81"/);
    assert.match(app.element('#release-track').innerHTML, /data-save-title="movie:81"/);
    app.run('refreshReleaseRotation()');
    const timer = [...app.timers.values()].find(timer => timer.delay === 3000);
    assert.ok(timer);
    timer.callback();
    assert.equal(app.element('#release-track').style.transform,'translateX(-100%)');
    app.element('.hero').listeners.mouseenter();
    assert.equal([...app.timers.values()].some(timer => timer.delay === 3000),false);
    app.element('.hero').listeners.mouseleave();
    app.element('#release-pause').listeners.click();
    assert.equal(app.element('#release-pause').textContent,'Play');
    assert.equal([...app.timers.values()].some(timer => timer.delay === 3000),false);
    app.element('#release-pause').listeners.click();
    app.element('#player').open = true;
    app.run('refreshReleaseRotation()');
    assert.equal([...app.timers.values()].some(timer => timer.delay === 3000),false);
    app.element('#player').open = false;
    app.motion.matches = true;
    app.run('refreshReleaseRotation()');
    assert.equal([...app.timers.values()].some(timer => timer.delay === 3000),false);
    app.run('changeRelease(-1)');
    assert.equal(app.element('#release-track').style.transform,'translateX(-0%)');
});

test('failed release feeds show a retry option without pretending an old film is new', async () => {
    const app = setup(async url => url === '/releases' ? {ok:false} : response([]),new Map(),undefined,true);
    await settle();
    await signInRememberedProfile(app);
    assert.match(app.element('#release-status').textContent,/couldn’t load/);
    assert.equal(app.element('#retry-releases').hidden,false);
    assert.equal(app.run('releaseMovies.length'),0);
});

test('recent history starts after real playback and survives a new browser without mixing profiles', async () => {
    const app = setup(async url => url.startsWith('/playback/') ? {ok:true,json:async () => ({type:'movie',id:'42',seasons:[]})} : response([title('movie:42','Recently played')]),new Map([['void.active',JSON.stringify('joen')]]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('movie:42')");
    assert.equal(app.database.history.get('joen').size,0);
    app.run("handlePlayerMessage({origin:'https://cinesrc.st',source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:pause',currentTime:120,duration:600}})");
    await settle();
    assert.equal(app.database.history.get('joen').size,0);
    app.run("handlePlayerMessage({origin:'https://cinesrc.st',source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:play'}})");
    app.run("handlePlayerMessage({origin:'https://cinesrc.st',source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:pause',currentTime:120,duration:600}})");
    await settle();
    assert.equal(app.database.history.get('joen').size,1);
    assert.match(app.element('#recent-content').innerHTML,/Recently played/);
    assert.match(app.element('#recent-content').innerHTML,/2 min watched/);
    const reloaded = setup(async () => response([]),new Map(),app.database);
    await settle();
    await signInRememberedProfile(reloaded);
    await reloaded.run("selectProfile('joen'); $('#entry-pin').value = '4567'; confirmProfileTransition()");
    await settle();
    assert.match(reloaded.element('#recent-content').innerHTML,/Recently played/);
    assert.equal(JSON.parse(reloaded.storage.get('void.playback.v1'))['joen:movie:42'].position,120);
    await reloaded.run("selectProfile('guest'); $('#entry-pin').value = '4567'; confirmProfileTransition()");
    await settle();
    assert.doesNotMatch(reloaded.element('#recent-content').innerHTML,/Recently played/);
});

test('history stays with the playback profile if the active profile changes during a save', async () => {
    const app = setup(async url => url.startsWith('/playback/') ? {ok:true,json:async () => ({type:'movie',id:'42',seasons:[]})} : response([title('movie:42','A movie')]),new Map([['void.active',JSON.stringify('joen')]]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('movie:42')");
    app.run("handlePlayerMessage({origin:'https://cinesrc.st',source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:play'}})");
    app.run("activeProfile = profiles.find(profile => profile.id === 'guest'); handlePlayerMessage({origin:'https://cinesrc.st',source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:pause',currentTime:120,duration:600}})");
    await settle();
    assert.equal(app.database.history.get('joen').size,1);
    assert.equal(app.database.history.get('guest')?.size || 0,0);
    assert.doesNotMatch(app.element('#recent-content').innerHTML,/A movie/);
});

test('failed history saves preserve local progress and show an error without a false entry', async () => {
    const app = setup(async url => url.startsWith('/playback/') ? {ok:true,json:async () => ({type:'movie',id:'42',seasons:[]})} : response([title('movie:42','A movie')]),new Map([['void.active',JSON.stringify('joen')]]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('movie:42')");
    app.database.failWrites = true;
    app.run("handlePlayerMessage({origin:'https://cinesrc.st',source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:play'}})");
    app.run("handlePlayerMessage({origin:'https://cinesrc.st',source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:pause',currentTime:120,duration:600}})");
    await settle();
    assert.equal(app.database.history.get('joen').size,0);
    assert.match(app.element('#recent-status').textContent,/Couldn’t save/);
    assert.equal(JSON.parse(app.storage.get('void.playback.v1'))['joen:movie:42'].position,120);
});

test('catalog groups movies and series into all their genres while search stays a single collection', async () => {
    const app = setup(async () => response([
        {...title('movie:42','A mixed movie'),genre:'Horror',genres:['Horror','Romance']},
        {...title('tv:42','A funny series'),type:'Series',genre:'Sci-Fi & Fantasy',genres:['Sci-Fi & Fantasy','Comedy']},
    ]));
    await settle();
    await signInRememberedProfile(app);
    const html = app.element('#catalog').innerHTML;
    assert.match(html,/Horror movies/);
    assert.match(html,/Romance movies/);
    assert.match(html,/Sci-Fi &amp; Fantasy series/);
    assert.match(html,/Comedy series/);
    assert.equal((html.match(/A mixed movie<\/h4>/g) || []).length,2);
    assert.match(html,/genre-posters/);
    app.run("query='mixed'; render()");
    assert.doesNotMatch(app.element('#catalog').innerHTML,/genre-posters/);
    assert.match(app.element('#catalog').innerHTML,/The collection/);
});

test('selected genres use the correct movie and combined TV headings', async () => {
    const app = setup(async () => response([{...title('tv:42','Fantasy series'),type:'Series',genres:['Sci-Fi & Fantasy','Drama']} ]));
    await settle();
    await signInRememberedProfile(app);
    app.run("genre='Fantasy'; render()");
    assert.match(app.element('#catalog').innerHTML,/Sci-Fi &amp; Fantasy series/);
    assert.doesNotMatch(app.element('#catalog').innerHTML,/Drama series/);
});

test('genre row arrows move a page and disable at either end', async () => {
    const app = setup(async () => response([]));
    await settle();
    await signInRememberedProfile(app);
    app.run(`
        const previous = {dataset:{rowDirection:'-1'},addEventListener(event, callback) {this.click = callback;}};
        const next = {dataset:{rowDirection:'1'},addEventListener(event, callback) {this.click = callback;}};
        const track = {scrollLeft:0,clientWidth:600,scrollWidth:1800,addEventListener(event, callback) {this.onScroll = callback;},scrollBy(options) {this.lastScroll = options;this.scrollLeft += options.left;}};
        const carousel = {querySelector(selector) {return selector === '.genre-posters' ? track : selector.includes('-1') ? previous : next;},querySelectorAll() {return [previous,next];}};
        document.querySelector('#catalog').querySelectorAll = selector => selector === '.genre-carousel' ? [carousel] : [];
        initializeRowArrows();
    `);
    assert.equal(app.run('previous.disabled'), true);
    assert.equal(app.run('next.disabled'), false);
    app.run('next.click();track.onScroll();');
    assert.equal(app.run('track.lastScroll.left'), 600);
    assert.equal(app.run('track.lastScroll.behavior'), 'smooth');
    assert.equal(app.run('previous.disabled'), false);
    app.run('next.click();track.onScroll();');
    assert.equal(app.run('next.disabled'), true);
    app.motion.matches = true;
    app.run('previous.click();track.onScroll();');
    assert.equal(app.run('track.lastScroll.left'), -600);
    assert.equal(app.run('track.lastScroll.behavior'), 'instant');
    assert.equal(app.run('next.disabled'), false);
});

const genreFilter = (genre, types) => ({dataset:{genre,types},classList:{toggle() {}},setAttribute() {},addEventListener() {}});

test('the Anime filter is available on Discover and requests movies and series together', async () => {
    const filters = [genreFilter('All','Movies Series'), genreFilter('Anime','Movies Series'), genreFilter('History','Movies')];
    const requested = [];
    const app = setup(async url => {
        const params = new URL(url, 'https://void.test').searchParams;
        requested.push(params);
        return response(params.get('genre') === 'Anime' ? [
            {...title('movie:42','Anime Movie'), genres:['Animation','Anime']},
            {...title('tv:88','Anime Show'), type:'Series', genres:['Animation','Anime']},
        ] : []);
    }, new Map(), undefined, false, filters);
    await settle();
    assert.equal(filters[1].hidden, false);
    assert.equal(filters[2].hidden, false);

    await app.run("genre = 'Anime'; loadCatalog()");
    assert.equal(requested.at(-1).get('type'), 'all');
    assert.equal(requested.at(-1).get('genre'), 'Anime');
    assert.match(app.element('#catalog').innerHTML, /Anime Movie/);
    assert.match(app.element('#catalog').innerHTML, /Anime Show/);
});

test('Discover shows four short curated rows and opens a paginated genre gallery', async () => {
    const calls = [];
    const filters = [genreFilter('All','Movies Series'),genreFilter('Horror','Movies'),genreFilter('Romance','Movies'),genreFilter('Sci-Fi','Movies Series'),genreFilter('Sci-Fi & Fantasy','Series')];
    const app = setup(async url => {
        const params = new URL(url,'https://void.test').searchParams;
        calls.push(params);
        const label = params.get('genre');
        const media = params.get('type');
        return response(Array.from({length:20},(_,index) => ({...title(`${media}:${label}${index}`,`${label} title ${index}`),type:media === 'tv' ? 'Series' : 'Movies',genre:label,genres:[label]})));
    },new Map(),undefined,false,filters);
    await settle();
    await signInRememberedProfile(app);
    assert.equal(calls.length,4);
    assert.equal(calls.filter(params => params.get('type') === 'tv').length,1);
    assert.match(app.element('#catalog').innerHTML,/Romance movies/);
    assert.match(app.element('#catalog').innerHTML,/New movie releases/);
    assert.match(app.element('#catalog').innerHTML,/New series releases/);
    assert.doesNotMatch(app.element('#catalog').innerHTML,/Sci-Fi movies|Sci-Fi &amp; Fantasy series/);
    assert.equal((app.element('#catalog').innerHTML.match(/8 titles to explore/g) || []).length,4);
    assert.equal(calls.filter(params => params.get('collection') === 'recent').length,2);
    assert.equal(filters.find(button => button.dataset.genre === 'Sci-Fi').hidden,false);
    assert.equal(app.element('#load-more').hidden,true);
    assert.match(app.element('#catalog').innerHTML,/data-explore-genre="Romance"/);
    await app.run("openGenreGallery('Movies','Romance')");
    assert.equal(calls.at(-1).get('genre'),'Romance');
    assert.equal(calls.at(-1).get('page'),'1');
    assert.doesNotMatch(app.element('#catalog').innerHTML,/genre-posters|row-arrow/);
    await app.run('loadCatalog(true)');
    assert.equal(calls.at(-1).get('genre'),'Romance');
    assert.equal(calls.at(-1).get('page'),'2');
    const before = calls.length;
    await app.run("page = 'Discover'; genre = 'All'; loadCatalog()");
    assert.equal(calls.length,before);
});

test('Discover preserves successful rows when another genre fails and retries only the failed feed', async () => {
    let failing = true;
    const calls = [];
    const app = setup(async url => {
        const params = new URL(url,'https://void.test').searchParams;
        calls.push(params.get('genre'));
        if (params.get('genre') === 'Romance' && failing) return {ok:false};
        return response([{...title('movie:' + params.get('genre'),params.get('genre') + ' film'),genre:params.get('genre')}]);
    },new Map(),undefined,false,[genreFilter('Horror','Movies'),genreFilter('Romance','Movies')]);
    await settle();
    await signInRememberedProfile(app);
    assert.match(app.element('#catalog').innerHTML,/Horror film/);
    assert.match(app.element('#catalog').innerHTML,/This genre is temporarily unavailable/);
    assert.equal(app.element('#catalog-retry').hidden,false);
    failing = false;
    await app.run('loadCatalog()');
    assert.deepEqual(calls,['All','All','Horror','Romance','Romance']);
    assert.match(app.element('#catalog').innerHTML,/Romance film/);
    assert.doesNotMatch(app.element('#catalog').innerHTML,/temporarily unavailable/);
});

test('leaving Discover cancels its pending feeds without replacing a newer search', async () => {
    const pending = [];
    const filters = [genreFilter('Horror','Movies'),genreFilter('Romance','Movies'),genreFilter('Comedy','Movies')];
    const app = setup((url, options) => {
        const params = new URL(url,'https://void.test').searchParams;
        if (params.get('q')) return Promise.resolve(response([title('movie:99','Search winner')]));
        return new Promise(resolve => pending.push({resolve,signal:options.signal}));
    },new Map(),undefined,false,filters);
    assert.equal(pending.length,4);
    await app.run("query = 'Search winner'; loadCatalog()");
    assert.ok(pending.every(item => item.signal.aborted));
    pending.forEach(item => item.resolve(response([title('movie:1','Stale genre')])));
    await settle();
    await signInRememberedProfile(app);
    assert.match(app.element('#catalog').innerHTML,/Search winner/);
    assert.doesNotMatch(app.element('#catalog').innerHTML,/Stale genre/);
    assert.equal(pending.length,4);
});

test('entering and leaving profiles require confirmation and Cancel keeps the current profile', async () => {
    const app = setup(async () => response([]));
    await settle();
    await signInRememberedProfile(app);
    app.run("selectProfile('joen')");
    assert.equal(app.run('activeProfile'),null);
    assert.equal(app.element('#profile-confirmation').open,true);
    assert.equal(app.element('#profile-confirm-title').textContent,'Watch as Joen?');
    app.element('#cancel-profile-transition').listeners.click();
    assert.equal(app.run('activeProfile'),null);
    assert.equal(app.element('#profile-confirmation').open,false);
    await app.run("selectProfile('joen'); $('#entry-pin').value = '4567'; confirmProfileTransition()");
    assert.equal(app.run('activeProfile.id'),'joen');
    assert.equal(app.element('#profile-confirmation').open,false);
    app.element('#profile-signout').listeners.click();
    assert.equal(app.run('activeProfile.id'),'joen');
    assert.match(app.element('#profile-confirm-title').textContent,/Leave Joen/);
    app.element('#cancel-profile-transition').listeners.click();
    assert.equal(app.run('activeProfile.id'),'joen');
    app.element('#profile-signout').listeners.click();
    await app.run("$('#entry-pin').value = '4567'; confirmProfileTransition()");
    assert.equal(app.run('activeProfile'),null);
    assert.equal(JSON.parse(app.storage.get('void.active')),null);
    assert.equal(app.element('#profiles').open,true);
    assert.equal(app.element('#profile-confirmation').open,false);
    await app.run("selectProfile('guest'); $('#entry-pin').value = '4567'; confirmProfileTransition()");
    assert.equal(app.run('activeProfile.id'),'guest');
});

test('watchlist failures allow authenticated profile entry and offer retry without allowing unsafe saves', async () => {
    const app = setup(async () => response([]),new Map([['void.active',JSON.stringify('joen')]]));
    await settle();
    await signInRememberedProfile(app);
    app.run("readWatchlist = async () => {throw new Error('Could not load this profile.');}; selectProfile('guest')");
    await app.run("$('#entry-pin').value = '4567'; confirmProfileTransition()");
    await settle();
    assert.equal(app.run('activeProfile.id'),'guest');
    assert.equal(app.element('#profile-confirmation').open,false);
    app.run("page = 'My list'; render()");
    assert.equal(app.element('#catalog-retry').hidden,false);
    await app.run("toggleSave('movie:693134')");
    assert.match(app.element('#toast').textContent,/couldn’t sync/);
    app.run("readWatchlist = async id => { savedLists[id] = ['movie:693134']; }");
    app.element('#catalog-retry').listeners.click();
    await settle();
    assert.equal(app.element('#catalog-retry').hidden,true);
    assert.match(app.element('#catalog').innerHTML,/Dune: Part Two/);
    assert.equal(app.element('#confirm-profile-transition').disabled,false);
});

test('Movies and Series each load independent full genre rows and reuse Discover feeds', async () => {
    const calls = [];
    const app = setup(async url => {
        const params = new URL(url,'https://void.test').searchParams;
        calls.push(params.get('type') + ':' + params.get('genre'));
        const label = params.get('genre');
        return response(Array.from({length:20},(_,index) => ({...title('movie:' + index,label + ' film ' + index),genres:[label],type:params.get('type') === 'tv' ? 'Series' : 'Movies'})));
    },new Map(),undefined,false,[genreFilter('Horror','Movies'),genreFilter('Romance','Movies'),genreFilter('Comedy','Movies Series')]);
    await settle();
    await signInRememberedProfile(app);
    const count = calls.length;
    await app.run("page = 'Movies'; loadCatalog()");
    assert.equal(calls.length,count + 1);
    assert.equal((app.element('#catalog').innerHTML.match(/20 titles to explore/g) || []).length,3);
    assert.doesNotMatch(app.element('#catalog').innerHTML,/Comedy series/);
    await app.run("page = 'Series'; loadCatalog()");
    assert.match(app.element('#catalog').innerHTML,/Comedy series/);
    assert.doesNotMatch(app.element('#catalog').innerHTML,/Horror movies|Romance movies/);
    assert.equal(app.element('#load-more').hidden,true);
});

function seriesPlayer(fetchSeason, fetchIntro = async () => ({ok:true,json:async () => ({status:'timed'})})) {
    return setup(async (url,options) => {
        if (url.endsWith('/intro')) return fetchIntro(url,options);
        if (url.startsWith('/playback/tv/')) return fetchSeason(url,options);
        if (url.startsWith('/playback/')) return {ok:true,json:async () => ({type:'tv',id:'42',seasons:[{number:1,name:'Season 1',episodes:3},{number:2,name:'Season 2',episodes:2}]})};
        return response([{...title('tv:42','Series to watch'),type:'Series'}]);
    },new Map([['void.active',JSON.stringify('joen')]]));
}
const seasonResponse = (season,episodes) => ({ok:true,json:async () => ({season,episodes})});

test('server retries share intro metadata only for the current episode', async () => {
    let requests = 0, finish;
    const app = seriesPlayer(async () => seasonResponse(1,[{number:1},{number:2}]), async () => {
        requests++;
        return new Promise(resolve => { finish = resolve; });
    });
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    app.run("mountPlayer(null,{backup:'mist'})");
    assert.equal(requests,1);
    finish({ok:true,json:async () => ({status:'missing'})});
    await settle();
    assert.equal(app.run('sourceSession.intro.status'),'missing');
    app.run("mountPlayer(null,{backup:'comet'})");
    await settle();
    assert.equal(requests,1);
    assert.equal(app.run('sourceSession.intro.status'),'missing');
    app.run('playSelectedEpisode(2)');
    assert.equal(requests,2);
    assert.equal(app.run('sourceSession.intro'),undefined);
});

test('old episode and series preferences cannot override the shared ranking or reselect Nebula', async () => {
    const app = seriesPlayer(async () => seasonResponse(1,[{number:1},{number:2},{number:3}]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    const frame = app.element('#player-frame');
    app.storage.set('void.sourceTitles.v1:joen',JSON.stringify(['tv:42','tv:42:2','tv:42:1:2'].map(scope => ({
        scope,id:'light',score:1,updatedAt:Date.now(),
    }))));
    app.run("recordSourceScore('light',.92); recordSourceScore('mist',.99); playSelectedEpisode(2)");
    assert.match(frame.innerHTML,/lastserver=nebula/);
    assert.equal(app.element('#try-backup').textContent,'Try Mist');
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:error'}})");
    assert.match(frame.innerHTML,/lastserver=mist/);
    assert.equal(app.element('#try-backup').textContent,'Try Light');
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:sourceused',sourceId:'nebula'}})");
    assert.match(frame.innerHTML,/lastserver=light/);
    app.run('playSelectedEpisode(3)');
    assert.equal(app.run('rankedBackup()'),'mist');
    app.run('const future = Date.now() + 7 * 86400000; Date.now = () => future; playSelectedEpisode(1)');
    assert.equal(app.run('rankedBackup()'),undefined);
});

test('series allow manual intro skipping and follow automatic episode changes without replacing the player', async () => {
    const app = seriesPlayer(async url => seasonResponse(Number(url.split('/').pop()),[{number:1},{number:2}]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    const frame = app.element('#player-frame');
    assert.match(frame.innerHTML,/autonext=false/);
    assert.match(frame.innerHTML,/autoskip=false/);
    const send = data => app.run(`handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:${JSON.stringify(data)}})`);
    send({type:'cinesrc:play'});
    send({type:'cinesrc:timeupdate',currentTime:10,duration:1200});
    send({type:'cinesrc:skipintro',time:85});
    send({type:'cinesrc:seeked',currentTime:85,duration:1200});
    assert.equal(app.element('#intro-controls').hidden,true);
    const progress = () => JSON.parse(app.storage.get('void.playback.v1'))['joen:tv:42'];
    assert.equal(progress().position,85);
    frame.innerHTML = 'live iframe';
    send({type:'cinesrc:nextepisode',season:1,episode:2,internalNavigation:true});
    assert.equal(frame.innerHTML,'live iframe');
    assert.match(app.element('#episode-tiles').innerHTML,/EP 02 · CURRENT/);
    assert.equal(app.run('latestPlaybackTime'),null);
    send({type:'cinesrc:play'});
    send({type:'cinesrc:timeupdate',currentTime:20,duration:1200});
    assert.equal(progress().episode,2);
    send({type:'cinesrc:nextepisode',season:2,episode:1,internalNavigation:true});
    await settle();
    assert.equal(frame.innerHTML,'live iframe');
    assert.equal(app.element('#player-season').value,'2');
    assert.match(app.element('#episode-tiles').innerHTML,/EP 01 · CURRENT/);
    send({type:'cinesrc:timeupdate',currentTime:12,duration:900});
    assert.equal(progress().season,2);
    assert.equal(progress().episode,1);
});

test('both fullscreen modes expose timed intros and the next episode without changing inline prompts', async () => {
    const app = seriesPlayer(async () => seasonResponse(1,[{number:1},{number:2}]),
        async () => ({ok:true,json:async () => ({status:'timed',start:274.5,end:324})}));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    await settle();
    const overlay = app.element('#episode-overlay');
    overlay.matches = () => overlay.open;
    overlay.showPopover = () => overlay.open = true;
    overlay.hidePopover = () => overlay.open = false;
    overlay.removeAttribute = name => delete overlay[name];
    const send = position => app.run(`handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:play',currentTime:${position},duration:600}})`);
    const intro = app.element('#intro-controls');
    let seek;
    app.element('#cinesrc-player').contentWindow.postMessage = message => seek = message;
    send(280);
    assert.equal(intro.hidden,true);
    app.run("document.fullscreenElement = $('#player-screen'); syncFullscreenControls()");
    assert.equal(intro.hidden,false);
    assert.equal(app.element('#intro-end').hidden,true);
    app.run("document.fullscreenElement = $('#cinesrc-player'); syncFullscreenControls()");
    assert.equal(overlay.open,true);
    assert.equal(app.element('#up-next').hidden,true);
    send(274);
    assert.equal(intro.hidden,true);
    send(274.5);
    app.element('#skip-intro').listeners.click();
    assert.equal(seek.args[0],324);
    send(324);
    assert.equal(intro.hidden,true);
    send(579);
    assert.equal(app.element('#up-next').hidden,true);
    send(580);
    assert.equal(app.element('#play-next').textContent,'Next episode · 20s');
    assert.equal(app.element('#up-next').hidden,false);
    app.run('document.fullscreenElement = null; syncFullscreenControls()');
    assert.equal(overlay.open,false);
    assert.equal(app.element('#up-next').hidden,false);
});

test('episode prompts stay hidden during dialogue and the intro, then count down only near the end', async () => {
    const app = seriesPlayer(async url => url.endsWith('/2') ? seasonResponse(2,[{number:1},{number:2}]) : seasonResponse(1,[{number:1},{number:2},{number:3}]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    app.run('playSelectedEpisode(2)');
    const send = (type,position) => app.run(`handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:${type}',currentTime:${position},duration:3262}})`);
    send('play',59);
    assert.equal(app.element('#intro-controls').hidden,true);
    send('timeupdate',322);
    assert.equal(app.element('#up-next').hidden,true);
    send('timeupdate',3242);
    assert.equal(app.element('#up-next').hidden,false);
    assert.match(app.element('#play-next').textContent,/20s/);
    send('seeked',322);
    assert.equal(app.element('#up-next').hidden,true);
    send('timeupdate',3250);
    app.element('#cancel-next').listeners.click();
    send('ended',3262);
    assert.equal(app.run('playbackEpisode'),2);
    app.run('playSelectedEpisode(2)');
    send('play',3250);
    send('ended',3262);
    assert.equal(app.run('playbackEpisode'),3);
    assert.match(app.element('#player-frame').innerHTML,/autoplay=true/);
    send('play',3250);
    assert.equal(app.element('#up-next').hidden,false);
    app.element('#play-next').listeners.click();
    await settle();
    assert.match(app.element('#player-frame').innerHTML,/autoplay=true.*s=2.*e=1/);
    app.run('playSelectedEpisode(2)');
    send('play',3250);
    assert.equal(app.element('#up-next').hidden,true);
});

test('manual intro fallback seeks to a saved series timestamp and never jumps backwards', async () => {
    const app = seriesPlayer(async () => seasonResponse(1,[{number:1},{number:2}]), async () => ({ok:true,json:async () => ({status:'missing'})}));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    const messages = [];
    app.element('#cinesrc-player').contentWindow.postMessage = (data, origin) => messages.push([data.command,...data.args,origin]);
    const send = (type,position) => app.run(`handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:${type}',currentTime:${position},duration:1200}})`);
    const controls = app.element('#intro-controls'), select = app.element('#intro-end'), skip = app.element('#skip-intro');
    assert.equal(controls.hidden,true);
    send('play',18);
    await settle();
    assert.equal(controls.hidden,false);
    assert.equal(select.value,'90');
    select.value = '105';
    select.listeners.change();
    assert.equal(messages.length,0);
    skip.listeners.click();
    assert.deepEqual(messages,[['seek',105,'https://cinesrc.st']]);
    send('seeked',105);
    assert.equal(controls.hidden,true);
    send('seeked',1);
    assert.equal(controls.hidden,false);
    skip.listeners.click();
    assert.equal(messages.length,2);
    send('timeupdate',106);
    assert.equal(controls.hidden,true);
    send('timeupdate',15);
    assert.equal(controls.hidden,false);
    app.run('playSelectedEpisode(2)');
    await settle();
    assert.equal(select.value,'105');
    send('play',110);
    skip.listeners.click();
    assert.equal(messages.length,2);
    send('timeupdate',181);
    assert.equal(controls.hidden,true);
});

test('a temporary metadata failure retries in the background without interrupting playback', async () => {
    let calls = 0;
    const app = seriesPlayer(async () => seasonResponse(1,[{number:1}]), async () => {
        calls++;
        return calls === 1 ? {ok:false,status:503} : {ok:true,json:async () => ({status:'missing'})};
    });
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    await settle();
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:play',currentTime:20,duration:1200}})");
    assert.equal(app.element('#intro-controls').hidden,true);
    const frame = app.element('#player-frame').innerHTML;
    [...app.timers.values()].find(timer => timer.delay === 1500).callback();
    await settle();
    assert.equal(calls,2);
    assert.equal(app.element('#intro-controls').hidden,false);
    assert.equal(app.element('#player-frame').innerHTML,frame);
});

test('stale, unavailable and confirmed absent intro markers never enable manual skipping', async () => {
    let finish;
    const app = seriesPlayer(async () => seasonResponse(1,[{number:1},{number:2},{number:3}]), async url => {
        if (url.endsWith('/1/intro')) return new Promise(resolve => { finish = resolve; });
        if (url.endsWith('/2/intro')) return {ok:false};
        return {ok:true,json:async () => ({status:'none'})};
    });
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    const play = () => app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:play',currentTime:15,duration:1200}})");
    play();
    assert.equal(app.element('#intro-controls').hidden,true);
    app.run('playSelectedEpisode(2)');
    play();
    finish({ok:true,json:async () => ({status:'missing'})});
    await settle();
    assert.equal(app.element('#intro-controls').hidden,true);
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:nextepisode',season:1,episode:3,internalNavigation:true}})");
    await settle();
    play();
    assert.equal(app.element('#intro-controls').hidden,true);
});

test('watch party guests stay on the host episode with independent auto-next disabled', async () => {
    const app = seriesPlayer(async () => seasonResponse(1,[{number:1},{number:2}]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    app.run("activeParty = {is_host:false,season:1,episode:1,position:42,host_name:'Host',participants:[]}; mountPlayer(guestPartyProgress(activeParty))");
    assert.match(app.element('#player-frame').innerHTML,/autonext=false/);
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:play',currentTime:42,duration:1000}})");
    assert.equal(app.element('#intro-controls').hidden,true);
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:nextepisode',season:1,episode:2,internalNavigation:true}})");
    assert.match(app.element('#player-frame').innerHTML,/e=1.*t=42/);
    assert.equal(app.run('playbackEpisode'),1);
});

test('episode tiles resume playback and let CineSrc handle availability', async () => {
    const app = seriesPlayer(async () => seasonResponse(1,[
        {number:1,name:'<Pilot>',air_date:'2026-01-01',released:true},
        {number:2,name:'Soon',air_date:'2099-01-01',released:false},
        {number:3,name:'Unknown',air_date:null,released:false},
    ]));
    await settle();
    await signInRememberedProfile(app);
    app.storage.set('void.playback.v1',JSON.stringify({'joen:tv:42':{season:1,episode:1,position:45,duration:1000}}));
    await app.run("openPlayer('tv:42')");
    assert.equal(app.element('#episode-count').textContent,'3 listed');
    assert.match(app.element('#episode-tiles').innerHTML,/&lt;Pilot&gt;/);
    assert.match(app.element('#player-frame').innerHTML,/e=1.*t=45/);
    app.run('playSelectedEpisode(2)');
    assert.match(app.element('#player-frame').innerHTML,/e=2/);
    app.run('playSelectedEpisode(3)');
    assert.match(app.element('#player-frame').innerHTML,/e=3/);
    app.run('playSelectedEpisode(1)');
    assert.match(app.element('#player-frame').innerHTML,/<iframe/);
});

test('empty seasons never mount a player and failed episode feeds offer retry', async () => {
    let failed = false;
    const app = seriesPlayer(async () => failed ? {ok:false} : seasonResponse(1,[]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    assert.equal(app.element('#episode-count').textContent,'0 listed');
    assert.equal(app.element('#player-frame').innerHTML,'');
    assert.match(app.element('#player-status').textContent,/No episodes are listed/);
    failed = true;
    await app.run('loadSeasonEpisodes()');
    assert.equal(app.element('#retry-episodes').hidden,false);
    assert.equal(app.element('#player-frame').innerHTML,'');
});

test('an unavailable saved season falls back to the actual season and ignores the speculative response', async () => {
    const requests = [];
    const app = seriesPlayer(async (url,options) => {
        requests.push({url,signal:options.signal});
        return url.endsWith('/9') ? seasonResponse(9,[{number:4}]) : seasonResponse(1,[{number:1}]);
    });
    await settle();
    await signInRememberedProfile(app);
    app.storage.set('void.playback.v1',JSON.stringify({'joen:tv:42':{season:9,episode:4,position:45}}));
    await app.run("openPlayer('tv:42')");
    assert.deepEqual(requests.map(item => item.url),['/playback/tv/42/season/9','/playback/tv/42/season/1']);
    assert.equal(requests[0].signal.aborted,true);
    assert.match(app.element('#player-frame').innerHTML,/s=1.*e=1/);
});

test('late season responses cannot overwrite the newly selected season or reopen a closed player', async () => {
    const pending = [];
    const app = seriesPlayer((url,options) => new Promise(resolve => pending.push({url,resolve,signal:options.signal})));
    await settle();
    await signInRememberedProfile(app);
    const opening = app.run("openPlayer('tv:42')");
    await settle();
    app.element('#player-season').value = '2';
    const second = app.run('loadSeasonEpisodes()');
    pending[1].resolve(seasonResponse(2,[{number:1,name:'Second season',air_date:'2026-01-01',released:true}]));
    await second;
    pending[0].resolve(seasonResponse(1,[{number:1,name:'Stale season',released:true}]));
    await opening;
    assert.match(app.element('#episode-tiles').innerHTML,/Second season/);
    assert.doesNotMatch(app.element('#episode-tiles').innerHTML,/Stale season/);
    const retry = app.run('loadSeasonEpisodes()');
    app.run('closePlayer()');
    assert.equal(pending[2].signal.aborted,true);
    pending[2].resolve(seasonResponse(2,[{number:1,name:'Late',released:true}]));
    await retry;
    assert.equal(app.element('#player-frame').innerHTML,'');
    assert.equal(app.element('#player').open,false);
});

test('new-release Explore more keeps its collection and pagination in a full gallery', async () => {
    const calls = [];
    const app = setup(async url => {
        const params = new URL(url,'https://void.test').searchParams;
        calls.push(params);
        return response(Array.from({length:20},(_,index) => title('movie:' + index,'Release ' + index)));
    },new Map(),undefined,false,[genreFilter('Horror','Movies'),genreFilter('Romance','Movies')]);
    await settle();
    await signInRememberedProfile(app);
    await app.run("openGenreGallery('Series','All','recent')");
    assert.equal(calls.at(-1).get('collection'),'recent');
    assert.equal(calls.at(-1).get('type'),'tv');
    assert.match(app.element('#catalog').innerHTML,/New series releases/);
    assert.doesNotMatch(app.element('#catalog').innerHTML,/genre-carousel/);
    assert.equal((app.element('#catalog').innerHTML.match(/data-movie=/g) || []).length,20);
    await app.run('loadCatalog(true)');
    assert.equal(calls.at(-1).get('collection'),'recent');
    assert.equal(calls.at(-1).get('page'),'2');
});

test('genre rows appear before slower feeds finish and cached tabs restore synchronously', async () => {
    const pending = [];
    const app = setup(() => new Promise(resolve => pending.push(resolve)),new Map(),undefined,false,[genreFilter('Horror','Movies'),genreFilter('Romance','Movies')]);
    assert.match(app.element('#catalog').innerHTML,/Loading titles/);
    pending[0](response([title('movie:101','Ready immediately')]));
    await settle();
    await signInRememberedProfile(app);
    assert.match(app.element('#catalog').innerHTML,/Ready immediately/);
    assert.match(app.element('#catalog').innerHTML,/Loading titles/);
    pending.slice(1).forEach(resolve => resolve(response([title('movie:102','Other row')])));
    await settle();
    app.run("page = 'My list'; loadCatalog()");
    const returning = app.run("page = 'Discover'; loadCatalog()");
    assert.match(app.element('#catalog').innerHTML,/Ready immediately/);
    assert.doesNotMatch(app.element('#catalog').innerHTML,/Finding your next story/);
    await returning;
    assert.equal(pending.length,4);
});

test('offscreen genres wait for visibility and navigation cancels waiting rows', async () => {
    const calls = [];
    const app = setup(async url => { calls.push(url); return response([title('movie:1','Loaded row')]); },new Map(),undefined,false,
        ['Horror','Romance','Comedy','Drama','Action','Fantasy'].map(label => genreFilter(label,'Movies')));
    await settle();
    await signInRememberedProfile(app);
    app.run(`
        globalThis.IntersectionObserver = class { constructor(callback) {} observe() {} disconnect() {} };
        discoverCache.clear();
        page = 'Movies';
        loadCatalog();
    `);
    await settle();
    assert.equal(calls.length,6);
    assert.equal(app.run('pendingRowVisibility.size'),4);
    app.run('pendingRowVisibility.get(2)()');
    await settle();
    assert.equal(calls.length,7);
    await app.run("page = 'My list'; loadCatalog()");
    await settle();
    assert.equal(app.run('pendingRowVisibility.size'),0);
    assert.equal(calls.length,7);
});

test('expired genre rows remain visible while refreshing', async () => {
    let fail = false;
    const app = setup(async () => fail ? {ok:false} : response([title('movie:1','Cached story')]),new Map(),undefined,false,[genreFilter('Horror','Movies')]);
    await settle();
    await signInRememberedProfile(app);
    app.run('discoverCache.forEach(entry => entry.expires = 0)');
    fail = true;
    const refreshing = app.run('loadCatalog()');
    assert.match(app.element('#catalog').innerHTML,/Cached story/);
    await refreshing;
    assert.match(app.element('#catalog').innerHTML,/Cached story/);
    assert.equal(app.element('#catalog-retry').hidden,false);
});

async function signInRememberedProfile(app) {
    const id = JSON.parse(app.storage.get('void.active') || 'null');
    if (!id || !app.database.profiles.has(id) || app.database.profiles.get(id).archived) return;
    await app.run(`selectProfile(${JSON.stringify(id)}); $('#entry-pin').value = '4567'; confirmProfileTransition()`);
    await settle();
}

test('remembered profiles stay locked and wrong PINs cannot open or edit them', async () => {
    const app = setup(async () => response([]), new Map([['void.active',JSON.stringify('joen')]]));
    await settle();
    assert.equal(app.run('activeProfile'),null);
    await app.run("selectProfile('joen'); $('#entry-pin').value = '9999'; confirmProfileTransition()");
    assert.equal(app.run('activeProfile'),null);
    assert.match(app.element('#profile-transition-error').textContent,/Incorrect PIN/);

});

test('reset PIN login requires changing PIN before entering the profile', async () => {
    const app = setup(async () => response([]));
    await settle();
    app.database.mustChangePin = true;
    await app.run("selectProfile('joen'); $('#entry-pin').value = '4567'; confirmProfileTransition()");
    assert.equal(app.run('activeProfile'),null);
    assert.equal(app.element('#pin-settings').open,true);
    app.element('#current-pin').value = '123';
    app.element('#changed-pin').value = '5678';
    app.element('#changed-pin-confirm').value = '5678';
    await app.element('#change-pin-form').listeners.submit({preventDefault(){}});
    assert.equal(app.run('activeProfile.id'),'joen');
    assert.equal(app.element('#pin-settings').open,false);
});

test('profile dropdown opens settings and only the active profile can be edited', async () => {
    const app = setup(async () => response([]),new Map([['void.active',JSON.stringify('joen')]]));
    await settle(); await signInRememberedProfile(app);
    app.element('#profile-menu').hidden = true;
    app.element('#switch-profile').listeners.click();
    assert.equal(app.element('#profile-menu').hidden,false);
    app.element('#profile-settings').listeners.click();
    assert.equal(app.element('#profile-menu').hidden,true);
    assert.equal(app.element('#user-settings').open,true);
    app.element('#user-edit-profile').listeners.click();
    assert.equal(app.run('editingProfileId'),'joen');
    assert.equal(app.element('#profile-editor').open,true);
    app.run("resetProfileForm(); editProfile(profiles.find(profile => profile.id === 'guest'))");
    assert.equal(app.run('editingProfileId'),null);
});

test('admin navigation collapses the mobile menu and resets content scrolling', async () => {
    const app = setup(async () => response([]));
    await settle();
    app.element('#admin-menu-toggle').listeners.click();
    assert.equal(app.run('adminMenuOpen'),true);
    app.element('.admin-main').scrollTop = 240;
    app.element('#admin-nav-settings').listeners.click();
    assert.equal(app.run('adminMenuOpen'),false);
    assert.equal(app.element('#admin-settings-panel').hidden,false);
    assert.equal(app.element('#admin-accounts').hidden,true);
    assert.equal(app.element('.admin-main').scrollTop,0);
    app.element('#admin-menu-toggle').listeners.click();
    app.run('showAdminLogin()');
    assert.equal(app.run('adminMenuOpen'),false);
    assert.equal(app.element('#admin-menu-toggle').hidden,true);
    assert.equal(app.element('#admin-workspace').hidden,true);
});

test('authenticated profiles open before a slow watchlist finishes and saves wait for synchronization', async () => {
    const app = setup(async () => response([title('movie:42','Already saved')]));
    await settle();
    app.run("let finishWatchlist; readWatchlist = id => new Promise(resolve => { finishWatchlist = () => { savedLists[id] = ['movie:42']; resolve(); }; })");
    await app.run("selectProfile('joen'); $('#entry-pin').value = '4567'; confirmProfileTransition()");
    assert.equal(app.run('activeProfile.id'),'joen');
    assert.equal(app.element('#profiles').open,false);
    assert.equal(app.run("watchlistLoads.has('joen')"),true);
    const saving = app.run("toggleSave('movie:42')");
    assert.equal(app.run('pendingSaves.size'),0);
    app.run('finishWatchlist()');
    await saving;
    assert.equal(app.run("saved().includes('movie:42')"),false);
});

test('repeat searches reuse complete results while media filters and pages stay separate', async () => {
    const calls = [];
    const app = setup(async url => { calls.push(url); return response([title('movie:42','A result')]); });
    await settle();
    await app.run("query = 'Space'; loadCatalog()");
    const firstCount = calls.length;
    await app.run('loadCatalog()');
    assert.equal(calls.length,firstCount);
    assert.match(app.element('#catalog').innerHTML,/A result/);
    await app.run("page = 'Movies'; loadCatalog()");
    assert.equal(calls.length,firstCount + 1);
    await app.run('loadCatalog(true)');
    assert.equal(calls.length,firstCount + 2);
    app.run('searchCache.forEach(entry => entry.expires = 0)');
    await app.run('loadCatalog()');
    assert.equal(calls.length,firstCount + 3);
});

test('partial search results are retried rather than cached as complete', async () => {
    let searchCalls = 0;
    const app = setup(async url => {
        if (url.includes('q=Space')) {
            searchCalls++;
            return {ok:true,json:async () => ({source:'tmdb',results:[],page:1,has_more:false,unavailable:['tv']})};
        }
        return response([]);
    });
    await settle();
    await app.run("query = 'Space'; loadCatalog()");
    await app.run('loadCatalog()');
    assert.equal(searchCalls,2);
    assert.equal(app.element('#catalog-retry').hidden,false);
});

test('TMDB movies mount the player without a preparation request', async () => {
    const calls = [];
    const app = setup(async url => { calls.push(url); return response([title('movie:42','Play immediately')]); },new Map([['void.active',JSON.stringify('joen')]]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('movie:42')");
    assert.match(app.element('#player-frame').innerHTML,/embed\/movie\/42/);
    assert.equal(calls.some(url => url.startsWith('/playback/')),false);
});

test('watch party locks movie switching for invited guests while allowing the host admin to switch titles', async () => {
    let partyRoom = null;
    const app = setup(async (url, options = {}) => {
        if (url === '/party' && options.method === 'POST') {
            const body = JSON.parse(options.body);
            partyRoom = {
                code: 'ROOM123456',
                host_profile_id: 'joen',
                host_name: 'Joen',
                is_host: true,
                title_key: body.title_key,
                title: title(body.title_key, body.title),
                season: body.season,
                episode: body.episode,
                position: body.position,
                is_playing: body.is_playing,
                members: [{id:'joen',name:'Joen'},{id:'guest',name:'Guest'}],
            };
            return {ok:true, json:async () => ({party: partyRoom})};
        }
        if (url === '/party/ROOM123456') {
            if (options.method === 'PUT') {
                const body = JSON.parse(options.body);
                partyRoom = {...partyRoom, title_key: body.title_key, title: title(body.title_key, body.title), position: body.position};
            }
            if (options.method === 'DELETE') {
                return {ok:true, json:async () => ({left:true})};
            }
            return {ok:true, json:async () => ({party: partyRoom})};
        }
        return response([title('movie:42','Host Movie'), title('movie:99','Other Movie')]);
    }, new Map([['void.active',JSON.stringify('joen')]]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('movie:42')");
    await app.run('startWatchParty()');
    assert.equal(app.element('#party-bar').hidden, false);
    assert.equal(app.element('#party-role-badge').textContent, 'ADMIN · HOST');
    assert.equal(app.element('#party-end-label').textContent, 'End party');

    // Host switches movie -> allowed and updates party room
    await app.run("openPlayer('movie:99')");
    assert.equal(partyRoom.title_key, 'movie:99');

    // Now simulate Guest joining via invite link after logging into existing profile
    partyRoom = {...partyRoom, is_host: false, position: 75};
    await app.run("activeParty = null; pendingPartyCode = 'ROOM123456'; enterPendingWatchParty()");
    assert.equal(app.element('#party-role-badge').textContent, 'GUEST · LOCKED');
    assert.equal(app.element('#party-end-label').textContent, 'Leave party');
    assert.match(app.element('#player-frame').innerHTML, /embed\/movie\/99.*t=75/);

    // Guest tries to switch to movie:42 -> blocked!
    await app.run("openPlayer('movie:42')");
    assert.match(app.element('#toast').textContent, /Only the watch party admin can change the movie/);
    assert.match(app.element('#player-frame').innerHTML, /embed\/movie\/99/);
});

test('an invited guest follows the host without prompting or changing solo progress', async () => {
    const saved = {'joen:movie:42':{position:310,duration:600}};
    const storage = new Map([['void.active',JSON.stringify('joen')], ['void.playback.v1',JSON.stringify(saved)]]);
    let party = {code:'ROOM123456', host_name:'Host', is_host:false, title_key:'movie:42',
        title:title('movie:42','Party Movie'), position:0, is_playing:false};
    const app = setup(async url => url === '/party/ROOM123456'
        ? {ok:true, json:async () => ({party})}
        : response([party.title]), storage);
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('movie:42')");
    assert.match(app.element('#player-frame').innerHTML, /t=310/);

    await app.run("joinWatchParty('ROOM123456')");
    const partyFrame = app.element('#player-frame').innerHTML;
    assert.match(partyFrame, /continueprompt=false/);
    assert.match(partyFrame, /[&;]t=0(?:[&\"])/);
    assert.doesNotMatch(partyFrame, /t=310/);

    party = {...party, position:12};
    await app.run('pollWatchParty(true)');
    assert.equal(app.element('#player-frame').innerHTML, partyFrame, 'manual sync must preserve the embed while it is buffering its first frame');

    const commands = [];
    const iframe = app.element('#cinesrc-player');
    iframe.contentWindow.postMessage = (message, origin) => commands.push([message.command, Array.from(message.args), origin]);
    const sendEvent = (type, position = 0) => app.run(`handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:${type}',currentTime:${position},duration:600}})`);
    sendEvent('loadedmetadata');
    commands.length = 0;
    party = {...party, position:75, is_playing:true};
    await app.run('pollWatchParty()');
    assert.deepEqual(commands, [['seek',[75],'https://cinesrc.st'], ['play',[],'https://cinesrc.st']]);
    sendEvent('play', 75);

    commands.length = 0;
    party = {...party, position:80, is_playing:false};
    await app.run('pollWatchParty()');
    assert.deepEqual(commands, [['pause',[],'https://cinesrc.st'], ['seek',[80],'https://cinesrc.st']]);
    assert.equal(app.element('#player-frame').innerHTML, partyFrame);
    sendEvent('pause', 80);
    await app.run('leaveWatchParty()');
    assert.equal(app.element('#player').open, false);
    assert.deepEqual(JSON.parse(storage.get('void.playback.v1')), saved);
});

test('a signed-in viewer can see a new profile invitation and join it from the catalog', async () => {
    const movie = title('movie:42','Party Movie');
    const party = {code:'ROOM123456', host_name:'Joen', title_key:movie.id, title:movie, position:42, is_playing:false};
    const respond = data => ({ok:true, json:async () => data});
    let recipient = null;
    const host = setup(async (url, options) => {
        if (url === '/party') return respond({party:{...party,is_host:true}});
        if (url === '/party/ROOM123456/invitations') {
            assert.equal(options.headers['X-Viewer-Token'], 'viewer-joen');
            recipient = JSON.parse(options.body).profile_id;
            return respond({invited:true});
        }
        return response([movie]);
    }, new Map([['void.active',JSON.stringify('joen')]]));
    const guest = setup(async (url, options) => {
        if (url === '/party-invitations') {
            assert.equal(options.headers['X-Viewer-Token'], 'viewer-guest');
            return respond({invitations:recipient === 'guest'
                ? [{code:party.code, title:movie.title, host_name:party.host_name}] : []});
        }
        if (url === '/party/ROOM123456') return respond({party:{...party,is_host:false}});
        return response([movie]);
    }, new Map([['void.active',JSON.stringify('guest')]]));
    await settle();
    await signInRememberedProfile(host);
    await signInRememberedProfile(guest);
    assert.equal(guest.element('#party-invitations').hidden, true);

    await host.run("openPlayer('movie:42'); startWatchParty()");
    host.element('#party-invite').listeners.click();
    assert.match(host.element('#party-invite-profile').innerHTML, /value="guest"/);
    assert.doesNotMatch(host.element('#party-invite-profile').innerHTML, /value="joen"/);
    host.element('#party-invite-profile').value = 'guest';
    await host.element('#party-invite-form').listeners.submit({preventDefault() {}});
    assert.equal(host.element('#party-invite-status').textContent, 'Invitation sent.');

    const poll = [...guest.timers.values()].find(timer => timer.delay === 15000);
    await poll.callback();
    assert.equal(guest.element('#party-notifications').hidden, false);
    assert.equal(guest.element('#party-invitation-count').textContent, '1');
    assert.equal(guest.element('#party-invitations').hidden, true);
    guest.element('#profile-menu').hidden = true;
    const bell = guest.element('#party-notification-toggle');
    bell.listeners.pointerenter({pointerType:'mouse'});
    assert.equal(guest.element('#party-invitations').hidden, false);
    guest.element('#party-notifications').listeners.pointerleave({pointerType:'mouse'});
    assert.equal(guest.element('#party-invitations').hidden, true);
    bell.listeners.click();
    assert.equal(guest.element('#party-invitations').hidden, false);
    assert.match(guest.element('#party-invitations-list').innerHTML, /Party Movie.*Invited by Joen/);
    await guest.element('#party-invitations-list').listeners.click({target:{closest:() => ({dataset:{partyJoin:party.code}})}});
    assert.match(guest.element('#player-frame').innerHTML, /continueprompt=false.*t=42/);
    assert.equal(guest.element('#party-invitations').hidden, true);
    assert.equal(guest.element('#party-invitation-count').hidden, true);
});

test('ended parties disappear from the open invitation bell and its badge', async () => {
    let invitations = [
        {code:'ROOM123456', title:'First Movie', host_name:'Joen'},
        {code:'ROOM654321', title:'Second Movie', host_name:'Alex'},
    ];
    const guest = setup(async url => url === '/party-invitations'
        ? {ok:true, json:async () => ({invitations})}
        : response([]), new Map([['void.active',JSON.stringify('guest')]]));
    await settle();
    await signInRememberedProfile(guest);
    assert.equal(guest.element('#party-invitation-count').textContent, '2');

    invitations = invitations.slice(1);
    guest.element('#party-notification-toggle').listeners.click();
    await settle();
    assert.equal(guest.element('#party-invitation-count').textContent, '1');
    assert.doesNotMatch(guest.element('#party-invitations-list').innerHTML, /First Movie/);
    assert.match(guest.element('#party-invitations-list').innerHTML, /Second Movie/);

    invitations = [];
    const poll = [...guest.timers.values()].find(timer => timer.delay === 5000);
    await poll.callback();
    assert.equal(guest.element('#party-invitations').hidden, false);
    assert.equal(guest.element('#party-invitations-list').innerHTML, '');
    assert.equal(guest.element('#party-invitations-empty').hidden, false);
    assert.equal(guest.element('#party-invitation-count').hidden, true);
});

test('the host keeps party controls until the server confirms the room ended', async () => {
    const movie = title('movie:42','Party Movie');
    let ended = false;
    const app = setup(async (url, options) => {
        if (url === '/party') return {ok:true, json:async () => ({party:{code:'ROOM123456', is_host:true}})};
        if (url === '/party/ROOM123456' && options.method === 'DELETE') {
            return {ok:true, json:async () => ended ? {ended:true} : {left:true}};
        }
        return response([movie]);
    }, new Map([['void.active',JSON.stringify('joen')]]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('movie:42'); startWatchParty()");
    await app.run('leaveWatchParty()');
    assert.equal(app.element('#party-bar').hidden, false);
    assert.match(app.element('#toast').textContent, /room is still open/);

    ended = true;
    await app.run('leaveWatchParty()');
    assert.equal(app.element('#party-bar').hidden, true);
    assert.equal(app.element('#party-start').hidden, false);
});

test('watch party drawer renders live participants and supports quick-invite chips', async () => {
    const movie = title('movie:42','Dune: Part Two');
    const invited = [];
    const party = {
        code:'ROOM999888', host_profile_id:'joen', host_name:'Joen', is_host:true,
        title_key:movie.id, title:movie, position:15, is_playing:true,
        members:[{id:'joen', name:'Joen', avatar:'violet'}, {id:'guest', name:'Guest', avatar:'moon'}],
    };
    const app = setup(async (url, options) => {
        if (url === '/party') return {ok:true, json:async () => ({party})};
        if (url === '/party/ROOM999888/invitations') {
            invited.push(JSON.parse(options.body).profile_id);
            return {ok:true, json:async () => ({invited:true})};
        }
        return response([movie]);
    }, new Map([['void.active',JSON.stringify('joen')]]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('movie:42'); startWatchParty()");
    assert.equal(app.element('#party-drawer').hidden, false);
    assert.equal(app.element('#party-drawer-count').textContent, '2');
    assert.match(app.element('#party-roster').innerHTML, /Joen \(You\).*Host · Controlling playback/);
    assert.match(app.element('#party-roster').innerHTML, /Guest.*Synced · Following host/);
    await app.run("quickInviteProfile('guest')");
    assert.deepEqual(invited, ['guest']);
});

test('viewers can join a watch party by room code or full invite URL from the invitation panel', async () => {
    const movie = title('movie:42','Severance');
    const party = {code:'ROOM123456', host_profile_id:'joen', host_name:'Joen', is_host:false, title_key:movie.id, title:movie, position:30, is_playing:false};
    const app = setup(async url => {
        if (url === '/party-invitations') return {ok:true, json:async () => ({invitations:[{code:'ROOM123456', title:'Severance', host_name:'Joen'}]})};
        if (url === '/party/ROOM123456') return {ok:true, json:async () => ({party})};
        return response([movie]);
    }, new Map([['void.active',JSON.stringify('guest')]]));
    await settle();
    await signInRememberedProfile(app);
    assert.equal(app.element('#live-parties-strip').hidden, false);
    assert.match(app.element('#live-parties-cards').innerHTML, /Severance.*Hosted by Joen/);
    app.element('#party-code-input').value = 'https://the-void.local/?party=ROOM123456';
    await app.element('#party-code-form').listeners.submit({preventDefault() {}});
    assert.match(app.element('#player-frame').innerHTML, /embed\/movie\/42.*t=30/);
    assert.equal(app.element('#party-code-input').value, '');
});

test('clicking a direct Watch Party CTA opens the player and starts a watch party room immediately', async () => {
    const movie = title('movie:42','Dune: Part Two');
    const party = {code:'DIRECT1234', host_profile_id:'joen', host_name:'Joen', is_host:true, title_key:movie.id, title:movie, position:0, is_playing:false, members:[{id:'joen',name:'Joen'}]};
    const app = setup(async (url, options) => {
        if (url === '/party' && options.method === 'POST') return {ok:true, json:async () => ({party})};
        return response([movie]);
    }, new Map([['void.active',JSON.stringify('joen')]]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openAndStartWatchParty('movie:42')");
    assert.equal(app.element('#player').open, true);
    assert.equal(app.element('#party-bar').hidden, false);
    assert.equal(app.element('#party-room-code').textContent, '#DIRECT1234');
    assert.equal(app.element('#party-drawer').hidden, false);
});

test('season dropdown includes episode counts and only loads a changed season', async () => {
    let seasonCalls = 0;
    const app = seriesPlayer(async url => {
        seasonCalls++;
        const s = url.endsWith('/2') ? 2 : 1;
        return seasonResponse(s, [{number:1, name:`S${s} Pilot`, air_date:'2026-01-01', released:true}]);
    });
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    assert.equal(seasonCalls, 1);
    const dropdown = app.element('#player-season');
    assert.match(dropdown.innerHTML, /<option value="1">Season 1 \(3\)<\/option>/);
    assert.match(dropdown.innerHTML, /<option value="2">Season 2 \(2\)<\/option>/);
    assert.equal(dropdown.value,'1');

    dropdown.listeners.change();
    await settle();
    assert.equal(seasonCalls, 1);

    dropdown.value = '2';
    dropdown.listeners.change();
    await settle();
    assert.equal(seasonCalls, 2);
    assert.match(app.element('#episode-tiles').innerHTML, /S2 Pilot/);
});

test('TV on-screen profile PIN keypad hides during sign-out confirmation and supports clear/backspace', async () => {
    const app = setup(async () => response([]));
    await settle();
    app.run("selectProfile('joen')");
    assert.equal(app.element('#entry-pin-keypad').hidden, false);
    app.element('#entry-pin').value = '45678';
    app.element('#entry-pin-backspace').listeners.click();
    assert.equal(app.element('#entry-pin').value, '4567');
    await app.run('confirmProfileTransition()');
    assert.equal(app.run('activeProfile.id'), 'joen');

    app.element('#profile-signout').listeners.click();
    assert.equal(app.element('#entry-pin-keypad').hidden, true);
    app.element('#cancel-profile-transition').listeners.click();

    app.run("selectProfile('guest')");
    assert.equal(app.element('#entry-pin-keypad').hidden, false);
    app.element('#entry-pin').value = '99';
    app.element('#entry-pin-clear').listeners.click();
    assert.equal(app.element('#entry-pin').value, '');
});
