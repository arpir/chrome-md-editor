import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8952;
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/src/editor.html';
  const file = path.join(process.cwd(), 'dist', p);
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('nf'); }
    res.writeHead(200, { 'Content-Type': (MIME[path.extname(file)] || 'application/octet-stream') + '; charset=utf-8' });
    res.end(buf);
  });
});

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push('console: ' + m.text()); });

  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=sb-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-content');
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(300);

  const out = await page.evaluate(() => {
    const right = document.querySelector('.statusbar-right');
    const help = document.getElementById('btnHelp');
    return {
      helpGone: !help,
      rightChildren: [...right.children].map((c) => c.id || c.className).join(','),
      shortcutsVisible: (() => { const e = document.getElementById('btnShortcuts'); const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; })(),
      feedbackVisible: (() => { const e = right.querySelector('.feedback-link'); const r = e && e.getBoundingClientRect(); return !!r && r.width > 0; })(),
      startDocHint: document.body.textContent.includes('随时点底部状态栏右侧'),
    };
  });
  console.log(JSON.stringify(out, null, 1));
  await page.screenshot({ path: 'sb-right.png', clip: { x: 1050, y: 845, width: 350, height: 55 } });
  console.log('ERRORS', errors.length ? errors : 'none');
  await browser.close();
  server.close();
})();