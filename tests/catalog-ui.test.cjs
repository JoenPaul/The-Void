const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const source = readFileSync('public/js/cinema.js', 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));
const response = results => ({ ok: true, json: async () => ({source: 'tmdb', results, page: 1, has_more: true}) });
const title = (id, name) => ({id, title: name, type: 'Movies', year: '2024', genre: 'Drama', genres: ['Drama'], rating: '8', image: null, description: 'A story.'});

function setup(fetch, storage = new Map(), database = {profiles:new Map([['joen',{id:'joen',name:'Joen'}],['guest',{id:'guest',name:'Guest'}]]), lists:new Map(), failWrites:false}, withReleases = false, genreFilters = [], pageButtons = []) {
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
        document: {querySelector: element, querySelectorAll: selector => selector === '[data-genre]' ? genreFilters : selector === '[data-page]' ? pageButtons : [],addEventListener() {}},
        localStorage: {
            get length() { return storage.size; },
            key: index => [...storage.keys()][index] ?? null,
            getItem: key => storage.get(key) ?? null,
            setItem: (key, value) => storage.set(key, value),
            removeItem: key => storage.delete(key),
        },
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
    assert.match(markup, /<\/button><button type="button" class="poster-save/);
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

test('movie player uses BingeAPI primary without iframe sandbox and resumes only trusted progress for the selected profile', async () => {
    const storage = new Map([['void.active', JSON.stringify('joen')]]);
    const app = setup(async url => url.startsWith('/playback/') ? {ok:true,json:async () => ({type:'movie',id:'42',seasons:[]})} : response([title('movie:42','Watch this')]), storage);
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('movie:42')");
    const html = app.element('#player-frame').innerHTML;
    assert.match(html, /https:\/\/bingeapi\.st\/embed\/movie\/42/);
    assert.match(html, /autonext=0/);
    assert.match(html, /next=0/);
    assert.match(html, /episodes=0/);
    assert.match(html, /resume=0/);
    assert.match(html, /autoplay=1/);
    assert.equal(app.element('#playback-provider').textContent,'Using primary stream player. Backup available.');
    assert.equal(app.element('#switch-anime-player').hidden,false);
    assert.equal(app.element('#switch-anime-player').textContent,'Having trouble? Switch to backup player');
    assert.doesNotMatch(html, /\bsandbox=/);
    assert.doesNotMatch(html, /allow-popups|test-csrf|joen/);
    app.run("handlePlayerMessage({origin:'https://evil.example',source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'duration',info:600}})");
    app.run("handlePlayerMessage({origin:'https://evil.example',source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'time',info:120}})");
    assert.equal(storage.has('void.playback.v1'),false);
    app.run("handlePlayerMessage({origin:'https://bingeapi.st',source:{},data:{source:'bingeapi_player',event:'duration',info:600}})");
    app.run("handlePlayerMessage({origin:'https://bingeapi.st',source:{},data:{source:'bingeapi_player',event:'time',info:120}})");
    assert.equal(storage.has('void.playback.v1'),false);
    app.run("handlePlayerMessage({origin:'https://cinesrc.st',source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:timeupdate',currentTime:120,duration:600}})");
    assert.equal(storage.has('void.playback.v1'),false);
    app.run("handlePlayerMessage({origin:'https://bingeapi.st',source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'duration',info:600}})");
    app.run("handlePlayerMessage({origin:'https://bingeapi.st',source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'time',info:120}})");
    app.run('closePlayer()');
    await app.run("openPlayer('movie:42')");
    assert.match(app.element('#player-frame').innerHTML, /autoplay=0/);
    assert.equal(app.run('sourceSession.pendingSeek'),120);
    const commands = [];
    app.element('#cinesrc-player').contentWindow.postMessage = (message, origin) => commands.push([message.source, message.command, message.value, origin]);
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'duration',info:600}})");
    assert.deepEqual(commands, [['bingeapi_player_command','seek',120,'https://bingeapi.st']]);
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'time',info:0.2}})");
    assert.equal(app.run('latestPlaybackTime.position'),120);
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'seek',info:120}})");
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'play',info:null}})");
    app.run("closePlayer(); activeProfile = profiles.find(profile => profile.id === 'guest')");
    await app.run("openPlayer('movie:42')");
    assert.equal(app.run('sourceSession.pendingSeek'),null);
    assert.match(app.element('#player-frame').innerHTML, /autoplay=1/);
});

async function sourcePlayer(storage = new Map([['void.active', JSON.stringify('joen')]])) {
    const app = setup(async () => response([title('movie:42','Watch this')]), storage);
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('movie:42')");
    app.run('let clock = Date.now(); Date.now = () => clock');
    app.send = (type, fields = {}, seconds = 0) => {
        const events = [];
        if (type === 'loadedmetadata') {
            events.push({source:'bingeapi_player', event:'duration', info:fields.duration ?? 600});
        } else if (type === 'timeupdate') {
            if (!app.run('sourceSession.duration')) events.push({source:'bingeapi_player', event:'duration', info:fields.duration ?? 600});
            events.push({source:'bingeapi_player', event:'time', info:fields.currentTime ?? 0});
        } else if (type === 'seeked') {
            if (!app.run('sourceSession.duration')) events.push({source:'bingeapi_player', event:'duration', info:fields.duration ?? 600});
            events.push({source:'bingeapi_player', event:'seek', info:fields.currentTime ?? 0});
        } else if (type === 'sourceused') {
            events.push({source:'bingeapi_player', event:'serverchange', info:fields.sourceId || 'Sirius'});
        } else if (type === 'play' || type === 'pause' || type === 'ended') {
            if (fields.duration || !app.run('sourceSession.duration')) events.push({source:'bingeapi_player', event:'duration', info:fields.duration ?? 600});
            if (Number.isFinite(fields.currentTime)) events.push({source:'bingeapi_player', event:'time', info:fields.currentTime});
            events.push({source:'bingeapi_player', event:type, info:null});
        } else if (type === 'error') {
            events.push({source:'bingeapi_player', event:'error', info:'Source failed'});
        }
        app.run(`clock += ${seconds * 1000}`);
        for (const payload of events) {
            app.run(`handlePlayerMessage({origin:playerOrigin, source:$('#cinesrc-player').contentWindow, data:${JSON.stringify(payload)}})`);
        }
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
    await app.run('mountPlayer({position:190,duration:4940}, {resume:true})');
    assert.equal(app.run('lookups'),0);
    assert.match(app.element('#player-frame').innerHTML,/aniembed\.se\/e\/101166\/1\?.*t=190/);
});

test('DanMachi falls back after five seconds and retries AniEmbed on the next mount after ten minutes', async () => {
    const app = await animeMoviePlayer();
    const frame = app.element('#player-frame');
    assert.equal(app.element('#playback-provider').textContent,'Using primary stream player. Backup available.');
    assert.match(frame.innerHTML,/https:\/\/aniembed\.se\/e\/101166\/1\?/);
    const timer = app.timers.get(app.run('sourceSession.animeTimeout'));
    assert.equal(timer.delay,5000);
    assert.match(frame.innerHTML,/lang=sub.*hasNext=0.*hasPrev=0/);
    app.run('let now = Date.now(); Date.now = () => now');
    timer.callback();
    assert.equal(app.element('#playback-provider').textContent,'Using backup stream player.');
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
});

