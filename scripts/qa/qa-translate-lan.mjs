import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8965;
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

  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=lan-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(300);

  console.log('== 1. 弹窗文案 ==');
  await page.click('#btnTranslateSettings');
  await page.waitForTimeout(250);
  await page.click('#translateAdvanced summary');
  await page.waitForTimeout(150);
  console.log('  hint:', (await page.textContent('#translateAdvanced .modal-hint')).replace(/\s+/g, ' ').trim());

  console.log('\n== 2. 填局域网 http Base URL 并保存 ==');
  await page.selectOption('#translatePreset', 'custom');
  await page.waitForTimeout(200);
  await page.fill('#translateBaseUrl', 'http://192.168.5.40:3425/v1');
  await page.fill('#translateApiKey', 'sk-lan-test');
  await page.click('#translateSettingsSave');
  await page.waitForTimeout(500);
  const saved = await page.evaluate(() => {
    const raw = localStorage.getItem('md-translate-settings');
    const cfg = raw ? JSON.parse(raw) : null;
    return {
      modalHidden: document.getElementById('translateSettingsModal').hidden,
      baseUrl: cfg?.baseUrl,
      presetId: cfg?.presetId,
      useCustomEndpoint: cfg?.useCustomEndpoint,
      toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent),
      hasChrome: typeof chrome !== 'undefined' && !!chrome?.permissions?.request,
    };
  });
  console.log(' ', JSON.stringify(saved, null, 1));

  console.log('\n== 3. 开启阅读翻译后请求走代理（dev 环境无 chrome，应给出可读错误而不是崩溃）==');
  await page.click('#btnTranslate');
  await page.waitForTimeout(1500);
  const status = await page.evaluate(() => ({
    translateStatus: document.getElementById('translateStatus')?.textContent || '',
    hidden: document.getElementById('translateStatus')?.hidden,
    active: document.getElementById('btnTranslate')?.getAttribute('aria-pressed'),
  }));
  console.log(' ', JSON.stringify(status));
  await page.screenshot({ path: 'lan-modal.png', clip: { x: 380, y: 120, width: 640, height: 660 } });

  console.log('\nERRORS', errors.length ? errors : 'none');
  await browser.close();
  server.close();
})();