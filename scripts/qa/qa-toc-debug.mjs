import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const ROOT = 'dist';
const PORT = 8933;
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/src/editor.html';
  const file = path.join(process.cwd(), ROOT, p);
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('nf'); }
    const ext = path.extname(file);
    const type = ext === '.js' ? 'text/javascript' : ext === '.css' ? 'text/css' : ext === '.html' ? 'text/html' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
    res.end(buf);
  });
});

// 每个标题后跟足够多的段落，保证可滚动
const para = (n) => Array.from({ length: n }, (_, i) => `这是第 ${i + 1} 段填充文字，用来撑高页面便于测试滚动同步。`).join('\n\n');
const MD = [
  '# 第一章 概述', '', para(18), '',
  '## 1.1 小节甲', '', para(18), '',
  '### 1.1.1 深层', '', para(18), '',
  '## 1.2 小节乙', '', para(18), '',
  '# 第二章 细节', '', para(18), '',
  '## 2.1 带 <script>alert(1)</script>标签的标题', '', para(18),
].join('\n');

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=dbg2-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-content');
  const close = page.locator('[data-action="close-empty"]');
  if (await close.count()) { await close.first().click(); await page.waitForTimeout(300); }
  await page.click('#editorContainer .cm-content');
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Delete');
  await page.keyboard.insertText(MD);
  await page.waitForTimeout(1500);
  for (let i = 0; i < 4; i++) {
    if ((await page.getAttribute('#editorMain', 'data-mode')) === 'preview') break;
    await page.click('#btnViewToggle');
    await page.waitForTimeout(350);
  }

  const activeText = () => page.evaluate(() => {
    const a = document.querySelector('#articleNav li.active > .toc-row > .toc-link');
    return a ? a.textContent : null;
  });
  const scrollInfo = () => page.evaluate(() => {
    const pc = document.getElementById('previewContainer');
    return { top: Math.round(pc.scrollTop), max: pc.scrollHeight - pc.clientHeight };
  });

  await page.evaluate(() => { document.getElementById('previewContainer').scrollTop = 0; });
  await page.waitForTimeout(500);
  console.log('at top -> active:', await activeText());

  // 点击 "1.2 小节乙"（索引 3）
  await page.click('#articleNav .toc-link >> nth=3');
  await page.waitForTimeout(1200);
  console.log('clicked 1.2 -> scroll:', JSON.stringify(await scrollInfo()), '| active:', await activeText());

  // 点击最后一项
  await page.click('#articleNav .toc-link >> nth=5');
  await page.waitForTimeout(1200);
  console.log('clicked 2.1 -> scroll:', JSON.stringify(await scrollInfo()), '| active:', await activeText());

  // 滚到最底（atBottom 分支）
  await page.evaluate(() => { const pc = document.getElementById('previewContainer'); pc.scrollTop = pc.scrollHeight; });
  await page.waitForTimeout(600);
  console.log('at bottom -> active:', await activeText());

  // active-path：父级链是否标记
  console.log('active-path check:', JSON.stringify(await page.evaluate(() => {
    const act = document.querySelector('#articleNav li.active');
    const path = [...document.querySelectorAll('#articleNav li.active-path')].map((li) => li.querySelector('.toc-link').textContent);
    return { active: act ? act.querySelector('.toc-link').textContent : null, path };
  })));

  await page.screenshot({ path: path.join(process.cwd(), 'toc-preview.png') });
  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
  server.close();
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
