// 上游移植分支专用：文章导航（纯预览模式）
import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8975;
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

  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=nav-${Date.now()}`);
  await page.waitForSelector('#previewContainer h1');
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(300);

  const snap = (p) => p.evaluate(() => {
    const nav = document.getElementById('articleNav');
    const cs = getComputedStyle(nav);
    const list = nav.querySelector('.toc-list');
    const rows = [...nav.querySelectorAll('.toc-row')];
    return {
      mode: document.getElementById('editorMain').dataset.mode,
      navHidden: nav.hidden,
      transform: cs.transform,
      listOpacity: getComputedStyle(list).opacity,
      rows: rows.length,
      nums: rows.slice(0, 5).map((r) => r.querySelector('.toc-num')?.textContent),
      titles: rows.slice(0, 3).map((r) => r.querySelector('.toc-link')?.textContent?.slice(0, 10)),
      railOrTick: nav.querySelectorAll('.toc-rail, .toc-tick').length,
      navRight: Math.round(nav.getBoundingClientRect().right),
      active: nav.querySelector('.toc-row.active .toc-link')?.textContent?.slice(0, 12) || null,
    };
  });

  console.log('== 1. 分屏模式：导航应隐藏 ==');
  console.log(' ', JSON.stringify(await snap(page)));

  console.log('\n== 2. 切纯预览：导航出现（收起态）==');
  await page.click('.view-btn[data-mode="preview"]');
  await page.waitForTimeout(400);
  let s = await snap(page);
  console.log(' ', JSON.stringify(s));

  console.log('\n== 3. 悬停右边缘：展开 ==');
  await page.mouse.move(1394, 400);
  await page.waitForTimeout(500);
  s = await snap(page);
  console.log('  transform=' + s.transform, 'listOpacity=' + s.listOpacity, 'rows=' + s.rows, 'nums=' + JSON.stringify(s.nums));
  console.log('  rail/tick 残留=' + s.railOrTick + '（应为 0）', 'navRight=' + s.navRight, 'active=' + JSON.stringify(s.active));
  await page.screenshot({ path: 'nav-expanded.png' });

  console.log('\n== 4. 点目录项跳转 ==');
  const before = await page.evaluate(() => document.getElementById('previewContainer').scrollTop);
  await page.evaluate(() => {
    const link = [...document.querySelectorAll('#articleNav .toc-link')].find((a) => a.textContent.includes('语法') || a.textContent.includes('Markdown'));
    link?.click();
  });
  await page.waitForTimeout(700);
  const after = await page.evaluate(() => document.getElementById('previewContainer').scrollTop);
  console.log('  scrollTop', before, '→', after, after !== before ? '✓ 已跳转' : '（未变化）');

  console.log('\n== 5. 回分屏：导航重新隐藏 ==');
  await page.click('.view-btn[data-mode="split"]');
  await page.waitForTimeout(400);
  s = await snap(page);
  console.log('  navHidden=' + s.navHidden, 'mode=' + s.mode);

  console.log('\nERRORS', errors.length ? errors : 'none');
  await browser.close();
  server.close();
})();