import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8938;
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/src/editor.html';
  const file = path.join(process.cwd(), 'dist', p);
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('nf'); }
    const ext = path.extname(file);
    const type = ext === '.js' ? 'text/javascript' : ext === '.css' ? 'text/css' : ext === '.html' ? 'text/html' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
    res.end(buf);
  });
});

const para = (n) => Array.from({ length: n }, (_, i) => `填充段落 ${i + 1}，用于制造可滚动内容。`).join('\n\n');
const MD = ['# 第一章', '', para(15), '', '## 1.1 小节', '', para(15), '', '# 第二章', '', para(15)].join('\n');

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=v3-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-content');
  const close = page.locator('[data-action="close-empty"]');
  if (await close.count()) { await close.first().click(); await page.waitForTimeout(300); }

  // 1. 状态栏在底部
  console.log('statusbar:', JSON.stringify(await page.evaluate(() => {
    const bar = document.getElementById('statusbar');
    const r = bar.getBoundingClientRect();
    const center = document.querySelector('.statusbar-center').getBoundingClientRect();
    return {
      isFooter: bar.tagName === 'FOOTER',
      atBottom: Math.abs(r.bottom - window.innerHeight) < 2,
      centerMidOffset: Math.abs((center.x + center.width / 2) - window.innerWidth / 2),
    };
  })));

  // 2. 反馈按钮为 GitHub 图标
  console.log('feedback:', JSON.stringify(await page.evaluate(() => {
    const link = document.querySelector('.feedback-link');
    return {
      exists: !!link,
      hasSvg: !!link?.querySelector('svg path[fill-rule]'),
      text: link?.textContent.trim(),
      title: link?.title,
    };
  })));

  // 3. 侧边栏标题「文件」已移除
  console.log('sidebar title:', JSON.stringify(await page.evaluate(() => {
    const t = document.querySelector('.sidebar-title');
    const vis = [...document.querySelectorAll('.sidebar-header *')].some((el) => el.textContent.trim() === '文件' && el.getBoundingClientRect().width > 0);
    return { titleHidden: !t || getComputedStyle(t).display === 'none', anyVisibleFileText: vis };
  })));

  // 4. TOC hover 展开
  await page.click('#editorContainer .cm-content');
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Delete');
  await page.keyboard.insertText(MD);
  await page.waitForTimeout(1200);
  for (let i = 0; i < 4; i++) {
    if ((await page.getAttribute('#editorMain', 'data-mode')) === 'preview') break;
    await page.click('#btnViewToggle');
    await page.waitForTimeout(300);
  }
  const navState = await page.evaluate(() => {
    const nav = document.getElementById('articleNav');
    return { hidden: nav.hidden, width: Math.round(nav.getBoundingClientRect().width) };
  });
  console.log('nav collapsed:', JSON.stringify(navState));

  await page.hover('#articleNav');
  await page.waitForTimeout(500);
  const hoverState = await page.evaluate(() => {
    const nav = document.getElementById('articleNav');
    const r = nav.getBoundingClientRect();
    return { width: Math.round(r.width), linksVisible: nav.querySelector('.toc-link')?.getBoundingClientRect().width > 0, opacity: getComputedStyle(nav.querySelector('.toc-list')).opacity };
  });
  console.log('nav on hover:', JSON.stringify(hoverState));

  // hover 展开后点击跳转仍可用
  await page.click('#articleNav .toc-link >> nth=2');
  await page.waitForTimeout(900);
  console.log('click after hover scroll:', JSON.stringify(await page.evaluate(() => {
    const pc = document.getElementById('previewContainer');
    const a = document.querySelector('#articleNav li.active > .toc-row > .toc-link');
    return { top: Math.round(pc.scrollTop), active: a ? a.textContent : null };
  })));

  // 移开后收起
  await page.mouse.move(700, 400);
  await page.waitForTimeout(500);
  console.log('nav after leave:', JSON.stringify(await page.evaluate(() => {
    const nav = document.getElementById('articleNav');
    return { width: Math.round(nav.getBoundingClientRect().width) };
  })));

  await page.hover('#articleNav');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(process.cwd(), 'v3-hover-nav.png') });
  await page.mouse.move(700, 400);
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(process.cwd(), 'v3-collapsed.png') });

  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
  server.close();
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
