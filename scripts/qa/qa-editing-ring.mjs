import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8957;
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
  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=ring-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => { document.getElementById('onboardingOverlay')?.remove(); localStorage.setItem('md-editor-theme', 'light'); localStorage.setItem('md-editor-view-mode', 'preview'); });
  await page.reload();
  await page.waitForSelector('#previewContainer h1');
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(400);

  await page.mouse.click(700, 400); // 进入 WYSIWYG 编辑态
  await page.waitForTimeout(350);
  const st = await page.evaluate(() => {
    const el = document.getElementById('previewContainer');
    const cs = getComputedStyle(el);
    return { editingClass: el.classList.contains('editing'), boxShadow: cs.boxShadow, borderRadius: cs.borderRadius, sidebarBg: getComputedStyle(document.getElementById('fileSidebar')).backgroundColor, statusBg: getComputedStyle(document.getElementById('statusbar')).backgroundColor };
  });
  console.log(JSON.stringify(st, null, 1));
  await page.screenshot({ path: 'ring-after-left.png', clip: { x: 210, y: 300, width: 60, height: 260 } });
  await page.screenshot({ path: 'ring-after-bottom.png', clip: { x: 250, y: 830, width: 700, height: 60 } });
  await browser.close();
  server.close();
})();
