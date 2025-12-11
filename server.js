const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const https = require('https');
const http = require('http');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

const DOWNLOADS_DIR = path.join(__dirname, 'downloads');
if (!fs.existsSync(DOWNLOADS_DIR)) {
    fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
}

const downloadProgress = new Map();
const activeDownloads = new Map();

// APIs que funcionan mejor
const HIFI_BASES = [
    'https://hund.qqdl.site',
    'https://katze.qqdl.site',
    'https://lucida.to',
    'https://frankfurt.monochrome.tf'
];

function fetchJson(url, timeout = 20000) {
    return new Promise((resolve, reject) => {
        const protocol = url.startsWith('https') ? https : http;
        const req = protocol.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Accept': 'application/json'
            },
            timeout: timeout
        }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                return fetchJson(res.headers.location, timeout).then(resolve).catch(reject);
            }
            if (res.statusCode !== 200) {
                return reject(new Error('HTTP ' + res.statusCode));
            }
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try { resolve(JSON.parse(data)); }
                catch (e) { reject(new Error('Invalid JSON')); }
            });
        });
        req.on('error', reject);
        req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
    });
}

// Búsqueda de música
app.get('/api/music/search', async (req, res) => {
    const query = req.query.q;
    if (!query) return res.status(400).json({ error: 'Missing query' });

    for (const base of HIFI_BASES) {
        try {
            const data = await fetchJson(base + '/search/?s=' + encodeURIComponent(query));
            return res.json(data);
        } catch (e) { }
    }
    res.status(500).json({ error: 'Search failed' });
});

// Búsqueda de álbumes
app.get('/api/music/albums', async (req, res) => {
    const query = req.query.q;
    if (!query) return res.status(400).json({ error: 'Missing query' });

    for (const base of HIFI_BASES) {
        try {
            const data = await fetchJson(base + '/search/?al=' + encodeURIComponent(query));
            return res.json(data);
        } catch (e) { }
    }
    res.status(500).json({ error: 'Search failed' });
});

// Obtener álbum
app.get('/api/music/album/:id', async (req, res) => {
    const id = req.params.id;
    for (const base of HIFI_BASES) {
        try {
            const data = await fetchJson(base + '/album/?id=' + encodeURIComponent(id));
            return res.json(data);
        } catch (e) { }
    }
    res.status(500).json({ error: 'Album failed' });
});

// Obtener track para reproducir
app.get('/api/music/track/:id', async (req, res) => {
    const id = req.params.id;
    const quality = req.query.quality || 'LOSSLESS';
    
    for (const base of HIFI_BASES) {
        try {
            const data = await fetchJson(base + '/track/?id=' + encodeURIComponent(id) + '&quality=' + quality, 30000);
            return res.json(data);
        } catch (e) { }
    }
    res.status(500).json({ error: 'Track failed' });
});

// Health check
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok' });
});

// Descargar música
app.post('/api/music/download', async (req, res) => {
    const { trackUrl, songName, artistName, downloadId } = req.body;
    if (!trackUrl || !downloadId) return res.status(400).json({ error: 'Missing data' });

    const safeName = (artistName + ' - ' + songName).replace(/[^a-z0-9\s\-]/gi, '_').substring(0, 100);
    const filePath = path.join(DOWNLOADS_DIR, safeName + '.flac');

    downloadProgress.set(downloadId, { progress: 0, filePath: null, complete: false });

    try {
        await downloadFile(trackUrl, filePath, downloadId);
        downloadProgress.set(downloadId, { progress: 100, filePath: filePath, complete: true });
        res.json({ success: true, filePath: filePath });
    } catch (error) {
        downloadProgress.delete(downloadId);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/music/download/progress/:id', (req, res) => {
    const progress = downloadProgress.get(req.params.id);
    res.json(progress || { progress: 0, complete: false });
});

app.post('/api/music/download/cancel', (req, res) => {
    const { downloadId } = req.body;
    if (activeDownloads.has(downloadId)) {
        activeDownloads.get(downloadId).request.destroy();
        activeDownloads.delete(downloadId);
    }
    downloadProgress.delete(downloadId);
    res.json({ success: true });
});

app.get('/api/music/serve/*', (req, res) => {
    const filePath = req.params[0];
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Not found' });
    const stat = fs.statSync(filePath);
    res.writeHead(200, { 'Content-Length': stat.size, 'Content-Type': 'audio/flac' });
    fs.createReadStream(filePath).pipe(res);
});

app.post('/api/music/delete', (req, res) => {
    const { filePath } = req.body;
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
    res.json({ success: true });
});

function downloadFile(url, destPath, downloadId) {
    return new Promise((resolve, reject) => {
        const file = fs.createWriteStream(destPath);
        const protocol = url.startsWith('https') ? https : http;
        const request = protocol.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (response) => {
            if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
                file.close();
                fs.unlinkSync(destPath);
                return downloadFile(response.headers.location, destPath, downloadId).then(resolve).catch(reject);
            }
            if (response.statusCode !== 200) {
                file.close();
                return reject(new Error('HTTP ' + response.statusCode));
            }
            const totalSize = parseInt(response.headers['content-length'], 10) || 0;
            let downloadedSize = 0;
            response.on('data', (chunk) => {
                downloadedSize += chunk.length;
                if (totalSize > 0) {
                    downloadProgress.set(downloadId, { progress: Math.round((downloadedSize / totalSize) * 100), filePath: destPath, complete: false });
                }
            });
            response.pipe(file);
            file.on('finish', () => { file.close(); activeDownloads.delete(downloadId); resolve(); });
            file.on('error', (err) => { file.close(); reject(err); });
        });
        request.on('error', reject);
        activeDownloads.set(downloadId, { request, file });
    });
}

app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
    console.log('');
    console.log('🎵 Music Server Ready - Port ' + PORT);
    console.log('');
});

// Health check para mantener el servidor activo
app.get('/health', (req, res) => {
    res.status(200).send('OK');
});

app.get('/ping', (req, res) => {
    res.status(200).send('pong');
});

// ============================================
// KEEP ALIVE SYSTEM
// ============================================
app.get('/health', (req, res) => res.status(200).send('OK'));
app.get('/ping', (req, res) => res.status(200).json({ status: 'alive', time: Date.now() }));

console.log('🟢 Keep-alive endpoints ready: /ping and /health');