test('switching anime providers preserves the last reported position and ignores unrelated episodes', async () => {
    const app = await animeMoviePlayer();
    const button = app.element('#switch-anime-player');
    const frame = app.element('#player-frame');
    assert.equal(button.textContent,'Having trouble? Switch to backup player');
    app.sendAnime('play',{currentTime:120,duration:4940});
    button.listeners.click();
    assert.match(frame.innerHTML,/anisrc\.ru.*startAt=120/);
    assert.equal(button.textContent,'Switch to primary player');
    const report = episode => app.run(`handlePlayerMessage({origin:animeBackupOrigin,source:$('#cinesrc-player').contentWindow,
        data:{type:'PLAYER_EVENT',data:{player_info:{anilist:'101166',episode:${episode}},player_status:'playing',player_duration:4940,player_progress:25}}})`);
    report(2);
    assert.equal(app.run('latestPlaybackTime.position'),120);
    report(1);
    assert.equal(app.run('latestPlaybackTime.position'),1235);
    button.listeners.click();
    assert.match(frame.innerHTML,/aniembed\.se.*autoplay=1.*t=1235/);
});

test('closing the anime player cancels fallback without starting a cooldown', async () => {
    const app = await animeMoviePlayer();
    const timer = app.timers.get(app.run('sourceSession.animeTimeout'));
    app.run('closePlayer()');
    timer.callback();
    assert.equal(app.element('#player-frame').innerHTML,'');
    assert.equal(app.run('preferredAnimeOrigin()'), 'https://aniembed.se');
});

