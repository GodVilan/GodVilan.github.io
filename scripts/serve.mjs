// serve.mjs — zero-dependency static server for dist/, mimicking Vercel's cleanUrls + trailingSlash:false.
//   /work/scholium       -> dist/work/scholium.html
//   /work/scholium.html  -> 308 to /work/scholium
//   /work/               -> 308 to /work
//   anything missing     -> dist/404.html with status 404
// Applies the headers from vercel.json (CSP etc.) so local behaviour matches production, and
// gzips text responses the way Vercel compresses them (so Lighthouse runs locally measure that).
// Listens on all interfaces so a phone on the same Wi-Fi can open it. PORT env overrides 4173.
// There is no /api here (Vercel runs api/ask.mjs), so Sri's status check gets the 404 page and
// Sri stays hidden. `--ask-status=open` (or closed) stubs only that check, GET /api/ask -> {"open":
// true|false}, to see the dock and auto-open locally; a POST still gets the 404 page. No model, no
// Redis, no network: it never calls api/ask.mjs.

import { createServer } from 'node:http';
import { createGzip } from 'node:zlib';
import { readFileSync, existsSync, statSync, createReadStream } from 'node:fs';
import { join, dirname, extname, normalize, sep } from 'node:path';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const PORT = Number(process.env.PORT) || 4173;
const ASK_STATUS = (process.argv.find((a) => a.startsWith('--ask-status=')) ?? '').split('=')[1] || null;
if (ASK_STATUS && !['open', 'closed'].includes(ASK_STATUS)) { console.error('serve: --ask-status must be open or closed'); process.exit(1); }
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.avif': 'image/avif', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.vtt': 'text/vtt; charset=utf-8',
};

if (!existsSync(DIST)) { console.error('serve: dist/ not found. Run `npm run build` first.'); process.exit(1); }

// vercel.json "headers": source patterns like "/(.*)" or "/assets/fonts/(.*)".
const rules = (JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')).headers ?? []).map((r) => ({
  re: new RegExp('^' + r.source.split('(.*)').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$'),
  headers: r.headers,
}));
const headersFor = (path) => Object.fromEntries(rules.filter((r) => r.re.test(path)).flatMap((r) => r.headers.map((h) => [h.key, h.value])));

const isFile = (p) => existsSync(p) && statSync(p).isFile();
function find(urlPath) {
  const base = normalize(join(DIST, urlPath));
  if (base !== DIST && !base.startsWith(DIST + sep)) return null; // path traversal
  for (const c of [base, base + '.html', join(base, 'index.html')]) if (isFile(c)) return c;
  return null;
}

createServer((req, res) => {
  let path;
  try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end('Bad request'); return; }
  const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';

  const clean = path.length > 1 && path.endsWith('/') ? path.replace(/\/+$/, '')
    : path.endsWith('.html') ? path.replace(/(\/index)?\.html$/, '') || '/' : null;
  if (clean !== null && clean !== path) { res.writeHead(308, { Location: clean + query }).end(); log(308, path); return; }

  if (ASK_STATUS && path === '/api/ask' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60, s-maxage=60', ...headersFor(path) });
    res.end(JSON.stringify({ open: ASK_STATUS === 'open' }));
    log(200, `${path} (stub: ${ASK_STATUS})`);
    return;
  }
  let file = find(path);
  let status = 200;
  if (!file) { file = join(DIST, '404.html'); status = 404; if (!isFile(file)) { res.writeHead(404).end('Not found'); log(404, path); return; } }

  const type = TYPES[extname(file)] ?? 'application/octet-stream';
  const gzip = /^(text\/|application\/(json|xml)|image\/svg)/.test(type) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-cache', ...(gzip ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : {}), ...headersFor(path) });
  if (req.method === 'HEAD') res.end();
  else if (gzip) createReadStream(file).pipe(createGzip()).pipe(res);
  else createReadStream(file).pipe(res);
  log(status, path);
}).listen(PORT, '0.0.0.0', () => {
  console.log(`serve: dist/ on http://localhost:${PORT}${ASK_STATUS ? ` (GET /api/ask stubbed: ${ASK_STATUS})` : ''}`);
  for (const nets of Object.values(networkInterfaces())) {
    for (const n of nets ?? []) if (n.family === 'IPv4' && !n.internal) console.log(`       on your network: http://${n.address}:${PORT}`);
  }
});

function log(status, path) { console.log(`  ${status} ${path}`); }
