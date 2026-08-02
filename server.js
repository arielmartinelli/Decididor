/**
 * Servidor estático de DESARROLLO para Decididor.
 * En producción el sitio lo sirve Vercel (ver vercel.json); este archivo
 * solo existe para levantar el proyecto local sin dependencias.
 *
 *   node server.js            -> http://localhost:3000
 *   PORT=8080 node server.js  -> http://localhost:8080
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = path.resolve(__dirname);

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.txt': 'text/plain; charset=utf-8'
};

// Cabeceras equivalentes a las de vercel.json, para que el entorno local
// se comporte igual que producción (sobre todo la CSP).
const SECURITY_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com",
        "img-src 'self' data:",
        "connect-src 'self'",
        "worker-src 'self'",
        "base-uri 'self'",
        "form-action 'self'",
        "object-src 'none'"
    ].join('; ')
};

function send(res, status, body, headers = {}) {
    res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
    res.end(body);
}

const server = http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        send(res, 405, 'Método no permitido', {
            'Content-Type': 'text/plain; charset=utf-8',
            'Allow': 'GET, HEAD'
        });
        return;
    }

    let pathname;
    try {
        // Decodificar antes de resolver: si no, los nombres con espacios o
        // acentos dan 404 y los %2e%2e no se normalizarían nunca.
        pathname = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);
    } catch (_) {
        send(res, 400, '400 Petición inválida', { 'Content-Type': 'text/plain; charset=utf-8' });
        return;
    }

    if (pathname.endsWith('/')) pathname += 'index.html';

    const filePath = path.resolve(ROOT, '.' + path.sep + pathname);

    // Comparar contra ROOT + separador: "startsWith(ROOT)" a secas dejaría
    // pasar un directorio hermano como "Decididor-backup".
    if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
        send(res, 403, '403 Prohibido', { 'Content-Type': 'text/plain; charset=utf-8' });
        return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    // Los HTML y el service worker no se cachean en desarrollo.
    const cacheControl = (ext === '.html' || path.basename(filePath) === 'sw.js')
        ? 'no-cache'
        : 'public, max-age=0, must-revalidate';

    fs.readFile(filePath, (err, content) => {
        if (err) {
            if (err.code === 'ENOENT' || err.code === 'EISDIR') {
                send(res, 404, '<h1>404 No encontrado</h1><p>El recurso solicitado no existe.</p>', {
                    'Content-Type': 'text/html; charset=utf-8'
                });
            } else {
                console.error('[Decididor]', err);
                send(res, 500, '500 Error interno', { 'Content-Type': 'text/plain; charset=utf-8' });
            }
            return;
        }

        res.writeHead(200, {
            ...SECURITY_HEADERS,
            'Content-Type': contentType,
            'Content-Length': content.length,
            'Cache-Control': cacheControl
        });
        res.end(req.method === 'HEAD' ? undefined : content);
    });
});

server.listen(PORT, HOST, () => {
    console.log('\n======================================================');
    console.log('🚀 Decididor listo (modo desarrollo)');
    console.log(`🌐 http://${HOST}:${PORT}`);
    console.log('======================================================\n');
});
