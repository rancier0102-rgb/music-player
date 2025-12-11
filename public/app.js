// ============================================
// MUSIC PLAYER - WITH SMART SUGGESTIONS
// ============================================

(function() {
    'use strict';

    // ============================================
    // STATE
    // ============================================
    const state = {
        currentTrack: null,
        queue: [],
        queueIndex: 0,
        isPlaying: false,
        isRepeat: false,
        isShuffle: false,
        favorites: JSON.parse(localStorage.getItem('favorites') || '[]'),
        playlists: JSON.parse(localStorage.getItem('playlists') || '[]'),
        downloads: JSON.parse(localStorage.getItem('downloads') || '[]'),
        history: JSON.parse(localStorage.getItem('playHistory') || '[]'),
        recentSearches: JSON.parse(localStorage.getItem('recentSearches') || '[]'),
        searchTab: 'songs',
        suggestions: [],
        albumTracks: []
    };

    // ============================================
    // DOM ELEMENTS
    // ============================================
    const $ = id => document.getElementById(id);
    const $$ = sel => document.querySelectorAll(sel);

    const audio = $('audio');
    let elements = {};

    // ============================================
    // INIT
    // ============================================
    document.addEventListener('DOMContentLoaded', init);

    function init() {
        console.log('🎵 Music Player initializing...');
        cacheElements();
        bindEvents();
        renderLibrary();
        loadSuggestions();
        renderRecentSearches();
        console.log('🎵 Ready!');
    }

    function cacheElements() {
        elements.searchInput = $('search-input');
        elements.searchBtn = $('search-btn');
        elements.resultsList = $('results-list');
        elements.resultsTitle = $('results-title');
        elements.resultsCount = $('results-count');
        elements.albumTracks = $('album-tracks');
        elements.albumTitle = $('album-title');
        elements.albumArtist = $('album-artist');
        elements.albumCover = $('album-cover');
        elements.loading = $('loading');
        elements.notifications = $('notifications');
        elements.suggestionsGrid = $('suggestions-grid');
        elements.recentSearches = $('recent-searches');
    }

    // ============================================
    // EVENTS
    // ============================================
    function bindEvents() {
        // Search
        elements.searchBtn.onclick = () => search();
        elements.searchInput.onkeypress = e => { if (e.key === 'Enter') search(); };

        // Tabs
        $$('.tab').forEach(tab => {
            tap(tab, () => {
                $$('.tab').forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                state.searchTab = tab.dataset.tab;
            });
        });

        // Navigation
        $$('.nav-btn').forEach(btn => {
            tap(btn, () => {
                $$('.nav-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                showSection(btn.dataset.section);
            });
        });

        // Back buttons
        $$('.back-btn').forEach(btn => {
            tap(btn, () => showSection(btn.dataset.back));
        });

        // Library tabs
        $$('.lib-tab').forEach(tab => {
            tap(tab, () => {
                $$('.lib-tab').forEach(t => t.classList.remove('active'));
                $$('.lib-content').forEach(c => c.classList.remove('active'));
                tab.classList.add('active');
                $('lib-' + tab.dataset.lib).classList.add('active');
            });
        });

        // Create playlist
        $('create-playlist-btn').onclick = createPlaylist;

        // Refresh suggestions
        tap($('refresh-suggestions'), loadSuggestions);
        
        // Clear recent searches
        tap($('clear-recent'), clearRecentSearches);

        // Mini player
        tap($('mini-expand'), () => $('player').classList.add('active'));
        tap($('mini-prev'), () => playPrev());
        tap($('mini-play'), () => togglePlay());
        tap($('mini-next'), () => playNext());

        // Full player
        tap($('player-close'), () => $('player').classList.remove('active'));
        tap($('btn-play'), () => togglePlay());
        tap($('btn-prev'), () => playPrev());
        tap($('btn-next'), () => playNext());
        tap($('btn-shuffle'), () => toggleShuffle());
        tap($('btn-repeat'), () => toggleRepeat());
        tap($('btn-heart'), () => toggleFavorite());
        tap($('btn-download'), () => downloadCurrent());

        // Progress bar
        $('progress-bar').onclick = e => seek(e);
        $('progress-bar').ontouchstart = e => { e.preventDefault(); seek(e); };

        // Play album
        tap($('play-album-btn'), () => playQueue(state.albumTracks, 0));

        // Audio events
        audio.ontimeupdate = updateProgress;
        audio.onended = () => playNext();
        audio.onplay = () => updatePlayButtons(true);
        audio.onpause = () => updatePlayButtons(false);
        audio.onerror = e => notify('Playback error', 'error');
    }

    // ============================================
    // TOUCH HELPER
    // ============================================
    function tap(el, fn) {
        if (!el) return;
        el.onclick = e => { e.preventDefault(); fn(); };
        el.ontouchend = e => { e.preventDefault(); fn(); };
        el.style.touchAction = 'manipulation';
    }

    // ============================================
    // NAVIGATION
    // ============================================
    function showSection(name) {
        $$('.section').forEach(s => s.classList.remove('active'));
        $('section-' + name)?.classList.add('active');
        
        if (name === 'library') {
            renderLibrary();
        }
        if (name === 'home') {
            loadSuggestions();
        }
    }

    // ============================================
    // NOTIFICATIONS
    // ============================================
    function notify(msg, type = 'success') {
        const div = document.createElement('div');
        div.className = 'notif ' + type;
        div.innerHTML = '<i class="fas fa-' + (type === 'error' ? 'times-circle' : 'check-circle') + '"></i><span>' + msg + '</span>';
        elements.notifications.appendChild(div);
        setTimeout(() => div.remove(), 3000);
    }

    function showLoading(show) {
        elements.loading.classList.toggle('active', show);
    }

    // ============================================
    // API
    // ============================================
    async function api(endpoint) {
        const res = await fetch(endpoint);
        if (!res.ok) throw new Error('API Error');
        return res.json();
    }

    // ============================================
    // SUGGESTIONS SYSTEM
    // ============================================
    async function loadSuggestions() {
        const grid = elements.suggestionsGrid;
        if (!grid) return;

        // Show loading skeleton
        grid.innerHTML = Array(6).fill('<div class="suggestion-card skeleton"><div class="skeleton-img"></div><div class="skeleton-text"></div></div>').join('');

        const btn = $('refresh-suggestions');
        if (btn) btn.classList.add('spinning');

        try {
            // Get search terms from history
            const searchTerms = getSmartSearchTerms();
            let allAlbums = [];

            // Fetch albums for each term
            for (const term of searchTerms.slice(0, 3)) {
                try {
                    const data = await api('/api/music/albums?q=' + encodeURIComponent(term));
                    const albums = data?.data?.albums?.items || data?.albums?.items || data?.items || [];
                    allAlbums = allAlbums.concat(albums.slice(0, 4));
                } catch (e) {}
            }

            // If no history, use default genres
            if (allAlbums.length === 0) {
                const defaultTerms = ['Pop Hits 2024', 'Latin Music', 'Hip Hop', 'Rock Classics'];
                for (const term of defaultTerms) {
                    try {
                        const data = await api('/api/music/albums?q=' + encodeURIComponent(term));
                        const albums = data?.data?.albums?.items || data?.albums?.items || data?.items || [];
                        allAlbums = allAlbums.concat(albums.slice(0, 3));
                    } catch (e) {}
                }
            }

            // Shuffle and limit
            state.suggestions = shuffleArray(allAlbums).slice(0, 8);
            renderSuggestions();

        } catch (e) {
            grid.innerHTML = '<div class="empty-state small"><p>Could not load suggestions</p></div>';
        }

        if (btn) btn.classList.remove('spinning');
    }

    function getSmartSearchTerms() {
        const terms = new Set();

        // From play history - get artists
        state.history.forEach(track => {
            if (track.artist && track.artist !== 'Unknown') {
                terms.add(track.artist);
            }
        });

        // From favorites - get artists
        state.favorites.forEach(track => {
            if (track.artist && track.artist !== 'Unknown') {
                terms.add(track.artist);
            }
        });

        // From recent searches
        state.recentSearches.forEach(search => {
            terms.add(search);
        });

        return Array.from(terms);
    }

    function renderSuggestions() {
        const grid = elements.suggestionsGrid;
        if (!grid) return;

        grid.innerHTML = '';

        if (state.suggestions.length === 0) {
            grid.innerHTML = '<div class="empty-state small"><i class="fas fa-music"></i><p>Search to get personalized suggestions</p></div>';
            return;
        }

        state.suggestions.forEach(album => {
            const card = document.createElement('div');
            card.className = 'suggestion-card';
            card.innerHTML = `
                <img src="${getCover(album.cover)}" alt="${album.title}">
                <div class="suggestion-info">
                    <div class="suggestion-title">${album.title || 'Unknown'}</div>
                    <div class="suggestion-artist">${album.artists?.[0]?.name || 'Unknown'}</div>
                </div>
            `;
            card.onclick = () => openAlbum(album);
            grid.appendChild(card);
        });
    }

    // ============================================
    // RECENT SEARCHES
    // ============================================
    function saveRecentSearch(query) {
        if (!query) return;
        
        // Remove duplicates
        state.recentSearches = state.recentSearches.filter(s => s.toLowerCase() !== query.toLowerCase());
        
        // Add to front
        state.recentSearches.unshift(query);
        
        // Keep only last 10
        state.recentSearches = state.recentSearches.slice(0, 10);
        
        localStorage.setItem('recentSearches', JSON.stringify(state.recentSearches));
        renderRecentSearches();
    }

    function renderRecentSearches() {
        const container = elements.recentSearches;
        const section = $('recent-section');
        if (!container || !section) return;

        if (state.recentSearches.length === 0) {
            section.style.display = 'none';
            return;
        }

        section.style.display = 'block';
        container.innerHTML = '';

        state.recentSearches.slice(0, 6).forEach(term => {
            const chip = document.createElement('button');
            chip.className = 'chip';
            chip.innerHTML = `<i class="fas fa-history"></i> ${term}`;
            chip.onclick = () => {
                elements.searchInput.value = term;
                search();
            };
            container.appendChild(chip);
        });
    }

    function clearRecentSearches() {
        state.recentSearches = [];
        localStorage.removeItem('recentSearches');
        renderRecentSearches();
        notify('Search history cleared');
    }

    // ============================================
    // PLAY HISTORY
    // ============================================
    function addToHistory(track) {
        if (!track) return;

        // Remove if exists
        state.history = state.history.filter(t => t.id !== track.id);

        // Add to front
        state.history.unshift({
            id: track.id,
            title: track.title,
            artist: track.artist,
            cover: track.cover,
            playedAt: Date.now()
        });

        // Keep last 50
        state.history = state.history.slice(0, 50);

        localStorage.setItem('playHistory', JSON.stringify(state.history));
    }

    // ============================================
    // SEARCH
    // ============================================
    async function search() {
        const q = elements.searchInput.value.trim();
        if (!q) return notify('Enter search term', 'error');

        saveRecentSearch(q);
        showLoading(true);

        try {
            if (state.searchTab === 'albums') {
                const data = await api('/api/music/albums?q=' + encodeURIComponent(q));
                const albums = data?.data?.albums?.items || data?.albums?.items || data?.items || [];
                renderAlbums(albums, q);
            } else {
                const data = await api('/api/music/search?q=' + encodeURIComponent(q));
                const tracks = data?.data?.items || data?.items || [];
                renderTracks(tracks, q);
            }
            showSection('results');
        } catch (e) {
            notify('Search failed', 'error');
        }
        showLoading(false);
    }

    // ============================================
    // RENDER TRACKS
    // ============================================
    function renderTracks(tracks, query) {
        elements.resultsTitle.textContent = '"' + query + '"';
        elements.resultsCount.textContent = tracks.length + ' songs';
        elements.resultsList.innerHTML = '';

        if (!tracks.length) {
            elements.resultsList.innerHTML = '<div class="empty-state small"><i class="fas fa-search"></i><p>No results found</p></div>';
            return;
        }

        state.searchResults = tracks.map(t => ({
            id: t.id,
            title: t.title || 'Unknown',
            artist: t.artist?.name || t.artists?.[0]?.name || 'Unknown',
            cover: getCover(t.album?.cover || t.cover)
        }));

        tracks.forEach((track, i) => {
            const t = state.searchResults[i];
            const isFav = state.favorites.some(f => f.id === t.id);
            
            const div = document.createElement('div');
            div.className = 'track';
            div.innerHTML = `
                <img class="track-cover" src="${t.cover}" alt="">
                <div class="track-info">
                    <div class="track-name">${t.title}</div>
                    <div class="track-artist">${t.artist}</div>
                </div>
                <div class="track-actions">
                    <button class="track-btn ${isFav ? 'liked' : ''}" data-action="fav"><i class="fas fa-heart"></i></button>
                    <button class="track-btn play" data-action="play"><i class="fas fa-play"></i></button>
                </div>
            `;

            div.querySelector('[data-action="play"]').onclick = e => { e.stopPropagation(); playQueue(state.searchResults, i); };
            div.querySelector('[data-action="fav"]').onclick = e => { e.stopPropagation(); toggleFavTrack(t, e.currentTarget); };
            div.onclick = () => playQueue(state.searchResults, i);

            elements.resultsList.appendChild(div);
        });
    }

    // ============================================
    // RENDER ALBUMS
    // ============================================
    function renderAlbums(albums, query) {
        elements.resultsTitle.textContent = '"' + query + '"';
        elements.resultsCount.textContent = albums.length + ' albums';
        elements.resultsList.innerHTML = '';

        if (!albums.length) {
            elements.resultsList.innerHTML = '<div class="empty-state small"><i class="fas fa-compact-disc"></i><p>No albums found</p></div>';
            return;
        }

        albums.forEach(album => {
            const div = document.createElement('div');
            div.className = 'track';
            div.innerHTML = `
                <img class="track-cover" src="${getCover(album.cover)}" alt="">
                <div class="track-info">
                    <div class="track-name">${album.title || 'Unknown'}</div>
                    <div class="track-artist">${album.artists?.[0]?.name || 'Unknown'} • ${album.numberOfTracks || 0} tracks</div>
                </div>
                <div class="track-actions">
                    <button class="track-btn play"><i class="fas fa-chevron-right"></i></button>
                </div>
            `;

            div.onclick = () => openAlbum(album);
            elements.resultsList.appendChild(div);
        });
    }

    // ============================================
    // ALBUM
    // ============================================
    async function openAlbum(album) {
        showLoading(true);
        try {
            const data = await api('/api/music/album/' + album.id);
            let tracks = data?.data?.items?.map(x => x.item) || data?.items?.map(x => x.item || x) || [];
            
            const artistName = album.artists?.[0]?.name || 'Unknown';
            const coverUrl = getCover(album.cover);

            elements.albumTitle.textContent = album.title;
            elements.albumArtist.textContent = artistName + ' • ' + tracks.length + ' tracks';
            elements.albumCover.src = coverUrl;
            elements.albumTracks.innerHTML = '';

            state.albumTracks = tracks.map(t => ({
                id: t.id,
                title: t.title || 'Unknown',
                artist: t.artist?.name || t.artists?.[0]?.name || artistName,
                cover: coverUrl
            }));

            tracks.forEach((track, i) => {
                const div = document.createElement('div');
                div.className = 'track';
                div.innerHTML = `
                    <span style="width:24px;text-align:center;color:var(--text3)">${i + 1}</span>
                    <div class="track-info">
                        <div class="track-name">${track.title || 'Track ' + (i+1)}</div>
                    </div>
                    <button class="track-btn play"><i class="fas fa-play"></i></button>
                `;
                div.onclick = () => playQueue(state.albumTracks, i);
                elements.albumTracks.appendChild(div);
            });

            showSection('album');
        } catch (e) {
            notify('Failed to load album', 'error');
        }
        showLoading(false);
    }

    // ============================================
    // PLAYBACK
    // ============================================
    function playQueue(tracks, index) {
        state.queue = tracks;
        state.queueIndex = index;
        playTrack(tracks[index]);
    }

    async function playTrack(track) {
        if (!track) return;
        state.currentTrack = track;

        // Add to history
        addToHistory(track);

        // Update UI
        $('player-title').textContent = track.title;
        $('player-artist').textContent = track.artist;
        $('player-cover-img').src = track.cover;
        $('mini-title').textContent = track.title;
        $('mini-artist').textContent = track.artist;
        $('mini-cover').src = track.cover;
        $('mini-player').classList.add('active');

        // Update heart
        const isFav = state.favorites.some(f => f.id === track.id);
        $('btn-heart').innerHTML = '<i class="' + (isFav ? 'fas' : 'far') + ' fa-heart"></i>';
        $('btn-heart').classList.toggle('active', isFav);

        try {
            const data = await api('/api/music/track/' + track.id + '?quality=LOSSLESS');
            const url = extractUrl(data);
            if (!url) throw new Error('No URL');
            
            audio.src = url;
            audio.play();
        } catch (e) {
            notify('Cannot play track', 'error');
        }
    }

    function extractUrl(data) {
        if (data?.data?.manifest) {
            try {
                const json = JSON.parse(atob(data.data.manifest));
                if (json.urls?.[0]) return json.urls[0];
            } catch (e) {}
        }
        if (Array.isArray(data)) {
            for (const item of data) {
                if (item?.manifest) {
                    try {
                        const json = JSON.parse(atob(item.manifest));
                        if (json.urls?.[0]) return json.urls[0];
                    } catch (e) {}
                }
            }
        }
        return null;
    }

    function togglePlay() {
        if (audio.paused) audio.play();
        else audio.pause();
    }

    function playNext() {
        if (!state.queue.length) return;
        
        if (state.isShuffle) {
            state.queueIndex = Math.floor(Math.random() * state.queue.length);
        } else {
            state.queueIndex = (state.queueIndex + 1) % state.queue.length;
        }
        
        if (state.queueIndex === 0 && !state.isRepeat) {
            audio.pause();
            return;
        }
        
        playTrack(state.queue[state.queueIndex]);
    }

    function playPrev() {
        if (!state.queue.length) return;
        
        if (audio.currentTime > 3) {
            audio.currentTime = 0;
            return;
        }
        
        state.queueIndex = (state.queueIndex - 1 + state.queue.length) % state.queue.length;
        playTrack(state.queue[state.queueIndex]);
    }

    function updatePlayButtons(playing) {
        const icon = playing ? 'fa-pause' : 'fa-play';
        $('btn-play').innerHTML = '<i class="fas ' + icon + '"></i>';
        $('mini-play').innerHTML = '<i class="fas ' + icon + '"></i>';
    }

    function updateProgress() {
        const pct = audio.duration ? (audio.currentTime / audio.duration * 100) : 0;
        $('progress-fill').style.width = pct + '%';
        $('mini-progress-fill').style.width = pct + '%';
        $('current-time').textContent = formatTime(audio.currentTime);
        $('total-time').textContent = formatTime(audio.duration);
    }

    function seek(e) {
        if (!audio.duration) return;
        const bar = $('progress-bar');
        const rect = bar.getBoundingClientRect();
        const x = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
        audio.currentTime = (x / rect.width) * audio.duration;
    }

    function toggleShuffle() {
        state.isShuffle = !state.isShuffle;
        $('btn-shuffle').classList.toggle('active', state.isShuffle);
        notify('Shuffle ' + (state.isShuffle ? 'ON' : 'OFF'));
    }

    function toggleRepeat() {
        state.isRepeat = !state.isRepeat;
        $('btn-repeat').classList.toggle('active', state.isRepeat);
        notify('Repeat ' + (state.isRepeat ? 'ON' : 'OFF'));
    }

    // ============================================
    // FAVORITES
    // ============================================
    function toggleFavorite() {
        if (!state.currentTrack) return;
        toggleFavTrack(state.currentTrack, $('btn-heart'));
    }

    function toggleFavTrack(track, btn) {
        const idx = state.favorites.findIndex(f => f.id === track.id);
        if (idx >= 0) {
            state.favorites.splice(idx, 1);
            btn?.classList.remove('liked', 'active');
            if (btn) btn.innerHTML = '<i class="far fa-heart"></i>';
            notify('Removed from favorites');
        } else {
            state.favorites.push(track);
            btn?.classList.add('liked', 'active');
            if (btn) btn.innerHTML = '<i class="fas fa-heart"></i>';
            notify('Added to favorites');
        }
        localStorage.setItem('favorites', JSON.stringify(state.favorites));
        renderLibrary();
    }

    // ============================================
    // PLAYLISTS
    // ============================================
    function createPlaylist() {
        const name = $('new-playlist-name').value.trim();
        if (!name) return notify('Enter playlist name', 'error');
        
        state.playlists.push({ id: Date.now(), name, tracks: [] });
        localStorage.setItem('playlists', JSON.stringify(state.playlists));
        $('new-playlist-name').value = '';
        renderLibrary();
        notify('Playlist created');
    }

    // ============================================
    // DOWNLOADS
    // ============================================
    async function downloadCurrent() {
        if (!state.currentTrack) return;
        notify('Download started');
        // Download logic here
    }

    // ============================================
    // LIBRARY
    // ============================================
    function renderLibrary() {
        // Favorites
        const favList = $('favorites-list');
        const favEmpty = $('favorites-empty');
        favList.innerHTML = '';
        
        if (state.favorites.length) {
            favEmpty.style.display = 'none';
            state.favorites.forEach((t, i) => {
                const div = document.createElement('div');
                div.className = 'track';
                div.innerHTML = `
                    <img class="track-cover" src="${t.cover}" alt="">
                    <div class="track-info">
                        <div class="track-name">${t.title}</div>
                        <div class="track-artist">${t.artist}</div>
                    </div>
                    <button class="track-btn play"><i class="fas fa-play"></i></button>
                `;
                div.onclick = () => playQueue(state.favorites, i);
                favList.appendChild(div);
            });
        } else {
            favEmpty.style.display = 'flex';
        }

        // Playlists
        const plList = $('playlists-list');
        const plEmpty = $('playlists-empty');
        plList.innerHTML = '';
        
        if (state.playlists.length) {
            plEmpty.style.display = 'none';
            state.playlists.forEach(pl => {
                const div = document.createElement('div');
                div.className = 'track';
                div.innerHTML = `
                    <div style="width:48px;height:48px;background:var(--bg3);border-radius:6px;display:flex;align-items:center;justify-content:center">
                        <i class="fas fa-list" style="color:var(--text3)"></i>
                    </div>
                    <div class="track-info">
                        <div class="track-name">${pl.name}</div>
                        <div class="track-artist">${pl.tracks.length} tracks</div>
                    </div>
                `;
                plList.appendChild(div);
            });
        } else {
            plEmpty.style.display = 'flex';
        }

        // Downloads
        const dlList = $('downloads-list');
        const dlEmpty = $('downloads-empty');
        dlList.innerHTML = '';
        
        if (state.downloads.length) {
            dlEmpty.style.display = 'none';
            state.downloads.forEach((t, i) => {
                const div = document.createElement('div');
                div.className = 'track';
                div.innerHTML = `
                    <img class="track-cover" src="${t.cover}" alt="">
                    <div class="track-info">
                        <div class="track-name">${t.title}</div>
                        <div class="track-artist">${t.artist}</div>
                    </div>
                    <button class="track-btn play"><i class="fas fa-play"></i></button>
                `;
                div.onclick = () => playQueue(state.downloads, i);
                dlList.appendChild(div);
            });
        } else {
            dlEmpty.style.display = 'flex';
        }
    }

    // ============================================
    // HELPERS
    // ============================================
    function getCover(cover) {
        if (!cover) return 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"%3E%3Crect fill="%23222" width="100" height="100"/%3E%3Ctext x="50" y="55" text-anchor="middle" fill="%23666" font-size="24"%3E♪%3C/text%3E%3C/svg%3E';
        return 'https://resources.tidal.com/images/' + cover.replace(/-/g, '/') + '/320x320.jpg';
    }

    function formatTime(sec) {
        if (!isFinite(sec)) return '0:00';
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60).toString().padStart(2, '0');
        return m + ':' + s;
    }

    function shuffleArray(arr) {
        const a = [...arr];
        for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
    }

})();
