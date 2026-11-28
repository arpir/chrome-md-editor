import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const ROOT = 'dist';
const PORT = 8934;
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

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=layout-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-content');
  const close = page.locator('[data-action="close-empty"]');
  if (await close.count()) { await close.first().click(); await page.waitForTimeout(300); }

  // 1. 布局检查
  console.log('layout:', JSON.stringify(await page.evaluate(() => {
    const rect = (id) => { const el = document.getElementById(id); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
    const oldHeader = document.querySelector('header.toolbar');
    const topbar = document.querySelector('.statusbar-top');
    const center = document.querySelector('.statusbar-center');
    const cr = center?.getBoundingClientRect();
    const vr = document.getElementById('viewport')?.getBoundingClientRect() || { width: window.innerWidth };
    return {
      oldToolbarGone: !oldHeader,
      topbarY: rect('statusbar')?.y,
      btnOpenInTopbar: topbar?.contains(document.getElementById('btnOpen')),
      btnBoldInTopbar: topbar?.contains(document.getElementById('btnBold')),
      centerApproxMid: cr ? Math.abs((cr.x + cr.width / 2) - vr.width / 2) < 60 : null,
      viewSplitInSidebar: document.getElementById('fileSidebar')?.contains(document.getElementById('btnViewSplit')),
      toggleInSidebar: document.getElementById('fileSidebar')?.contains(document.getElementById('btnViewToggle')),
      translateInSidebar: document.getElementById('fileSidebar')?.contains(document.getElementById('btnTranslate')),
      themeInSidebar: document.getElementById('fileSidebar')?.contains(document.getElementById('btnTheme')),
      openFolderGone: !document.getElementById('btnOpenFolder'),
      helpInTopbar: topbar?.contains(document.getElementById('btnHelp')),
      shortcutsInTopbar: topbar?.contains(document.getElementById('btnShortcuts')),
      noBottomFooter: !document.querySelector('footer.toolbar-bottom'),
      sidebarBtnsVisible: ['btnViewSplit','btnViewToggle','btnTranslate','btnTranslateSettings','btnTheme'].every((id) => { const r = document.getElementById(id).getBoundingClientRect(); return r.width > 0 && r.height > 0; }),
    };
  })));

  // 2. 视图切换仍工作（按钮在侧边栏）
  await page.click('#btnViewToggle');
  await page.waitForTimeout(300);
  const m1 = await page.getAttribute('#editorMain', 'data-mode');
  await page.click('#btnViewSplit');
  await page.waitForTimeout(300);
  const m2 = await page.getAttribute('#editorMain', 'data-mode');
  console.log('view toggle:', m1, '| split:', m2);

  // 3. 主题切换
  const before = await page.getAttribute('html', 'data-theme');
  await page.click('#btnTheme');
  await page.waitForTimeout(200);
  console.log('theme switch:', before, '->', await page.getAttribute('html', 'data-theme'));
  await page.click('#btnTheme');

  // 4. 默认快捷键 Ctrl+B 生效
  await page.click('#editorContainer .cm-content');
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText('hello');
  await page.keyboard.press('Home');
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.up('Shift');
  await page.keyboard.press('Control+b');
  await page.waitForTimeout(300);
  console.log('ctrl+b result:', JSON.stringify(await page.evaluate(() => document.querySelector('.cm-content').textContent.slice(0, 12))));

  // 5. 快捷键弹窗：改 Ctrl+B -> Ctrl+Alt+B
  await page.click('#btnShortcuts');
  await page.waitForTimeout(300);
  console.log('modal visible:', await page.isVisible('#shortcutModal'));
  await page.click('.shortcut-row[data-action="bold"] .shortcut-key');
  await page.keyboard.press('Control+Alt+B');
  await page.waitForTimeout(300);
  const newKey = await page.textContent('.shortcut-row[data-action="bold"] .shortcut-key');
  console.log('bold rebound to:', newKey);
  await page.click('#shortcutClose');

  // 旧 Ctrl+B 不再触发，新组合触发
  await page.click('#editorContainer .cm-content');
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText('world');
  await page.keyboard.press('Home');
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.up('Shift');
  await page.keyboard.press('Control+b');
  await page.waitForTimeout(200);
  const afterOld = await page.evaluate(() => document.querySelector('.cm-content').textContent.slice(0, 8));
  await page.keyboard.press('Control+Alt+B');
  await page.waitForTimeout(200);
  const afterNew = await page.evaluate(() => document.querySelector('.cm-content').textContent.slice(0, 10));
  console.log('old ctrl+b:', JSON.stringify(afterOld), '| new ctrl+alt+b:', JSON.stringify(afterNew));

  // 6. 刷新后绑定持久化
  await page.reload();
  await page.waitForSelector('#editorContainer .cm-content');
  await page.click('#btnShortcuts');
  await page.waitForTimeout(300);
  console.log('persisted bold key after reload:', await page.textContent('.shortcut-row[data-action="bold"] .shortcut-key'));
  await page.click('#shortcutReset');
  console.log('after reset:', await page.textContent('.shortcut-row[data-action="bold"] .shortcut-key'));
  await page.click('#shortcutClose');

  await page.screenshot({ path: path.join(process.cwd(), 'layout-new.png') });
  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
  server.close();
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
