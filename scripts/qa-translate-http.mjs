// 上游移植分支专用：翻译 Base URL 的 http / 自定义主机入口
// 代理闸门本身由 tests/translate-proxy-security.test.js 在 VM 里跑真实 background.js 覆盖，
// 这里只验证前端：提示文案、保存局域网地址不被前端拦截、无 chrome 环境降级。
import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8977;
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
  page.on('console', (m) => { if (m.type() === 'error' && !/404|CORS|net::ERR_FAILED/.test(m.text())) errors.push('console: ' + m.text()); });

  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=th-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(300);

    await page.locator('#btnTranslateSettings').first().click();
  await page.waitForTimeout(300);
  await page.waitForTimeout(300);
  await page.click('#translateAdvanced summary').catch(() => {});
  await page.waitForTimeout(200);
  const hint = (await page.textContent('#translateAdvanced .modal-hint')).replace(/\s+/g, ' ').trim();
  console.log('== 1. 高级选项提示 ==');
  console.log('  ' + hint);

  console.log('\n== 2. One API 预设默认值 ==');
  await page.selectOption('#translatePreset', 'oneapi');
  await page.waitForTimeout(250);
  console.log('  baseUrl 输入框:', await page.inputValue('#translateBaseUrl'));
  console.log('  说明:', (await page.textContent('#translatePresetNote')).replace(/\s+/g, ' ').trim());

  console.log('\n== 3. 保存局域网 http 地址（无 chrome.permissions 时应照常保存）==');
  await page.fill('#translateBaseUrl', 'http://192.168.5.40:3425/v1');
  await page.fill('#translateApiKey', 'sk-lan');
  await page.click('#translateSettingsSave');
  await page.waitForTimeout(500);
  const saved = await page.evaluate(() => {
    const raw = localStorage.getItem('md-translate-settings');
    const cfg = raw ? JSON.parse(raw) : null;
    return { hidden: document.getElementById('translateSettingsModal').hidden, baseUrl: cfg?.baseUrl, hasChromePerms: typeof chrome !== 'undefined' && !!chrome?.permissions?.request };
  });
  console.log('  ' + JSON.stringify(saved));

  console.log('\nERRORS', errors.length ? errors : 'none');
  await browser.close();
  server.close();
})();