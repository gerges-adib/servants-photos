const http = require('http');
const https = require('https');
const fs = require('fs');
const https = require('https');
const fs = require('fs');
const path = require('path');

const WEBHOOK = process.env.WEBHOOK_URL || '';
const PORT = process.env.PORT || 10000;
const MAX = 22 * 1024 * 1024;

function forward(body, cb) {
  function attempt(urlStr, method, payload, depth) {
    if (depth > 5) return cb({ status: 502, text: JSON.stringify({ ok: false, error: 'too many redirects' }) });
    const u = new URL(urlStr);
    const lib = u.protocol === 'http:' ? http : https;
    const opts = { hostname: u.hostname, path: u.pathname + u.search, method, headers: {} };
    if (payload) {
      opts.headers['Content-Type'] = 'text/plain;charset=utf-8';
      opts.headers['Content-Length'] = Buffer.byteLength(payload);
    }
    const req = lib.request(opts, (res) => {
      if ([301, 302, 303, 307, 308].indexOf(res.statusCode) > -1 && res.headers.location) {
        res.resume();
        return attempt(new URL(res.headers.location, urlStr).toString(), 'GET', null, depth + 1);
      }
      let out = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { out += d; });
      res.on('end', () => cb({ status: res.statusCode || 502, text: out }));
    });
    req.on('error', (e) => cb({ status: 502, text: JSON.stringify({ ok: false, error: 'upstream: ' + e.message }) }));
    if (payload) req.write(payload);
    req.end();
  }
  attempt(WEBHOOK, 'POST', body, 0);
}

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) {
    const file = path.join(__dirname, 'index.html');
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(500); return res.end('missing page'); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(buf);
    });
    return;
  }
  if (req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('ok');
  }
  if (req.method !== 'POST' || req.url.indexOf('/submit') !== 0) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('not found');
  }
  if (!WEBHOOK) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ ok: false, error: 'server not configured' }));
  }
  let size = 0;
  const chunks = [];
  req.on('data', (c) => {
    size += c.length;
    if (size > MAX) { req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => {
    if (size > MAX) {
      res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ ok: false, error: 'الصورة كبيرة' }));
    }
    const body = Buffer.concat(chunks).toString('utf8');
    forward(body, (r) => {
      res.writeHead(r.status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(r.text || JSON.stringify({ ok: false, error: 'empty upstream' }));
    });
  });
});

server.listen(PORT, () => console.log('listening on ' + PORT));
