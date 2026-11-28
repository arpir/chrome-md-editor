import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8960;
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

// 思路：Playwright 驱动不了操作系统选择框，但可以给出「真实句柄」——
// OPFS（navigator.storage.getDirectory）返回的就是可结构化克隆、可存进真 IndexedDB 的
// FileSystemDirectoryHandle / FileSystemFileHandle。权限方法用原型补丁控制，
// 状态经 sessionStorage 跨 reload 保留，因此能完整跑通保管 → 恢复 → 再授权时序。
const INIT_SCRIPT = () => {
  const qa = {
    perm: sessionStorage.getItem('__qaPerm') || 'granted',
    pickerCalls: 0,
    requestCalls: 0,
    queryCalls: 0,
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
    const file = await root.getFileHandle('a.md', { create: true });
    const w = await file.createWritable();
    await w.write('# Hello QA\n\n自动恢复正文\n');
    await w.close();
    return root;
  };

  window.__qaReadStore = () => new Promise((resolve) => {
    const req = indexedDB.open('md-editor-handles', 1);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('handles')) { resolve([]); return; }
      const tx = db.transaction('handles', 'readonly');
      const all = tx.objectStore('handles').getAllKeys();
      all.onsuccess = () => resolve(all.result);
      all.onerror = () => resolve(null);
    };
    req.onerror = () => resolve(null);
    req.onupgradeneeded = () => { /* 空库：只读探测，不建表 */ };
  });
};

const state = (page) => page.evaluate(() => ({
  title: document.title,
  editorText: (document.querySelector('.cm-content')?.textContent || '').slice(0, 16),
  tree: [...document.querySelectorAll('.tree-item-name')].map((e) => e.textContent),
  qa: { pickerCalls: window.__qa.pickerCalls, requestCalls: window.__qa.requestCalls, queryCalls: window.__qa.queryCalls, perm: window.__qa.perm },
  toast: [...document.querySelectorAll('.toast')].map((t) => t.textContent).join('|'),
}));

const freshPage = async (browser, url) => {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('  !! pageerror:', e.message));
  await page.addInitScript(INIT_SCRIPT);
  await page.goto(url);
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(350);
  return page;
};

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const url = `http://127.0.0.1:${PORT}/src/editor.html?i=hd-${Date.now()}`;

  // 场景 1：granted
  let page = await freshPage(ctx, url);

  console.log('== 1. 双击侧边栏空白 → 选文件夹（真实 OPFS 句柄）==');
  const box = await page.locator('#fileTree').boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height - 30);
  await page.waitForTimeout(700);
  let s = await state(page);
  console.log('  pickerCalls=' + s.qa.pickerCalls, 'tree=' + JSON.stringify(s.tree), 'store=' + JSON.stringify(await page.evaluate(() => window.__qaReadStore())));

  console.log('\n== 2. 从文件树打开 a.md → 文件句柄也被保管 ==');
  await page.evaluate(() => {
    const item = [...document.querySelectorAll('.tree-item')].find((e) => e.textContent.includes('a.md'));
    item.click();
  });
  await page.waitForTimeout(700);
  s = await state(page);
  console.log('  title=' + JSON.stringify(s.title), 'toast=' + s.toast, 'editor=' + JSON.stringify(s.editorText), 'store=' + JSON.stringify(await page.evaluate(() => window.__qaReadStore())));

  console.log('\n== 3. 重载页面：已授权 → 零弹窗自动恢复 ==');
  await page.evaluate(() => { window.__qa.pickerCalls = 0; window.__qa.requestCalls = 0; window.__qa.queryCalls = 0; });
  await page.reload();
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(900);
  s = await state(page);
  console.log('  title=' + JSON.stringify(s.title), '| editor=' + JSON.stringify(s.editorText), '| tree=' + JSON.stringify(s.tree));
  console.log('  pickerCalls=' + s.qa.pickerCalls + ' requestCalls=' + s.qa.requestCalls + '（都应为 0：一次弹窗都没有）', 'queryCalls=' + s.qa.queryCalls);
  console.log('  toast=' + s.toast);

  console.log('\n== 4. 权限过期（prompt）→ 不自动恢复，等用户手势 ==');
  await page.evaluate(() => window.__qa.setPerm('prompt'));
  await page.reload();
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(900);
  s = await state(page);
  console.log('  载入后 title=' + JSON.stringify(s.title), 'tree=' + JSON.stringify(s.tree), 'requestCalls=' + s.qa.requestCalls, 'perm=' + s.qa.perm);

  console.log('\n== 5. 一次点击 → requestPermission → 恢复文件夹与文档 ==');
  await page.mouse.click(700, 500);
  await page.waitForTimeout(900);
  s = await state(page);
  console.log('  requestCalls=' + s.qa.requestCalls, 'title=' + JSON.stringify(s.title), 'tree=' + JSON.stringify(s.tree), 'toast=' + s.toast);
  console.log('  editor=' + JSON.stringify(s.editorText), 'perm=' + s.qa.perm);

  console.log('\n== 6. 新建文档 → 文件句柄记录被清除，文件夹记录保留 ==');
  await page.evaluate(() => document.getElementById('btnNew')?.click());
  await page.waitForTimeout(600);
  console.log('  store=' + JSON.stringify(await page.evaluate(() => window.__qaReadStore())), 'title=' + JSON.stringify((await state(page)).title));

  console.log('\n== 7. 已打开文件夹时再双击空白区 → 可换文件夹 ==');
  const before = (await state(page)).qa.pickerCalls;
  const box2 = await page.locator('#fileTree').boundingBox();
  await page.mouse.dblclick(box2.x + box2.width / 2, box2.y + box2.height - 20);
  await page.waitForTimeout(700);
  s = await state(page);
  console.log('  pickerCalls ' + before + ' → ' + s.qa.pickerCalls, 'tree=' + JSON.stringify(s.tree), 'toast=' + s.toast);

  console.log('\n== 8. 待授权（prompt）下双击空白区 → 不抢手势，直接开选择框 ==');
  await page.evaluate(() => window.__qa.setPerm('prompt'));
  await page.reload();
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => {
    document.getElementById('onboardingOverlay')?.remove();
    window.__qa.pickerCalls = 0; window.__qa.requestCalls = 0;
  });
  await page.waitForTimeout(700);
  s = await state(page);
  console.log('  载入后 perm=' + s.qa.perm, 'requestCalls=' + s.qa.requestCalls, 'tree=' + JSON.stringify(s.tree));
  await page.mouse.dblclick(box2.x + box2.width / 2, box2.y + box2.height - 20);
  await page.waitForTimeout(800);
  s = await state(page);
  console.log('  双击后 pickerCalls=' + s.qa.pickerCalls + '（应为 1）', 'requestCalls=' + s.qa.requestCalls + '（应为 0，没抢手势）', 'tree=' + JSON.stringify(s.tree));

  console.log('\n== 9. 之后点树条目 → 旧待授权句柄不再干扰，正常打开文件 ==');
  await page.evaluate(() => {
    const item = [...document.querySelectorAll('.tree-item')].find((e) => e.textContent.includes('a.md'));
    item?.click();
  });
  await page.waitForTimeout(800);
  s = await state(page);
  console.log('  title=' + JSON.stringify(s.title), 'editor=' + JSON.stringify(s.editorText), 'requestCalls=' + s.qa.requestCalls);

  await browser.close();
  server.close();
})();