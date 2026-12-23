const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { sendTestMail } = require('./mail.cjs');

const root = path.resolve(__dirname, '..');
const port = Number(process.env.PORT || 8000);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

http.createServer(async (request, response) => {
  const host = request.headers.host || '';
  if (!new RegExp('^(localhost|127\\.0\\.0\\.1):' + port + '$', 'i').test(host)) {
    response.writeHead(403).end(); return;
  }
  const url = new URL(request.url, 'http://' + host);
  if (url.pathname === '/api/mail/test' && request.method === 'POST') {
    if (request.headers.origin !== 'http://' + host || request.headers['content-type'] !== 'application/json') {
      response.writeHead(403).end(); return;
    }
    try {
      let body = '';
      for await (const chunk of request) {
        body += chunk;
        if (body.length > 8192) { response.writeHead(413).end(); return; }
      }
      const { config, password } = JSON.parse(body);
      if (typeof password !== 'string' || password.length > 1024) throw new Error('请填写有效的授权码。');
      await sendTestMail(config, password);
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true }));
    } catch (error) {
      response.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: error.message || '发送失败。' }));
    }
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405).end(); return; }
  const name = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
  if (!['index.html', 'app.js', 'styles.css', 'markdown-tools.js'].includes(name) && !/^assets\/[a-zA-Z0-9_./-]+$/.test(name)) {
    response.writeHead(404).end(); return;
  }
  const file = path.resolve(root, name);
  if (!file.startsWith(root + path.sep) || !types[path.extname(file)]) { response.writeHead(404).end(); return; }
  try {
    const contents = await fs.readFile(file);
    response.writeHead(200, { 'Content-Type': types[path.extname(file)] }).end(request.method === 'HEAD' ? undefined : contents);
  } catch { response.writeHead(404).end(); }
}).listen(port, '127.0.0.1', () => process.stdout.write('Imwriter: http://localhost:' + port + '\n'));
