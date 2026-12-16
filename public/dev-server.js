import { createServer } from 'node:http';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { createReadStream, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const routeFiles = new Map([
  ['/', 'index.html'],
  ['/problems/1000', 'problem.html'],
  ['/submissions', 'submissions.html'],
  ['/ranklist', 'ranklist.html'],
  ['/admin', 'admin.html']
]);
const mimeTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.ico', 'image/x-icon'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.txt', 'text/plain; charset=utf-8']
]);

const port = Number(process.env.PORT || 5173);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be 1–65535');
const apiOrigin = new URL(process.env.API_ORIGIN || 'http://127.0.0.1:3000');

const server = createServer((request, response) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch {
    response.writeHead(400).end('Bad request');
    return;
  }
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    const transport = apiOrigin.protocol === 'https:' ? httpsRequest : httpRequest;
    const upstream = transport(new URL(`${request.url}`, apiOrigin), {
      method: request.method,
      headers: { ...request.headers, host: apiOrigin.host }
    }, (upstreamResponse) => {
      response.writeHead(upstreamResponse.statusCode || 502, upstreamResponse.headers);
      upstreamResponse.pipe(response);
    });
    upstream.on('error', () => {
      if (response.headersSent) return response.destroy();
      response.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ error: { code: 'API_UNAVAILABLE', message: 'Backend API is unavailable' } }));
    });
    request.pipe(upstream);
    return;
  }
  const mapped = routeFiles.get(pathname) || (/^\/problems\/\d{1,8}$/.test(pathname) ? 'problem.html' : null);
  const relative = mapped || pathname.replace(/^\/+/, '');
  const file = path.resolve(root, relative);
  if (file !== root && !file.startsWith(`${root}${path.sep}`)) {
    response.writeHead(404).end('Not found');
    return;
  }
  try {
    if (!statSync(file).isFile()) {
      response.writeHead(404).end('Not found');
      return;
    }
  } catch {
    response.writeHead(404).end('Not found');
    return;
  }
  response.setHeader('Content-Type', mimeTypes.get(path.extname(file)) || 'application/octet-stream');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.writeHead(200);
  createReadStream(file).pipe(response);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`OJ Mini frontend dev server listening on http://127.0.0.1:${port}/ (API proxy: ${apiOrigin.origin})`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => process.exit(0)));
}
