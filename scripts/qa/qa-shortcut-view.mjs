import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8958;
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

const mode = (page) => page.evaluate(() => document.getElementById('editorMain').dataset.mode);
const press = async (page, combo) => { await page.keyboard.press(combo); await page.waitForTimeout(180); };

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push('console: ' + m.text()); });

  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=ks-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => {
    document.getElementById('onboardingOverlay')?.remove();
    localStorage.setItem('md-editor-view-mode', 'split');
    localStorage.removeItem('md-editor-shortcuts');
  });
  await page.reload();
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(350);

  console.log('== 1. 默认 Ctrl+Shift+E ==');
  console.log('  起点', await mode(page));
  await press(page, 'Control+Shift+E'); console.log('  第一次 →', await mode(page));
  await press(page, 'Control+Shift+E'); console.log('  第二次 →', await mode(page));
  await press(page, 'Control+Shift+E'); console.log('  第三次 →', await mode(page));

  console.log('\n== 2. 设置面板行 ==');
  await page.click('#btnShortcuts');
  await page.waitForTimeout(250);
  const rows = await page.evaluate(() => [...document.querySelectorAll('.shortcut-row')].map((r) => ({
    action: r.dataset.action,
    label: r.querySelector('.shortcut-label').textContent,
    key: r.querySelector('.shortcut-key').textContent,
  })));
  console.log(JSON.stringify(rows));
  await page.screenshot({ path: 'ks-modal.png' });

  console.log('\n== 3. 改绑为 Ctrl+Alt+V ==');
  await page.click('.shortcut-row[data-action="toggleView"] .shortcut-key');
  await page.waitForTimeout(150);
  await press(page, 'Control+Alt+V');
  const after = await page.evaluate(() => ({
    shown: document.querySelector('.shortcut-row[data-action="toggleView"] .shortcut-key').textContent,
    stored: JSON.parse(localStorage.getItem('md-editor-shortcuts') || '{}'),
  }));
  console.log(JSON.stringify(after));
  const m0 = await mode(page);
  await press(page, 'Control+Shift+E');
  console.log('  旧组合 Ctrl+Shift+E:', m0, '→', await mode(page), m0 === (await mode(page)) ? '（已失效 ✓）' : '（仍在生效 ✗）');
  await press(page, 'Control+Alt+V');
  console.log('  新组合 Ctrl+Alt+V 生效 →', await mode(page));

  console.log('\n== 4. 清除绑定 ==');
  await page.click('.shortcut-row[data-action="toggleView"] .shortcut-clear');
  await page.waitForTimeout(200);
  const cleared = await page.evaluate(() => ({
    shown: document.querySelector('.shortcut-row[data-action="toggleView"] .shortcut-key').textContent,
    stored: JSON.parse(localStorage.getItem('md-editor-shortcuts') || '{}').toggleView,
  }));
  const mc = await mode(page);
  await press(page, 'Control+Alt+V');
  console.log(JSON.stringify(cleared), '按原组合后 mode:', mc, '→', await mode(page));

  console.log('\n== 5. 恢复默认 ==');
  await page.click('#shortcutReset');
  await page.waitForTimeout(200);
  const reset = await page.evaluate(() => ({
    shown: document.querySelector('.shortcut-row[data-action="toggleView"] .shortcut-key').textContent,
    stored: localStorage.getItem('md-editor-shortcuts'),
  }));
  console.log(JSON.stringify(reset));
  const mr = await mode(page);
  await press(page, 'Control+Shift+E');
  console.log('  Ctrl+Shift+E 再次生效:', mr, '→', await mode(page));

  console.log('\n== 6. 关闭路径 ==');
  console.log('  关闭按钮已移除:', await page.evaluate(() => !document.getElementById('shortcutClose')));
  await press(page, 'Escape');
  console.log('  Esc 后 modal hidden:', await page.evaluate(() => document.getElementById('shortcutModal').hidden));
  await page.click('#btnShortcuts');
  await page.waitForTimeout(200);
  await page.mouse.click(200, 200); // 点遮罩空白
  await page.waitForTimeout(200);
  console.log('  点遮罩后 modal hidden:', await page.evaluate(() => document.getElementById('shortcutModal').hidden));
  await page.click('#btnShortcuts');
  await page.waitForTimeout(200);
  await page.click('.shortcut-row[data-action="toggleView"] .shortcut-key'); // 进入录制
  await page.waitForTimeout(150);
  await press(page, 'Escape');
  const capState = await page.evaluate(() => ({
    hidden: document.getElementById('shortcutModal').hidden,
    capturing: !!document.querySelector('.shortcut-row.capturing'),
    key: document.querySelector('.shortcut-row[data-action="toggleView"] .shortcut-key').textContent,
  }));
  console.log('  录制中 Esc 只取消录制:', JSON.stringify(capState));
  await press(page, 'Escape');
  console.log('  再按 Esc 关闭:', await page.evaluate(() => document.getElementById('shortcutModal').hidden));

  console.log('\n== 7. 加粗/斜体未受影响 ==');
  await page.evaluate(() => { const e = document.getElementById('editorContainer'); e.click(); });
  await press(page, 'Control+B');
  await press(page, 'Control+I');
  console.log('  mode 仍为', await mode(page), '（格式化快捷键不改变视图）');

  console.log('ERRORS', errors.length ? errors : 'none');
  await browser.close();
  server.close();
})();