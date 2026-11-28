import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8963;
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

const guideOpen = (page) => page.evaluate(() => !!document.getElementById('onboardingOverlay'));
const title = (page) => page.evaluate(() => document.getElementById('onboardingOverlay')?.querySelector('.onboarding-title')?.textContent || '');

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push('console: ' + m.text()); });

  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=hp-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => { document.getElementById('onboardingOverlay')?.remove(); localStorage.removeItem('md-editor-shortcuts'); });
  await page.reload();
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(400);

  console.log('== 1. Ctrl+Shift+/ 打开使用说明，再按关闭 ==');
  console.log('  初始打开:', await guideOpen(page));
  await page.evaluate(() => document.activeElement?.blur?.());
  console.log('  焦点:', await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName));
  await page.keyboard.press('Control+Shift+Slash');
  await page.waitForTimeout(350);
  console.log('  按一次后:', await guideOpen(page), '标题:', JSON.stringify(await title(page)));
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.keyboard.press('Control+Shift+Slash');
  await page.waitForTimeout(350);
  console.log('  再按一次:', await guideOpen(page));

  console.log('\n== 1b. 焦点在正文里也能用（带 Ctrl，不与输入冲突）==');
  await page.evaluate(() => document.querySelector('.cm-content').focus());
  await page.keyboard.press('Control+Shift+Slash');
  await page.waitForTimeout(350);
  console.log('  说明面板已弹:', await guideOpen(page));
  await page.keyboard.press('Control+Shift+Slash');
  await page.waitForTimeout(350);
  console.log('  再按关闭:', !(await guideOpen(page)));

  console.log('\n== 2. 设置面板出现「使用说明」行 ==');
  await page.click('#btnShortcuts');
  await page.waitForTimeout(300);
  const rows = await page.evaluate(() => [...document.querySelectorAll('.shortcut-row')].map((r) => `${r.dataset.action}:${r.querySelector('.shortcut-label').textContent}:${r.querySelector('.shortcut-key').textContent}`));
  console.log('  ' + rows.join('\n  '));
  await page.screenshot({ path: 'hp-modal.png', clip: { x: 420, y: 200, width: 560, height: 420 } });

  console.log('\n== 3. 改绑为 Ctrl+Shift+H ==');
  await page.click('.shortcut-row[data-action="help"] .shortcut-key');
  await page.waitForTimeout(150);
  await page.keyboard.press('Control+Shift+KeyH');
  await page.waitForTimeout(250);
  console.log('  显示:', await page.evaluate(() => document.querySelector('.shortcut-row[data-action="help"] .shortcut-key').textContent));
  await page.click('#shortcutReset');
  await page.waitForTimeout(200);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  console.log('  恢复默认后:', await page.evaluate(() => document.querySelector('.shortcut-row[data-action="help"] .shortcut-key').textContent), 'modal hidden:', await page.evaluate(() => document.getElementById('shortcutModal').hidden));

  console.log('\n== 4. 正文里正常输入 / 和 ? ==');
  await page.evaluate(() => document.querySelector('.cm-content').focus());
  await page.keyboard.press('Control+A');
  await page.keyboard.type('a/b c?d');
  await page.waitForTimeout(300);
  const text = await page.evaluate(() => document.querySelector('.cm-content').textContent);
  console.log('  编辑器内容:', JSON.stringify(text), '包含 a/b:', text.includes('a/b'), '包含 c?d:', text.includes('c?d'));
  console.log('  说明面板未被敲问号误弹:', !(await guideOpen(page)));

  console.log('\n== 5. 预览 WYSIWYG 里敲 ? 同样正常 ==');
  await page.click('#btnViewSplit');
  await page.waitForTimeout(200);
  await page.click('#btnSwitchToPreview');
  await page.waitForTimeout(400);
  await page.mouse.click(700, 200);
  await page.waitForTimeout(200);
  await page.keyboard.type('测试?');
  await page.waitForTimeout(400);
  console.log('  说明面板未弹:', !(await guideOpen(page)), '预览正文含测试?:', await page.evaluate(() => document.getElementById('previewContainer').textContent.includes('测试?')));
  await page.click('#btnSwitchToEdit');
  await page.waitForTimeout(300);

  console.log('\n== 6. 改绑后旧组合失效 ==');
  await page.click('#btnShortcuts');
  await page.waitForTimeout(200);
  await page.click('.shortcut-row[data-action="help"] .shortcut-key');
  await page.waitForTimeout(150);
  await page.keyboard.press('Control+Alt+KeyH');
  await page.waitForTimeout(250);
  await page.keyboard.press('Escape'); // 关设置面板
  await page.waitForTimeout(250);
  await page.keyboard.press('Control+Shift+Slash');
  await page.waitForTimeout(300);
  console.log('  Ctrl+Shift+/ 已不再触发说明:', !(await guideOpen(page)));
  await page.keyboard.press('Control+Alt+KeyH');
  await page.waitForTimeout(350);
  console.log('  Ctrl+Alt+H 触发说明:', await guideOpen(page));

  console.log('ERRORS', errors.length ? errors : 'none');
  await browser.close();
  server.close();
})();