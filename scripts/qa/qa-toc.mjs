import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const ROOT = process.argv[2] || 'dist';
const PORT = 8931;

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/src/editor.html';
  const file = path.join(process.cwd(), ROOT, p);
  if (!file.startsWith(path.join(process.cwd(), ROOT))) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('not found ' + p); }
    const ext = path.extname(file);
    const type = ext === '.js' ? 'text/javascript' : ext === '.css' ? 'text/css' : ext === '.html' ? 'text/html' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
    res.end(buf);
  });
});

const MD = [
  '# 第一章',
  '',
  '引言段落。'.repeat(40),
  '',
  '## 1.1 小节甲',
  '',
  '内容 A。'.repeat(60),
  '',
  '### 1.1.1 深层',
  '',
  '内容 B。'.repeat(60),
  '',
  '## 1.2 小节乙',
  '',
  '内容 C。'.repeat(60),
  '',
  '# 第二章',
  '',
  '内容 D。'.repeat(60),
  '',
  '## 2.1 带 <script>alert(1)</script>标签的标题',
  '',
  '内容 E。'.repeat(60),
].join('\n');

const log = (...a) => console.log(...a);

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=test-toc-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-content');

  // 关闭新用户引导
  const close = page.locator('[data-action="close-empty"], .onboarding-primary');
  if (await close.count()) { await close.first().click().catch(() => {}); await page.waitForTimeout(300); }
  log('onboarding gone:', (await page.locator('.onboarding-overlay').count()) === 0);

  // 清空默认欢迎内容后写入测试文档
  await page.click('#editorContainer .cm-content');
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Delete');
  await page.keyboard.insertText(MD);
  await page.waitForTimeout(1500);
  log('doc chars:', await page.evaluate(() => document.querySelector('.cm-content').textContent.length));

  // 用视图切换按钮走到纯预览（最多点 4 次）
  for (let i = 0; i < 4; i++) {
    const mode = await page.getAttribute('#editorMain', 'data-mode');
    if (mode === 'preview') break;
    await page.click('#btnViewToggle');
    await page.waitForTimeout(350);
  }
  const mode = await page.getAttribute('#editorMain', 'data-mode');
  log('mode:', mode);

  const navInfo = await page.evaluate(() => {
    const nav = document.getElementById('articleNav');
    const links = [...nav.querySelectorAll('.toc-link')];
    const r = nav.getBoundingClientRect();
    const cr = document.getElementById('previewContainer').getBoundingClientRect();
    return {
      hidden: nav.hidden,
      navWidth: Math.round(r.width),
      navRightOfContainer: Math.round(r.x) >= Math.round(cr.right) - 2,
      count: links.length,
      labels: links.map((a) => a.textContent),
      levels: links.map((a) => a.closest('.toc-row').dataset.level),
      injectedNodes: nav.querySelectorAll('script,img').length,
      previewScripts: document.querySelectorAll('#previewContainer script').length,
    };
  });
  log('nav:', JSON.stringify(navInfo));

  // 点击导航第 5 项应滚动正文
  const before = await page.evaluate(() => document.getElementById('previewContainer').scrollTop);
  await page.click('#articleNav .toc-link >> nth=4');
  await page.waitForTimeout(1000);
  const after = await page.evaluate(() => document.getElementById('previewContainer').scrollTop);
  const active = await page.evaluate(() => {
    const a = document.querySelector('#articleNav li.active > .toc-row > .toc-link');
    return a ? a.textContent : null;
  });
  log('click nav#5 scroll:', before, '->', after, '| active:', active);

  // 滚动回顶部，active 应跟随
  await page.evaluate(() => { document.getElementById('previewContainer').scrollTop = 0; });
  await page.waitForTimeout(500);
  log('active at top:', await page.evaluate(() => {
    const a = document.querySelector('#articleNav li.active > .toc-row > .toc-link');
    return a ? a.textContent : null;
  }));

  await page.screenshot({ path: path.join(process.cwd(), 'toc-preview.png') });

  // 分屏模式下导航应隐藏
  await page.click('#btnViewSplit');
  await page.waitForTimeout(500);
  log('split nav:', JSON.stringify(await page.evaluate(() => {
    const nav = document.getElementById('articleNav');
    return { hidden: nav.hidden, width: Math.round(nav.getBoundingClientRect().width) };
  })));

  log('errors:', errors.length ? errors : 'none');
  await browser.close();
  server.close();
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
