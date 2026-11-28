// 上游移植分支专用：可自定义快捷键
import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8976;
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
  page.on('dialog', (d) => d.accept().catch(() => {}));

  const doc = (p) => p.evaluate(() => document.querySelector('.cm-content').textContent);
  const guideOpen = (p) => p.evaluate(() => !!document.getElementById('onboardingOverlay'));

  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=sc-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => { document.getElementById('onboardingOverlay')?.remove(); localStorage.removeItem('md-editor-shortcuts'); });
  await page.reload();
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(400);

  console.log('== 1. 默认 Ctrl+B / Ctrl+I ==');
  await page.evaluate(() => document.querySelector('.cm-content').focus());
  await page.keyboard.press('Control+A');
  await page.keyboard.type('粗体');
  await page.keyboard.press('Control+B');
  await page.waitForTimeout(250);
  console.log('  Ctrl+B →', JSON.stringify(await doc(page)));
  await page.keyboard.press('Control+I');
  await page.waitForTimeout(250);
  console.log('  Ctrl+I →', JSON.stringify(await doc(page)));

  console.log('\n== 2. 设置面板行 ==');
  await page.click('#btnShortcuts');
  await page.waitForTimeout(300);
  console.log('  ' + (await page.evaluate(() => [...document.querySelectorAll('.shortcut-row')].map((r) => `${r.dataset.action}:${r.querySelector('.shortcut-key').textContent}`).join(' | '))));
  await page.screenshot({ path: 'sc-modal.png', clip: { x: 420, y: 220, width: 560, height: 420 } });

  console.log('\n== 3. 改绑加粗为 Ctrl+Alt+B ==');
  await page.click('.shortcut-row[data-action="bold"] .shortcut-key');
  await page.waitForTimeout(150);
  await page.keyboard.press('Control+Alt+KeyB');
  await page.waitForTimeout(250);
  console.log('  面板显示:', await page.evaluate(() => document.querySelector('.shortcut-row[data-action="bold"] .shortcut-key').textContent));
  console.log('  存储:', await page.evaluate(() => localStorage.getItem('md-editor-shortcuts')));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  await page.evaluate(() => document.querySelector('.cm-content').focus());
  await page.keyboard.press('Control+A');
  await page.keyboard.type('测试');
  await page.keyboard.press('Control+B');
  await page.waitForTimeout(250);
  console.log('  旧 Ctrl+B 不再加粗:', JSON.stringify(await doc(page)));
  await page.keyboard.press('Control+Alt+KeyB');
  await page.waitForTimeout(250);
  console.log('  新 Ctrl+Alt+B 生效:', JSON.stringify(await doc(page)));

  console.log('\n== 4. Ctrl+Shift+E 切视图 ==');
  const mode = (p) => p.evaluate(() => document.getElementById('editorMain').dataset.mode);
  console.log('  起点', await mode(page));
  await page.keyboard.press('Control+Shift+KeyE');
  await page.waitForTimeout(300);
  console.log('  一次后', await mode(page));
  await page.keyboard.press('Control+Shift+KeyE');
  await page.waitForTimeout(300);
  console.log('  两次后', await mode(page));

  console.log('\n== 5. Ctrl+Shift+/ 开合使用说明 ==');
  await page.keyboard.press('Control+Shift+Slash');
  await page.waitForTimeout(350);
  console.log('  打开:', await guideOpen(page));
  await page.keyboard.press('Control+Shift+Slash');
  await page.waitForTimeout(350);
  console.log('  关闭:', !(await guideOpen(page)));

  console.log('\n== 6. 正文里敲 ? 不被劫持 ==');
  await page.click('.view-btn[data-mode="edit"]'); // 回纯编辑再点编辑器
  await page.waitForTimeout(300);
await page.mouse.click(600, 300); // 用鼠标拿回编辑器焦点
  await page.waitForTimeout(200);
  console.log('  焦点:', await page.evaluate(() => document.activeElement?.className || document.activeElement?.tagName));
  await page.keyboard.press('Control+A');
  await page.keyboard.type('a/b c?d');
  await page.waitForTimeout(300);
  const typed = await doc(page);
  console.log('  内容:', JSON.stringify(typed), '| 含 a/b 与 c?d:', typed.includes('a/b') && typed.includes('c?d'), '| 说明未弹:', !(await guideOpen(page)));

  console.log('\n== 7. 恢复默认 ==');
  await page.click('#btnShortcuts');
  await page.waitForTimeout(250);
  await page.click('#shortcutReset');
  await page.waitForTimeout(250);
  console.log('  加粗行:', await page.evaluate(() => document.querySelector('.shortcut-row[data-action="bold"] .shortcut-key').textContent));
  console.log('ERRORS', errors.length ? errors : 'none');
  await browser.close();
  server.close();
})();