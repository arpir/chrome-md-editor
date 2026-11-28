import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { chromium } from 'playwright';

const PORT = 8955;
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

const h = (buf) => crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);

const CLIPS = {
  左界: { x: 210, y: 300, width: 60, height: 300 },
  下界: { x: 250, y: 830, width: 700, height: 60 },
};

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=px-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });

  for (const mode of ['preview', 'split']) {
    await page.evaluate((m) => {
      document.getElementById('onboardingOverlay')?.remove();
      localStorage.setItem('md-editor-theme', 'light');
      localStorage.setItem('md-editor-view-mode', m);
    }, mode);
    await page.reload();
    await page.waitForSelector('#previewContainer h1');
    await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
    await page.waitForTimeout(400);

    console.log(`\n### ${mode} 模式（亮色）`);
    const shots = {};
    for (const [label, pos] of [['鼠标在正文', [700, 300]], ['鼠标在左界', [241, 400]], ['鼠标在状态栏', [600, 878]], ['鼠标在侧边栏', [120, 400]]]) {
      await page.mouse.move(pos[0], pos[1]);
      await page.waitForTimeout(220);
      const one = {};
      for (const [k, clip] of Object.entries(CLIPS)) one[k] = h(await page.screenshot({ clip }));
      shots[label] = one;
      console.log(`  ${label.padEnd(8)} 左界=${one['左界']} 下界=${one['下界']}`);
    }
    const base = shots['鼠标在正文'];
    for (const [label, one] of Object.entries(shots)) {
      if (label === '鼠标在正文') continue;
      const diff = Object.keys(CLIPS).filter((k) => one[k] !== base[k]);
      console.log(`  ${label} vs 正文: ${diff.length ? '有变化 → ' + diff.join(',') : '像素完全一致'}`);
    }
  }

  await browser.close();
  server.close();
})();