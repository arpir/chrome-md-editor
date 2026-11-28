// 上游移植分支专用：句柄保管与免弹窗恢复
// 用 OPFS 真实句柄（可结构化克隆、可存真 IndexedDB）+ 权限原型补丁，
// 完整跑通「保管 → 重启免弹窗恢复 → 过期后靠手势再授权」。
import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8974;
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
  const qa = {
    perm: sessionStorage.getItem('__qaPerm') || 'granted',
    pickerCalls: 0, requestCalls: 0, queryCalls: 0,
  };
  window.__qa = qa;
  qa.setPerm = (p) => { qa.perm = p; sessionStorage.setItem('__qaPerm', p); };

  for (const ctor of [window.FileSystemDirectoryHandle, window.FileSystemFileHandle]) {
    if (!ctor) continue;
    Object.defineProperty(ctor.prototype, 'queryPermission', {
      configurable: true, writable: true,
      value: async () => { qa.queryCalls++; return qa.perm; },
    });
    Object.defineProperty(ctor.prototype, 'requestPermission', {
      configurable: true, writable: true,
      value: async () => {
        qa.requestCalls++;
        if (qa.perm === 'prompt') { qa.perm = 'granted'; sessionStorage.setItem('__qaPerm', 'granted'); }
        return qa.perm;
      },
    });
  }

  window.showDirectoryPicker = async () => {
    qa.pickerCalls++;
    const root = await navigator.storage.getDirectory();
    try {
      await root.getFileHandle('a.md');
    } catch {
      const fh = await root.getFileHandle('a.md', { create: true });
      const w = await fh.createWritable();
      await w.write('# Hello 持久化\n');
      await w.close();
    }
    return root;
  };

  window.__store = () => new Promise((resolve) => {
    const req = indexedDB.open('md-editor-handles', 1);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('handles')) return resolve([]);
      const tx = db.transaction('handles', 'readonly');
      const all = tx.objectStore('handles').getAllKeys();
      all.onsuccess = () => resolve(all.result);
      all.onerror = () => resolve(null);
    };
    req.onerror = () => resolve(null);
  });
};

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const url = `http://127.0.0.1:${PORT}/src/editor.html?i=hp-${Date.now()}`;

  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('!! pageerror:', e.message));
  await page.addInitScript(INIT);
  await page.goto(url);
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(300);

  const state = (p) => p.evaluate(() => ({
    filename: document.getElementById('filename')?.textContent || '',
    text: (document.querySelector('.cm-content')?.textContent || '').slice(0, 18),
    tree: [...document.querySelectorAll('.tree-item-name')].map((e) => e.textContent),
    qa: { pickerCalls: window.__qa.pickerCalls, requestCalls: window.__qa.requestCalls, queryCalls: window.__qa.queryCalls, perm: window.__qa.perm },
    toast: [...document.querySelectorAll('.toast')].map((t) => t.textContent).join('|'),
  }));

  console.log('== 1. 打开文件夹 + 打开 a.md ==');
  await page.click('#btnOpenFolder');
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    [...document.querySelectorAll('.tree-item')].find((e) => e.textContent.includes('a.md'))?.click();
  });
  await page.waitForTimeout(700);
  let s = await state(page);
  console.log('  filename=' + JSON.stringify(s.filename) + ' 正文=' + JSON.stringify(s.text), 'store=' + JSON.stringify(await page.evaluate(() => window.__store())));

  console.log('\n== 2. 重载：已授权 → 零弹窗自动恢复 ==');
  await page.evaluate(() => { window.__qa.pickerCalls = 0; window.__qa.requestCalls = 0; window.__qa.queryCalls = 0; });
  await page.reload();
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(900);
  s = await state(page);
  console.log('  filename=' + JSON.stringify(s.filename), '正文=' + JSON.stringify(s.text), 'tree=' + JSON.stringify(s.tree));
  console.log('  pickerCalls=' + s.qa.pickerCalls + '（应 0） requestCalls=' + s.qa.requestCalls + '（应 0，一次弹窗都没有）', 'toast=' + s.toast);

  console.log('\n== 3. 权限过期（prompt）→ 不自动恢复，等手势 ==');
  await page.evaluate(() => window.__qa.setPerm('prompt'));
  await page.reload();
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(900);
  s = await state(page);
  console.log('  载入后 filename=' + JSON.stringify(s.filename), 'tree=' + JSON.stringify(s.tree), 'requestCalls=' + s.qa.requestCalls);
  await page.mouse.click(600, 400);
  await page.waitForTimeout(900);
  s = await state(page);
  console.log('  一次点击后 requestCalls=' + s.qa.requestCalls + '（应 ≥1） filename=' + JSON.stringify(s.filename), '正文=' + JSON.stringify(s.text), 'tree=' + JSON.stringify(s.tree), 'toast=' + s.toast);

  console.log('\n== 4. 新建文档 → 文件记录清除，文件夹记录保留 ==');
  await page.click('#btnNew');
  await page.waitForTimeout(600);
  console.log('  store=' + JSON.stringify(await page.evaluate(() => window.__store())));

  await browser.close();
  server.close();
})();