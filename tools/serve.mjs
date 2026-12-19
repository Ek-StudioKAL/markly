// Static dev server for the browser host: serves the repo root (so /dist-web/index.html and /samples/…
// work) and answers "?__list" and "?__git" through dev-list.mjs. Shared by tools/interact.mjs.
//   npm run build && npm run serve [port]      -> http://127.0.0.1:<port>/dist-web/index.html?file=/samples/showcase.md
import { fileURLToPath } from 'node:url';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { maybeServeList, maybeServeGit } from './dev-list.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.md': 'text/markdown', '.woff2': 'font/woff2' };

/** An http.Server for `root`; the caller decides where it listens. */
export function createDevServer(root = ROOT) {
  return http.createServer((q, r) => {
    if (maybeServeList(root, q, r) || maybeServeGit(root, q, r)) return;
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    const file = path.join(root, u);
    if (file !== root && !file.startsWith(root + path.sep)) { r.writeHead(403); return r.end(); } // stay inside the repo
    fs.readFile(file, (e, d) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': T[path.extname(u)] || 'application/octet-stream' }); r.end(d); });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2] ?? process.env.PORT ?? 8787);
  const s = createDevServer().listen(port, '127.0.0.1', () => {
    console.log(`http://127.0.0.1:${s.address().port}/dist-web/index.html?file=/samples/showcase.md`);
  });
}
