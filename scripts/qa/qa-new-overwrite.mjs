import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8966;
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

const INIT = () => {
  window.showDirectoryPicker = async () => {
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle('a.md', { create: true });
    const w = await fh.createWritable();
    await w.write('# 原文\n');
    await w.close();
    window.__root = root;
    return root;
  };
  window.__readA = async () => {
    const fh = await window.__root.getFileHandle('a.md');
    return await (await fh.getFile()).text();
  };
};

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  page.on('pageerror', (e) => console.log('!! pageerror:', e.message));
  await page.addInitScript(INIT);
  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=nw-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(300);

  const box = await page.locator('#fileTree').boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height - 20);
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    [...document.querySelectorAll('.tree-item')].find((e) => e.textContent.includes('a.md'))?.click();
  });
  await page.waitForTimeout(600);
  console.log('打开后磁盘内容:', JSON.stringify(await page.evaluate(() => window.__readA())));

  console.log('\n== A. 编辑 a.md（自动保存应生效）==');
  await page.evaluate(() => document.querySelector('.cm-content').focus());
  await page.keyboard.type(' 追加');
  await page.waitForTimeout(1000);
  console.log('  磁盘:', JSON.stringify(await page.evaluate(() => window.__readA())));

  console.log('\n== B. 点「新建」后输入新内容 ==');
  await page.click('#btnNew');
  await page.waitForTimeout(300);
  console.log('  编辑器:', JSON.stringify(await page.evaluate(() => document.querySelector('.cm-content').textContent)));
  await page.keyboard.type('# 全新内容\n');
  await page.waitForTimeout(1500);
  const afterNew = await page.evaluate(() => window.__readA());
  console.log('  磁盘:', JSON.stringify(afterNew), afterNew.includes('全新内容') ? '→ 被覆盖（BUG）' : '→ 未被覆盖 ✓');

  console.log('\n== C. 打开示例文档（onboarding:load-example）==');
  await page.evaluate(() => {
    const fh = null;
    document.dispatchEvent(new CustomEvent('onboarding:load-example', { detail: { content: '# 示例文档\n\n示例正文\n' } }));
  });
  await page.waitForTimeout(1500);
  const afterExample = await page.evaluate(() => window.__readA());
  console.log('  磁盘:', JSON.stringify(afterExample), afterExample.includes('示例文档') ? '→ 被覆盖（BUG）' : '→ 未被覆盖 ✓');

  console.log('\n== D. 重新打开 a.md 后加载示例 ==');
  await page.evaluate(() => {
    [...document.querySelectorAll('.tree-item')].find((e) => e.textContent.includes('a.md'))?.click();
  });
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    document.dispatchEvent(new CustomEvent('onboarding:load-example', { detail: { content: '# 示例二\n' } }));
  });
  await page.waitForTimeout(1500);
  const afterReopenExample = await page.evaluate(() => window.__readA());
  console.log('  磁盘:', JSON.stringify(afterReopenExample), afterReopenExample.includes('示例二') ? '→ 被覆盖（BUG）' : '→ 未被覆盖 ✓');

  await browser.close();
  server.close();
})();