test('anime series keep a slow or recovering player mounted until the viewer switches', async () => {
    const app = seriesPlayer(async () => seasonResponse(1,[{number:1},{number:2}]));
    await settle();
    await signInRememberedProfile(app);
    app.run(`titleIndex.get('tv:42').genres = ['Anime'];
        const originalFetch = fetch;
        let mappings = 0, mounts = 0;
        const originalInsert = insertPlayer;
        insertPlayer = url => { mounts++; originalInsert(url); };
        fetch = (url,options) => {
            if (!url.startsWith('/playback/anime/')) return originalFetch(url,options);
            mappings++;
            return Promise.resolve({ok:true,json:async () => ({id:21676,episode:mappings})});
        }`);
    await app.run("openPlayer('tv:42')");
    await settle();
    const timer = app.timers.get(app.run('sourceSession.animeTimeout'));
    timer?.callback();
    assert.equal(app.run('mounts'),1);
    const send = (name,currentTime) => app.run(`handlePlayerMessage({origin:animeOrigin,source:$('#cinesrc-player').contentWindow,
        data:{source:'aniembed',version:1,type:'event',name:'${name}',data:{currentTime:${currentTime},duration:1400}}})`);
    send('play',0);
    send('progress',85);
    send('error',0);
    send('error',0);
    send('ended',1400);
    await settle();
    assert.equal(app.run('mounts'),1);
    assert.equal(app.run('mappings'),1);
    assert.equal(app.run('latestPlaybackTime.position'),85);
    app.element('#switch-anime-player').listeners.click();
    assert.match(app.element('#player-frame').innerHTML,/anisrc\.ru.*startAt=85/);
    assert.equal(app.run('mounts'),2);
    assert.equal(app.run('mappings'),1);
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

test('old server scores are removed across profiles without altering progress or history', async () => {
    const storage = new Map([
        ['void.active',JSON.stringify('joen')],
        ['void.sources.v1:joen',JSON.stringify([{id:'mist',score:1,updatedAt:Date.now()}])],
        ['void.sourceTitles.v1:guest','[]'],
        ['void.sources.v1:guest','invalid'],
        ['void.history.v1:joen','keep'],
        ['void.playback.v1',JSON.stringify({'joen:movie:42':{position:120,duration:600}})],
    ]);
    const fresh = new Map([...storage].filter(([key]) => !key.startsWith('void.source')));
    const app = await sourcePlayer(storage);
    const other = await sourcePlayer(fresh);
    assert.deepEqual(storage,fresh);
    assert.equal(storage.get('void.history.v1:joen'),'keep');
    const frame = app.element('#player-frame');
    assert.equal(frame.innerHTML,other.element('#player-frame').innerHTML);
    assert.equal(app.run('sourceSession.pendingSeek'),120);
    assert.doesNotMatch(frame.innerHTML,/lastserver|prioritize/);
});

test('slow native selection and manual server changes never remount or poll BingeAPI', async () => {
    const app = await sourcePlayer();
    const session = app.run('sourceSession');
    const before = [...app.timers.keys()];
    const commands = [];
    app.element('#cinesrc-player').contentWindow.postMessage = data => commands.push(data);
    app.send('sourceused',{sourceId:'Sirius'},46);
    app.send('play');
    app.send('timeupdate',{currentTime:10},15);
    app.send('sourceused',{sourceId:'Vega'},20);
    app.send('timeupdate',{currentTime:30},20);
    assert.equal(app.run('sourceSession'),session);
    assert.deepEqual([...app.timers.keys()],before);
    assert.deepEqual(commands,[]);
    assert.equal(app.storage.has('void.sources.v1:joen'),false);
});

test('BingeAPI autoplay without a play event needs advancing time and respects later pauses', async () => {
    const app = await sourcePlayer();
    app.send('loadedmetadata',{currentTime:0});
    app.send('timeupdate',{currentTime:1});
    app.send('timeupdate',{currentTime:1});
    assert.equal(app.run('playbackStarted'),false);
    app.send('timeupdate',{currentTime:6});
    assert.equal(app.run('playbackPlaying'),true);
    assert.match(app.element('#player-status').textContent,/Now playing/);
    app.send('pause',{currentTime:6});
    app.send('timeupdate',{currentTime:7});
    await settle();
    assert.equal(app.run('playbackPlaying'),false);
    assert.equal(app.database.history.get('joen').size,1);
});

test('a playback error leaves the primary player mounted until manual retry or backup switch at the last position', async () => {
    const app = await sourcePlayer();
    const session = app.run('sourceSession');
    app.send('play');
    app.send('timeupdate',{currentTime:82});
    app.send('error');
    assert.equal(app.run('sourceSession'),session);
    assert.equal(app.run('playbackPlaying'),false);
    assert.equal(app.element('#retry-player').hidden,false);
    assert.equal(app.element('#recovery-switch-player').hidden,false);
    assert.equal(app.element('#recovery-switch-player').textContent,'Switch to backup player');
    app.element('#retry-player').listeners.click();
    assert.notEqual(app.run('sourceSession'),session);
    assert.match(app.element('#player-frame').innerHTML,/https:\/\/bingeapi\.st\/embed\/movie\/42.*autoplay=1/);
    assert.equal(app.run('sourceSession.pendingSeek'),82);
    assert.equal(app.element('#retry-player').hidden,true);
    app.send('error');
    app.element('#recovery-switch-player').listeners.click();
    assert.match(app.element('#player-frame').innerHTML,/https:\/\/cinesrc\.st\/embed\/movie\/42.*autoplay=true.*t=82/);
    assert.equal(app.element('#playback-provider').textContent,'Using backup stream player.');
    assert.equal(app.element('#switch-anime-player').textContent,'Switch to primary player');
});

test('a failed host stream pauses the party once and native recovery clears retry without reloading', async () => {
    const app = await sourcePlayer();
    app.run("activeParty = {is_host:true}; const states = []; pushPartyState = () => states.push(partyStatePayload())");
    const session = app.run('sourceSession');
    app.send('play',{currentTime:42});
    const beforeError = app.run('states.length');
    app.send('error');
    app.send('error');
    assert.equal(app.run('states.length'),beforeError + 1);
    assert.equal(app.run('states.at(-1).is_playing'),false);
    assert.equal(app.run('states.at(-1).position'),42);
    app.send('play',{currentTime:42});
    assert.equal(app.run('states.at(-1).is_playing'),true);
    assert.equal(app.element('#retry-player').hidden,true);
    assert.equal(app.run('sourceSession'),session);
});

test('mobile resume keeps both choices outside the embed and preserves the decision on retry', async () => {
    const app = await sourcePlayer();
    app.motion.matches = true;
    const frame = app.element('#player-frame');
    app.run('mountPlayer({position:322,duration:2760})');
    assert.equal(app.element('#resume-label').textContent,'Resume from 5:22?');
    assert.equal(app.element('#resume-choice').hidden,false);
    assert.equal(frame.innerHTML,'');
    app.element('#resume-continue').listeners.click();
    assert.equal(app.element('#resume-choice').hidden,true);
    assert.match(frame.innerHTML,/https:\/\/bingeapi\.st\/embed\/movie\/42.*autoplay=1.*resume=0/);
    assert.equal(app.run('sourceSession.pendingSeek'),322);
    app.send('error');
    app.element('#retry-player').listeners.click();
    assert.match(frame.innerHTML,/https:\/\/bingeapi\.st\/embed\/movie\/42.*autoplay=1.*resume=0/);
    assert.equal(app.run('sourceSession.pendingSeek'),322);
    app.run('mountPlayer({position:3723,duration:7200})');
    assert.equal(app.element('#resume-label').textContent,'Resume from 1:02:03?');
    app.element('#resume-restart').listeners.click();
    assert.match(frame.innerHTML,/https:\/\/bingeapi\.st\/embed\/movie\/42.*autoplay=1.*resume=0/);
    assert.equal(app.run('sourceSession.pendingSeek'),null);
    assert.equal(app.run('latestPlaybackTime'),null);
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
    const timer = [...app.timers.values()].find(timer => timer.delay === 8000);
    assert.ok(timer);
    assert.doesNotMatch(app.element('#release-track').innerHTML, /4K HDR|TRENDING|hero-spotlight/);
    timer.callback();
    assert.equal(app.element('#release-track').style.transform,'translateX(-100%)');
    app.element('.hero').listeners.mouseenter();
    assert.equal([...app.timers.values()].some(timer => timer.delay === 8000),false);
    app.element('.hero').listeners.mouseleave();
    app.element('#release-pause').listeners.click();
    assert.match(app.element('#release-pause').innerHTML,/M8 5v14l11-7/);
    assert.equal([...app.timers.values()].some(timer => timer.delay === 8000),false);
    app.element('#release-pause').listeners.click();
    app.element('#player').open = true;
    app.run('refreshReleaseRotation()');
    assert.equal([...app.timers.values()].some(timer => timer.delay === 8000),false);
    app.element('#player').open = false;
    app.motion.matches = true;
    app.run('refreshReleaseRotation()');
    assert.equal([...app.timers.values()].some(timer => timer.delay === 8000),false);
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
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'duration',info:600}})");
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'time',info:120}})");
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'pause',info:null}})");
    await settle();
    assert.equal(app.database.history.get('joen').size,0);
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'play',info:null}})");
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'pause',info:null}})");
    await settle();
    assert.equal(app.database.history.get('joen').size,1);
    assert.match(app.element('#recent-content').innerHTML,/Recently played/);
    assert.match(app.element('#recent-content').innerHTML,/8 min left · Resume/);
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
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'duration',info:600}})");
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'play',info:null}})");
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'time',info:120}})");
    app.run("activeProfile = profiles.find(profile => profile.id === 'guest'); handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'pause',info:null}})");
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
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'duration',info:600}})");
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'play',info:null}})");
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'time',info:120}})");
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'pause',info:null}})");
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
    assert.match(app.element('#catalog').innerHTML,/Search results/);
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
        const track = {dataset:{},scrollLeft:0,clientWidth:600,scrollWidth:1800,addEventListener(event, callback) {this.onScroll = callback;},scrollBy(options) {this.lastScroll = options;this.scrollLeft += options.left;}};
        const carousel = {querySelector(selector) {return selector === '.genre-posters' ? track : selector.includes('-1') ? previous : next;}};
        const previous = {dataset:{rowDirection:'-1'},disabled:false,closest(sel) {return sel === '[data-row-direction]' ? this : sel === '.genre-carousel' ? carousel : null;}};
        const next = {dataset:{rowDirection:'1'},disabled:false,closest(sel) {return sel === '[data-row-direction]' ? this : sel === '.genre-carousel' ? carousel : null;}};
        document.querySelector('#catalog').querySelectorAll = selector => selector === '.genre-carousel' ? [carousel] : [];
        initializeRowArrows();
    `);
    assert.equal(app.run('previous.disabled'), true);
    assert.equal(app.run('next.disabled'), false);
    app.run("$('#catalog').listeners.click({target:next});track.onScroll();");
    assert.equal(app.run('track.lastScroll.left'), 600);
    assert.equal(app.run('track.lastScroll.behavior'), 'smooth');
    assert.equal(app.run('previous.disabled'), false);
    app.run("$('#catalog').listeners.click({target:next});track.onScroll();");
    assert.equal(app.run('next.disabled'), true);
    app.motion.matches = true;
    app.run("$('#catalog').listeners.click({target:previous});track.onScroll();");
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
    assert.equal((app.element('#catalog').innerHTML.match(/data-explore-genre=/g) || []).length,4);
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
    assert.equal(app.element('#profile-confirm-title').textContent,'Unlock Joen’s profile');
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
    app.run("titleIndex.set('movie:693134', {id:'movie:693134',title:'Dune: Part Two',year:'2024',type:'Movies',genre:'Sci-Fi',genres:['Sci-Fi'],rating:'8.5',image:null,description:'A story.'}); readWatchlist = async id => { savedLists[id] = ['movie:693134']; }");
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
    assert.equal((app.element('#catalog').innerHTML.match(/class="genre-section"/g) || []).length,3);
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

test('manual retries share intro metadata only for the current episode', async () => {
    let requests = 0, finish;
    const app = seriesPlayer(async () => seasonResponse(1,[{number:1},{number:2}]), async () => {
        requests++;
        return new Promise(resolve => { finish = resolve; });
    });
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    const retry = () => {
        app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'error',info:'failed'}})");
        app.element('#retry-player').listeners.click();
    };
    retry();
    assert.equal(requests,1);
    finish({ok:true,json:async () => ({status:'missing'})});
    await settle();
    assert.equal(app.run('sourceSession.intro.status'),'missing');
    retry();
    await settle();
    assert.equal(requests,1);
    assert.equal(app.run('sourceSession.intro.status'),'missing');
    app.run('playSelectedEpisode(2)');
    assert.equal(requests,2);
    assert.equal(app.run('sourceSession.intro'),undefined);
});

test('changing episodes leaves native server selection alone and ignores the old iframe', async () => {
    const app = seriesPlayer(async () => seasonResponse(1,[{number:1},{number:2}]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    app.run("const oldFrame = $('#cinesrc-player').contentWindow; playSelectedEpisode(2)");
    app.element('#cinesrc-player').contentWindow = {};
    const session = app.run('sourceSession');
    app.run("handlePlayerMessage({origin:playerOrigin,source:oldFrame,data:{source:'bingeapi_player',event:'error',info:'stale'}})");
    assert.equal(app.element('#retry-player').hidden,true);
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'serverchange',info:'Vega'}})");
    assert.equal(app.run('sourceSession'),session);
    const frame = app.element('#player-frame');
    assert.match(frame.innerHTML,/https:\/\/bingeapi\.st\/embed\/tv\/42\/1\/2/);
    assert.doesNotMatch(frame.innerHTML,/lastserver|prioritize/);
});

test('same-season navigation saves progress once and leaves unchanged episode tiles mounted', async () => {
    const app = seriesPlayer(async () => seasonResponse(1,[{number:1},{number:2}]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    const tiles = app.element('#episode-tiles');
    let markup = tiles.innerHTML, renders = 0;
    Object.defineProperty(tiles,'innerHTML',{get:() => markup,set:value => { markup = value; renders++; }});
    await app.run(`
        let saves = 0;
        const save = localStorage.setItem;
        localStorage.setItem = (key,value) => {
            if (key === 'void.playback.v1') saves++;
            save(key,value);
        };
        latestPlaybackTime = {position:42,duration:1200};
        navigatePlayerEpisode(1,2);
    `);
    app.run('renderEpisodeTiles()');
    assert.equal(app.run('saves'),1);
    assert.equal(app.run("playbackProgress()['joen:tv:42'].episode"),1);
    assert.equal(renders,1);
    assert.match(markup,/data-episode="2" aria-pressed="true".*E02/);
});

test('backup CineSrc series allow manual intro skipping and follow automatic episode changes without replacing the player', async () => {
    const app = seriesPlayer(async url => seasonResponse(Number(url.split('/').pop()),[{number:1},{number:2}]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    app.element('#switch-anime-player').listeners.click();
    const frame = app.element('#player-frame');
    assert.match(frame.innerHTML,/https:\/\/cinesrc\.st\/embed\/tv\/42/);
    assert.match(frame.innerHTML,/autonext=false/);
    assert.match(frame.innerHTML,/autoskip=false/);
    const send = data => app.run(`handlePlayerMessage({origin:playerBackupOrigin,source:$('#cinesrc-player').contentWindow,data:${JSON.stringify(data)}})`);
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
    assert.match(app.element('#episode-tiles').innerHTML,/data-episode="2" aria-pressed="true".*E02/);
    assert.equal(app.run('latestPlaybackTime'),null);
    send({type:'cinesrc:play'});
    send({type:'cinesrc:timeupdate',currentTime:20,duration:1200});
    assert.equal(progress().episode,2);
    send({type:'cinesrc:nextepisode',season:2,episode:1,internalNavigation:true});
    await settle();
    assert.equal(frame.innerHTML,'live iframe');
    assert.equal(app.element('#player-season').value,'2');
    assert.match(app.element('#episode-tiles').innerHTML,/data-episode="1" aria-pressed="true".*E01/);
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
    const send = position => app.run(`
        handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'duration',info:600}});
        handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'time',info:${position}}});
        handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'play',info:null}});
    `);
    const intro = app.element('#intro-controls');
    let seek;
    app.element('#cinesrc-player').contentWindow.postMessage = message => seek = message;
    send(280);
    assert.equal(intro.hidden,false);
    assert.equal(app.element('#skip-intro-label').textContent,'Skip intro · 05:24');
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
    assert.deepEqual([seek.source,seek.command,seek.value],['bingeapi_player_command','seek',324]);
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
    const send = (type,position) => {
        app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'duration',info:3262}})");
        if (type === 'timeupdate') {
            app.run(`handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'time',info:${position}}})`);
        } else if (type === 'seeked') {
            app.run(`handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'seek',info:${position}}})`);
        } else if (type === 'play') {
            app.run(`handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'time',info:${position}}})`);
            app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'play',info:null}})");
        } else if (type === 'ended') {
            app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'ended',info:null}})");
        }
    };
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
    assert.match(app.element('#player-frame').innerHTML,/autoplay=1/);
    send('play',3250);
    assert.equal(app.element('#up-next').hidden,false);
    app.element('#play-next').listeners.click();
    await settle();
    assert.match(app.element('#player-frame').innerHTML,/https:\/\/bingeapi\.st\/embed\/tv\/42\/2\/1.*autoplay=1/);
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
    app.element('#cinesrc-player').contentWindow.postMessage = (data, origin) => messages.push([data.command,data.value,origin]);
    const send = (type,position) => {
        app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'duration',info:1200}})");
        if (type === 'timeupdate') app.run(`handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'time',info:${position}}})`);
        else if (type === 'seeked') app.run(`handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'seek',info:${position}}})`);
        else if (type === 'play') {
            app.run(`handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'time',info:${position}}})`);
            app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'play',info:null}})");
        }
    };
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
    assert.deepEqual(messages,[['seek',105,'https://bingeapi.st']]);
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
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'duration',info:1200}})");
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'time',info:20}})");
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'play',info:null}})");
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
    const play = () => app.run(`
        handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'duration',info:1200}});
        handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'time',info:15}});
        handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'play',info:null}});
    `);
    play();
    assert.equal(app.element('#intro-controls').hidden,true);
    app.run('playSelectedEpisode(2)');
    play();
    finish({ok:true,json:async () => ({status:'missing'})});
    await settle();
    assert.equal(app.element('#intro-controls').hidden,true);
    app.run('playSelectedEpisode(3)');
    await settle();
    play();
    assert.equal(app.element('#intro-controls').hidden,true);
});

test('watch party guests stay on the host episode with independent auto-next disabled', async () => {
    const app = seriesPlayer(async () => seasonResponse(1,[{number:1},{number:2}]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    app.run("activeParty = {is_host:false,is_playing:false,season:1,episode:1,position:42,host_name:'Host',participants:[]}; mountPlayer(guestPartyProgress(activeParty))");
    assert.match(app.element('#player-frame').innerHTML,/https:\/\/bingeapi\.st\/embed\/tv\/42\/1\/1/);
    assert.match(app.element('#player-frame').innerHTML,/autoplay=0/);
    assert.match(app.element('#player-frame').innerHTML,/autonext=0/);
    assert.match(app.element('#player-frame').innerHTML,/next=0/);
    assert.match(app.element('#player-frame').innerHTML,/episodes=0/);
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'duration',info:1000}})");
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'play',info:null}})");
    assert.equal(app.element('#intro-controls').hidden,true);
    app.element('#switch-anime-player').listeners.click();
    assert.match(app.element('#player-frame').innerHTML,/https:\/\/cinesrc\.st\/embed\/tv\/42.*e=1.*t=42/);
    app.run("handlePlayerMessage({origin:playerBackupOrigin,source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:nextepisode',season:1,episode:2,internalNavigation:true}})");
    assert.match(app.element('#player-frame').innerHTML,/e=1.*t=42/);
    assert.equal(app.run('playbackEpisode'),1);
});

test('episode tiles resume playback and let BingeAPI handle availability', async () => {
    const app = seriesPlayer(async () => seasonResponse(1,[
        {number:1,name:'<Pilot>',air_date:'2026-01-01',released:true},
        {number:2,name:'Soon',air_date:'2099-01-01',released:false},
        {number:3,name:'Unknown',air_date:null,released:false},
    ]));
    await settle();
    await signInRememberedProfile(app);
    app.storage.set('void.playback.v1',JSON.stringify({'joen:tv:42':{season:1,episode:1,position:45,duration:1000}}));
    await app.run("openPlayer('tv:42')");
    assert.equal(app.element('#episode-count').textContent,'Episode 1 of 3 playing');
    assert.match(app.element('#episode-tiles').innerHTML,/&lt;Pilot&gt;/);
    assert.match(app.element('#episode-tiles').innerHTML,/Aired ·/);
    assert.match(app.element('#episode-tiles').innerHTML,/episode-upcoming.*Airs ·/);
    assert.match(app.element('#player-frame').innerHTML,/https:\/\/bingeapi\.st\/embed\/tv\/42\/1\/1/);
    assert.equal(app.run('sourceSession.pendingSeek'),45);
    app.run('playSelectedEpisode(2)');
    assert.match(app.element('#player-frame').innerHTML,/https:\/\/bingeapi\.st\/embed\/tv\/42\/1\/2.*autoplay=1/);
    app.run('playSelectedEpisode(3)');
    assert.match(app.element('#player-frame').innerHTML,/https:\/\/bingeapi\.st\/embed\/tv\/42\/1\/3/);
    app.run('playSelectedEpisode(1)');
    assert.match(app.element('#player-frame').innerHTML,/<iframe/);
});

test('empty seasons never mount a player and failed episode feeds offer retry', async () => {
    let failed = false;
    const app = seriesPlayer(async () => failed ? {ok:false} : seasonResponse(1,[]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('tv:42')");
    assert.equal(app.element('#episode-count').textContent,'0 episodes');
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
    assert.match(app.element('#player-frame').innerHTML,/https:\/\/bingeapi\.st\/embed\/tv\/42\/1\/1/);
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

test('profile creation accepts only digits in both PIN fields and preserves leading zeros', async () => {
    const app = setup(async () => response([]));
    await settle();
    for (const selector of ['#new-pin', '#confirm-new-pin']) {
        const field = app.element(selector);
        for (const data of ['a', ' ', '-', '12ab']) {
            let blocked = false;
            field.listeners.beforeinput({data, preventDefault() { blocked = true; }});
            assert.equal(blocked, true);
        }
        for (const data of ['0', '0123', null]) {
            field.listeners.beforeinput({data, preventDefault() { assert.fail('Digits and deletion must be allowed'); }});
        }
        field.value = '0a1 2-3';
        field.listeners.input();
        assert.equal(field.value, '0123');
    }
});

test('remembered profiles stay locked and wrong PINs cannot open or edit them', async () => {
    const app = setup(async () => response([]), new Map([['void.active',JSON.stringify('joen')]]));
    await settle();
    assert.equal(app.run('activeProfile'),null);
    const attrs = new Map();
    app.element('#entry-pin').setAttribute = (k, v) => attrs.set(k, v);
    app.element('#entry-pin').removeAttribute = k => attrs.delete(k);
    await app.run("selectProfile('joen'); $('#entry-pin').value = '9999'; confirmProfileTransition()");
    assert.equal(app.run('activeProfile'),null);
    assert.match(app.element('#profile-transition-error').textContent,/Incorrect PIN/);
    assert.equal(attrs.get('aria-invalid'), 'true');
    app.element('#entry-pin').listeners.input();
    assert.equal(attrs.has('aria-invalid'), false);
    assert.equal(app.element('#profile-transition-error').textContent, '');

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

test('profile dropdown opens edit profile directly and only the active profile can be edited', async () => {
    const app = setup(async () => response([]),new Map([['void.active',JSON.stringify('joen')]]));
    await settle(); await signInRememberedProfile(app);
    app.element('#profile-menu').hidden = true;
    app.element('#switch-profile').listeners.click();
    assert.equal(app.element('#profile-menu').hidden,false);
    app.element('#profile-edit').listeners.click();
    assert.equal(app.element('#profile-menu').hidden,true);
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
    assert.equal(app.element('#party-role-badge').textContent, 'Host');
    assert.equal(app.element('#party-end-label').textContent, 'End party');

    // Host switches movie -> allowed and updates party room
    await app.run("openPlayer('movie:99')");
    assert.equal(partyRoom.title_key, 'movie:99');

    // Now simulate Guest joining via invite link after logging into existing profile
    partyRoom = {...partyRoom, is_host: false, position: 75};
    await app.run("activeParty = null; pendingPartyCode = 'ROOM123456'; enterPendingWatchParty()");
    assert.equal(app.element('#party-role-badge').textContent, 'Guest');
    assert.equal(app.element('#party-end-label').textContent, 'Leave party');
    assert.match(app.element('#player-frame').innerHTML, /https:\/\/bingeapi\.st\/embed\/movie\/99.*resume=0/);
    assert.equal(app.run('sourceSession.position'), 75);

    // Guest tries to switch to movie:42 -> blocked!
    await app.run("openPlayer('movie:42')");
    assert.match(app.element('#toast').textContent, /Only the watch party host can change the movie/);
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
    assert.equal(app.run('sourceSession.pendingSeek'), 310);

    await app.run("joinWatchParty('ROOM123456')");
    const partyFrame = app.element('#player-frame').innerHTML;
    assert.match(partyFrame, /https:\/\/bingeapi\.st\/embed\/movie\/42.*resume=0/);
    assert.equal(app.run('sourceSession.position'), 0);
    assert.equal(app.run('sourceSession.pendingSeek'), null);

    party = {...party, position:12};
    await app.run('pollWatchParty(true)');
    assert.equal(app.element('#player-frame').innerHTML, partyFrame, 'manual sync must preserve the embed while it is buffering its first frame');

    const commands = [];
    const iframe = app.element('#cinesrc-player');
    iframe.contentWindow.postMessage = (message, origin) => commands.push([message.command, message.value, origin]);
    const sendEvent = (event, info = null) => app.run(`handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'${event}',info:${JSON.stringify(info)}}})`);
    sendEvent('duration', 600);
    assert.deepEqual(commands, [['pause',undefined,'https://bingeapi.st'], ['seek',12,'https://bingeapi.st']]);
    commands.length = 0;
    party = {...party, position:75, is_playing:true};
    await app.run('pollWatchParty()');
    assert.deepEqual(commands, [['seek',75,'https://bingeapi.st'], ['play',undefined,'https://bingeapi.st']]);
    sendEvent('time', 75);
    sendEvent('play', null);

    commands.length = 0;
    party = {...party, position:80, is_playing:false};
    await app.run('pollWatchParty()');
    assert.deepEqual(commands, [['pause',undefined,'https://bingeapi.st'], ['seek',80,'https://bingeapi.st']]);
    assert.equal(app.element('#player-frame').innerHTML, partyFrame);
    sendEvent('pause', null);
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
    await host.run("quickInviteProfile('guest')");

    const poll = [...guest.timers.values()].find(timer => timer.delay === 15000);
    await poll.callback();
    assert.equal(guest.element('#party-notifications').hidden, false);
    assert.equal(guest.element('#party-invitation-count').textContent, '1');
    assert.equal(guest.element('#party-invitations').hidden, true);
    guest.element('#profile-menu').hidden = true;
    const bell = guest.element('#party-notification-toggle');
    assert.equal(bell.listeners.pointerenter, undefined);
    bell.listeners.click();
    assert.equal(guest.element('#party-invitations').hidden, false);
    assert.match(guest.element('#party-invitations-list').innerHTML, /Party Movie.*Invited by Joen/);
    await guest.element('#party-invitations-list').listeners.click({target:{closest:() => ({dataset:{partyJoin:party.code}})}});
    assert.match(guest.element('#player-frame').innerHTML, /https:\/\/bingeapi\.st\/embed\/movie\/42.*resume=0/);
    assert.equal(guest.run('sourceSession.position'), 42);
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
    assert.match(app.element('#party-roster').innerHTML, /Guest.*Synced · 00:15/);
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
    assert.match(app.element('#player-frame').innerHTML, /https:\/\/bingeapi\.st\/embed\/movie\/42.*resume=0/);
    assert.equal(app.run('sourceSession.position'), 30);
    assert.equal(app.element('#party-code-input').value, '');
});

test('switching non-anime players toggles between BingeAPI primary and CineSrc backup while preserving position and commands', async () => {
    const app = await sourcePlayer();
    const frame = app.element('#player-frame');
    const button = app.element('#switch-anime-player');
    assert.match(frame.innerHTML, /https:\/\/bingeapi\.st\/embed\/movie\/42/);
    assert.doesNotMatch(frame.innerHTML, /\bsandbox=/);
    assert.equal(button.textContent, 'Having trouble? Switch to backup player');
    app.send('play', {currentTime: 95, duration: 600});
    button.listeners.click();
    assert.match(frame.innerHTML, /https:\/\/cinesrc\.st\/embed\/movie\/42.*autoplay=true.*continueprompt=false.*t=95/);
    assert.match(frame.innerHTML, /sandbox="allow-scripts allow-same-origin allow-presentation"/);
    assert.equal(button.textContent, 'Switch to primary player');
    assert.equal(app.element('#playback-provider').textContent, 'Using backup stream player.');
    assert.equal(app.element('#player-connection').href, 'https://cinesrc.st');

    // Primary events are ignored while backup is active; backup commands target CineSrc
    app.run("handlePlayerMessage({origin:playerOrigin,source:$('#cinesrc-player').contentWindow,data:{source:'bingeapi_player',event:'time',info:10}})");
    assert.equal(app.run('latestPlaybackTime.position'), 95);
    const backupCommands = [];
    app.element('#cinesrc-player').contentWindow.postMessage = (message, origin) => backupCommands.push([message.type, message.command, Array.from(message.args), origin]);
    app.run("sendPlayerCommand('seek', [210])");
    assert.deepEqual(backupCommands, [['cinesrc:command', 'seek', [210], 'https://cinesrc.st']]);
    app.run("handlePlayerMessage({origin:playerBackupOrigin,source:$('#cinesrc-player').contentWindow,data:{type:'cinesrc:play',currentTime:210,duration:600}})");

    // Switch back to BingeAPI primary -> preserves 210s via pendingSeek and resets on next openPlayer
    button.listeners.click();
    assert.match(frame.innerHTML, /https:\/\/bingeapi\.st\/embed\/movie\/42.*autoplay=1.*resume=0/);
    assert.doesNotMatch(frame.innerHTML, /\bsandbox=/);
    assert.equal(app.run('sourceSession.pendingSeek'), 210);
    assert.equal(button.textContent, 'Having trouble? Switch to backup player');
    assert.equal(app.element('#player-connection').href, 'https://bingeapi.st');
    await app.run("openPlayer('movie:42')");
    assert.match(frame.innerHTML, /https:\/\/bingeapi\.st\/embed\/movie\/42/);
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
    assert.match(dropdown.innerHTML, /<option value="1">Season 1 \(3 episodes\)<\/option>/);
    assert.match(dropdown.innerHTML, /<option value="2">Season 2 \(2 episodes\)<\/option>/);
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

test('TV on-screen profile PIN keypad hides on desktop/mobile, shows on TV, hides during sign-out, and supports clear/backspace', async () => {
    const app = setup(async () => response([]));
    await settle();
    app.run("selectProfile('joen')");
    assert.equal(app.element('#entry-pin-keypad').hidden, true);

    app.element('#entry-pin').inputMode = 'none';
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

test('top-layer toast uses showPopover and hidePopover without style.display toggling', async () => {
    const app = setup(async () => response([]));
    await settle();
    let opened = 0, closed = 0;
    const toast = app.element('#toast');
    toast.classList = {add() {}, remove() {}};
    toast.showPopover = () => { opened++; };
    toast.hidePopover = () => { closed++; };
    app.run("notify('Saved to My list')");
    assert.equal(opened, 1);
    assert.equal(toast.style.display, undefined);
    const timer = [...app.timers.values()].find(t => t.delay === 3800);
    assert.ok(timer);
    timer.callback();
    assert.equal(closed, 1);
});

test('two-step End party confirmation and guest leave warning prevent accidental exits', async () => {
    let deleteCalls = 0;
    const movie = title('movie:42','Arcane');
    const party = {code:'ROOM1234', host_profile_id:'joen', host_name:'Joen', is_host:true, title_key:movie.id, title:movie, position:120, is_playing:true, members:[{id:'joen',name:'Joen'},{id:'guest',name:'Guest'}]};
    const app = setup(async (url, options = {}) => {
        if (url === '/party') return {ok:true, json:async () => ({party})};
        if (url === '/party/ROOM1234' && options.method === 'DELETE') { deleteCalls++; return {ok:true, json:async () => ({ended:true})}; }
        if (url === '/party/ROOM1234') return {ok:true, json:async () => ({party:{...party, is_host:false}})};
        return response([movie]);
    }, new Map([['void.active',JSON.stringify('joen')]]));
    await settle();
    await signInRememberedProfile(app);
    await app.run("openPlayer('movie:42'); startWatchParty()");
    app.element('#party-end').listeners.click();
    assert.equal(deleteCalls, 0);
    assert.equal(app.element('#party-end-confirm').hidden, false);
    assert.match(app.element('#party-end-confirm-text').textContent, /End for all 2 viewers\?/);
    app.element('#party-end-keep').listeners.click();
    assert.equal(app.element('#party-end-confirm').hidden, true);
    assert.equal(deleteCalls, 0);
    app.element('#party-end').listeners.click();
    await app.element('#party-end-yes').listeners.click();
    assert.equal(deleteCalls, 1);
    assert.equal(app.element('#party-bar').hidden, true);

    await app.run("joinWatchParty('ROOM1234')");
    app.element('#close-player').listeners.click();
    assert.equal(app.element('#party-leave-confirm').open, true);
    assert.equal(app.element('#player').open, true);
    app.element('#party-leave-stay').listeners.click();
    assert.equal(app.element('#party-leave-confirm').open, false);
    assert.equal(app.element('#player').open, true);
    app.element('#close-player').listeners.click();
    app.element('#party-leave-yes').listeners.click();
    await settle();
    assert.equal(app.element('#player').open, false);
});

test('429 PIN lockout starts countdown and superadmin closes cleanly when not signed in or when logout fails', async () => {
    let logoutCalls = 0;
    const app = setup(async (url, options = {}) => {
        if (url === '/superadmin/logout') { logoutCalls++; return {ok:false, status:503, json:async () => ({})}; }
        return response([]);
    });
    await settle();
    app.element('#admin-workspace').hidden = true;
    app.element('#superadmin').open = true;
    await app.element('#superadmin-close').listeners.click();
    assert.equal(logoutCalls, 0);
    assert.equal(app.element('#superadmin').open, false);

    app.element('#admin-workspace').hidden = false;
    app.element('#superadmin').open = true;
    await app.element('#superadmin-close').listeners.click();
    assert.equal(logoutCalls, 1);
    assert.equal(app.element('#superadmin').open, false);

    app.run("selectProfile('joen'); startPinLockout(48)");
    assert.equal(app.element('#confirm-profile-transition').disabled, true);
    assert.equal(app.element('#confirm-profile-transition').textContent, 'Unlock (48s)');
    assert.match(app.element('#profile-transition-error').textContent, /00:48/);
});

test('search debounce shows loading state without empty flash, clear button resets, and Discover genre filter collapses hero', async () => {
    const app = setup(async () => response([title('movie:42','Dune: Part Two')]));
    await settle();
    await signInRememberedProfile(app);
    assert.equal(app.element('#live-parties-strip').hidden, true);
    app.element('#search').value = 'zxyq99';
    app.element('#search').listeners.input({target:app.element('#search')});
    assert.equal(app.element('#search-clear').hidden, false);
    assert.match(app.element('#catalog').innerHTML, /Searching catalog for/);
    assert.doesNotMatch(app.element('#catalog').innerHTML, /No titles match/);
    app.element('#search-clear').listeners.click();
    assert.equal(app.element('#search').value, '');
    assert.equal(app.element('#search-clear').hidden, true);

    app.run("genre = 'Sci-Fi'; render()");
    assert.equal(app.element('.hero').hidden, true);
    assert.equal(app.element('#section-title').textContent, 'Sci-Fi — Movies & Series');
    assert.equal(app.element('#clear-genre-filter').hidden, false);
});

test('temporary reset PIN login hides current PIN field during forced PIN change', async () => {
    let sentBody = null;
    const app = setup(async () => response([]));
    await settle();
    app.database.mustChangePin = true;
    const origFetch = app.run('fetch');
    app.run(`const __f = fetch; fetch = async (u, o = {}) => { if (u.endsWith('/pin')) globalThis.__pinBody = JSON.parse(o.body); return __f(u, o); }`);
    await app.run("selectProfile('joen'); $('#entry-pin').value = '4567'; confirmProfileTransition()");
    assert.equal(app.element('#pin-settings').open, true);
    assert.equal(app.element('#current-pin-label').hidden, true);
    app.element('#changed-pin').value = '5678';
    app.element('#changed-pin-confirm').value = '5678';
    await app.element('#change-pin-form').listeners.submit({preventDefault() {}});
    assert.equal(app.run('activeProfile.id'), 'joen');
    assert.equal(app.run('globalThis.__pinBody.current_pin'), undefined);
});

test('changing PIN, editing/creating profiles, and switching profiles show top-layer toast notifications', async () => {
    const app = setup(async url => url === '/superadmin/pin' ? {ok:true, json:async () => ({changed:true})} : response([]));
    await settle();
    await app.run("selectProfile('joen'); $('#entry-pin').value = '4567'; confirmProfileTransition()");
    assert.equal(app.element('#toast').textContent, 'Watching as Joen.');

    app.element('#profile-edit').listeners.click();
    app.element('#new-name').value = 'Joen Updated';
    app.element('#avatar-choice').value = 'moon';
    await app.element('#add-profile').listeners.submit({preventDefault() {}});
    assert.equal(app.element('#toast').textContent, 'Profile updated.');

    app.element('#profile-change-pin').listeners.click();
    app.element('#current-pin').value = '4567';
    app.element('#changed-pin').value = '8899';
    app.element('#changed-pin-confirm').value = '8899';
    await app.element('#change-pin-form').listeners.submit({preventDefault() {}});
    assert.equal(app.element('#toast').textContent, 'Your PIN has been changed.');

    app.element('#profile-signout').listeners.click();
    await app.run('confirmProfileTransition()');
    assert.equal(app.element('#toast').textContent, 'Signed out of Joen Updated.');

    app.element('#admin-current-pin').value = '123456';
    app.element('#admin-new-pin').value = '654321';
    app.element('#admin-confirm-pin').value = '654321';
    await app.element('#admin-pin-form').listeners.submit({preventDefault() {}});
    assert.equal(app.element('#toast').textContent, 'Superadmin PIN changed.');
});

test('header stays transparent at the top of Discover and turns translucent on scroll or non-hero views', async () => {
    const app = setup(async () => response([]));
    await settle();
    assert.equal(app.element('header').dataset.surface, 'transparent');

    app.run('window.scrollY = 40; updateHeaderSurface()');
    assert.equal(app.element('header').dataset.surface, 'translucent');

    app.run('window.scrollY = 0; updateHeaderSurface()');
    assert.equal(app.element('header').dataset.surface, 'transparent');

    app.run("page = 'Movies'; render()");
    assert.equal(app.element('header').dataset.surface, 'translucent');

    app.run("page = 'Discover'; query = 'dune'; render()");
    assert.equal(app.element('header').dataset.surface, 'translucent');

    app.run("query = ''; render()");
    assert.equal(app.element('header').dataset.surface, 'transparent');
});

test('household admin profiles paginate, filter by search, clear cleanly, and reset on sign-out', async () => {
    const accounts = Array.from({length: 25}, (_, index) => ({
        id: `p-${index + 1}`,
        name: index === 12 ? 'KerwinNoha' : `Viewer ${String(index + 1).padStart(2, '0')}`,
        avatar: 'star',
        created_at: '2026-12-20 12:00:00',
        deleted_at: index >= 23 ? '2026-12-21 12:00:00' : null,
    }));
    const app = setup(async url => {
        if (url === '/superadmin/login') return {ok:true, json:async () => ({authenticated:true})};
        if (url === '/superadmin/profiles') return {ok:true, json:async () => ({profiles: accounts})};
        return response([]);
    });
    await settle();

    app.element('#admin-pin').value = '123456';
    await app.element('#superadmin-login').listeners.submit({preventDefault() {}});

    assert.equal(app.element('#admin-summary').textContent, '25 household profiles · 23 active · 2 archived');
    assert.equal(app.element('#admin-pagination').hidden, false);
    assert.equal(app.element('#admin-pagination-status').textContent, 'Showing 1–10 of 25');
    assert.equal(app.element('#admin-page-indicator').textContent, 'Page 1 of 3');
    assert.equal(app.element('#admin-page-prev').disabled, true);
    assert.equal(app.element('#admin-page-next').disabled, false);
    assert.match(app.element('#admin-profile-rows').innerHTML, /Viewer 01/);
    assert.doesNotMatch(app.element('#admin-profile-rows').innerHTML, /Viewer 11/);

    app.element('.admin-main').scrollTop = 180;
    app.element('#admin-page-next').listeners.click();
    assert.equal(app.element('.admin-main').scrollTop, 0);
    assert.equal(app.element('#admin-pagination-status').textContent, 'Showing 11–20 of 25');
    assert.equal(app.element('#admin-page-indicator').textContent, 'Page 2 of 3');
    assert.equal(app.element('#admin-page-prev').disabled, false);
    assert.match(app.element('#admin-profile-rows').innerHTML, /KerwinNoha/);

    app.element('#admin-page-next').listeners.click();
    assert.equal(app.element('#admin-pagination-status').textContent, 'Showing 21–25 of 25');
    assert.equal(app.element('#admin-page-indicator').textContent, 'Page 3 of 3');
    assert.equal(app.element('#admin-page-next').disabled, true);

    app.element('#admin-profile-search').value = 'kerwin';
    app.element('#admin-profile-search').listeners.input({target: app.element('#admin-profile-search')});
    assert.equal(app.element('#admin-profile-search-clear').hidden, false);
    assert.equal(app.element('#admin-pagination').hidden, false);
    assert.equal(app.element('#admin-pagination-status').textContent, 'Showing 1–1 of 1 matching');
    assert.equal(app.element('#admin-page-indicator').textContent, 'Page 1 of 1');
    assert.match(app.element('#admin-profile-rows').innerHTML, /KerwinNoha/);
    assert.doesNotMatch(app.element('#admin-profile-rows').innerHTML, /Viewer 01/);

    app.element('#admin-profile-search').value = 'nonexistent';
    app.element('#admin-profile-search').listeners.input({target: app.element('#admin-profile-search')});
    assert.equal(app.element('.admin-table-wrap').hidden, true);
    assert.equal(app.element('#admin-empty').hidden, false);
    assert.equal(app.element('#admin-empty').textContent, 'No matching profiles.');
    assert.equal(app.element('#admin-pagination').hidden, true);

    app.element('#admin-profile-search-clear').listeners.click();
    assert.equal(app.element('#admin-profile-search').value, '');
    assert.equal(app.element('#admin-profile-search-clear').hidden, true);
    assert.equal(app.element('.admin-table-wrap').hidden, false);
    assert.equal(app.element('#admin-pagination-status').textContent, 'Showing 1–10 of 25');

    app.run('showAdminLogin()');
    assert.equal(app.element('#admin-pagination').hidden, true);
    assert.equal(app.element('#admin-profile-search').value, '');
});

test('opening My list clears active search and genre filters and refreshes saved titles from the server', async () => {
    const pageButtons = ['Discover', 'Movies', 'Series', 'My list'].map(name => ({
        dataset: {page: name}, listeners: {}, attributes: {},
        classList: {toggle() {}},
        setAttribute(key, value) { this.attributes[key] = value; },
        addEventListener(event, handler) { this.listeners[event] = handler; },
    }));
    const app = setup(async () => response([title('movie:42', 'Interstellar')]), new Map([['void.active', JSON.stringify('joen')]]), undefined, false, [], pageButtons);
    await settle();
    await signInRememberedProfile(app);
    await app.run("toggleSave('movie:42')");

    // Simulate a title saved on another device/tab after login
    app.database.lists.get('joen').set('movie:99', title('movie:99', 'Arrival'));

    // Activate a search query and genre filter on Discover
    app.run("genre = 'Horror'; query = 'nonexistent'; $('#search').value = 'nonexistent'; render()");

    // Clicking My list should clear the active search/genre filter and sync from server
    pageButtons.find(button => button.dataset.page === 'My list').listeners.click();
    await settle();

    assert.equal(app.run('page'), 'My list');
    assert.equal(app.run('genre'), 'All');
    assert.equal(app.run('query'), '');
    assert.equal(app.element('#search').value, '');
    assert.match(app.element('#catalog').innerHTML, /Interstellar/);
    assert.match(app.element('#catalog').innerHTML, /Arrival/);
});

test('an invalid legacy localStorage title does not hide server-saved titles in My list', async () => {
    const pageButtons = ['Discover', 'My list'].map(name => ({
        dataset: {page: name}, listeners: {}, attributes: {},
        classList: {toggle() {}},
        setAttribute(key, value) { this.attributes[key] = value; },
        addEventListener(event, handler) { this.listeners[event] = handler; },
    }));
    const storage = new Map([
        ['void.active', JSON.stringify('joen')],
        ['void.lists', JSON.stringify({joen: ['movie:bad']})],
        ['void.saved-titles', JSON.stringify([{id: 'movie:bad', title: 'Broken legacy', year: '123456789', type: 'Movies', genre: 'Drama', genres: ['Drama'], rating: '7.0', image: null, description: 'Old item.'}])],
    ]);
    const database = {profiles: new Map([['joen', {id: 'joen', name: 'Joen'}]]), lists: new Map([['joen', new Map([['movie:77', title('movie:77', 'Server Saved Title')]])]]), failWrites: false};
    const app = setup(async () => response([]), storage, database, false, [], pageButtons);
    await settle();

    // Simulate server rejecting the invalid legacy PUT with 422
    app.run(`const __origFetch = fetch; fetch = async (url, options = {}) => {
        if (options.method === 'PUT' && String(url).includes('movie%3Abad')) {
            return {ok: false, status: 422, json: async () => ({errors: {year: ['Invalid year.']}})};
        }
        return __origFetch(url, options);
    };`);

    await signInRememberedProfile(app);
    await settle();

    pageButtons.find(button => button.dataset.page === 'My list').listeners.click();
    await settle();

    assert.equal(app.run("watchlistErrors.has('joen')"), false);
    assert.match(app.element('#catalog').innerHTML, /Server Saved Title/);
});
