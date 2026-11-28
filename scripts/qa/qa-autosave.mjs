import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8942;
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/src/editor.html';
  const file = path.join(process.cwd(), 'dist', p);
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('nf'); }
    const ext = path.extname(file);
    const type = ext === '.js' ? 'text/javascript' : ext === '.css' ? 'text/css' : ext === '.html' ? 'text/html' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
    res.end(buf);
  });
});

// 在页面里注入一个内存 FileSystemFileHandle 桩
const STUB = `
  window.__fs = {};  // name -> content
  function makeHandle(name, initial) {
    if (!(name in window.__fs)) window.__fs[name] = initial;
    const handle = {
      kind: 'file',
      name,
      getFile: async () => new File([window.__fs[name]], name, { type: 'text/markdown' }),
      createWritable: async () => {
        let buf = '';
        return {
          write: async (data) => { buf = typeof data === 'string' ? data : await new Response(data).text(); },
          close: async () => { window.__fs[name] = buf; window.__writeCount = (window.__writeCount || 0) + 1; },
        };
      },
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
    };
    return handle;
  }
  window.showOpenFilePicker = async () => [makeHandle('test-a.md', '# A 初始内容\\n')];
  window.showSaveFilePicker = async () => makeHandle('manual-save.md', '');
  window.showDirectoryPicker = async () => { throw Object.assign(new Error('aborted'), { name: 'AbortError' }); };
`;

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, permissions: [] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('dialog', async (d) => { errors.push('unexpected dialog: ' + d.message()); await d.dismiss(); });
  await page.addInitScript(STUB);

  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=autosave-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-content');
  const close = page.locator('[data-action="close-empty"]');
  if (await close.count()) { await close.first().click(); await page.waitForTimeout(300); }

  // 1. 打开文件（走 handleOpen → 文件句柄存在）
  await page.keyboard.press('Control+o');
  await page.waitForTimeout(600);
  console.log('opened doc:', JSON.stringify(await page.evaluate(() => ({
    text: document.querySelector('.cm-content').textContent.slice(0, 12),
    title: document.title,
  }))));

  // 2. 编辑 → 等待自动保存
  await page.click('#editorContainer .cm-content');
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText('# 编辑后的新内容');
  const dotMid = await page.evaluate(() => getComputedStyle(document.getElementById('modifiedIndicator')).display);
  await page.waitForTimeout(1300);
  console.log('autosave after edit:', JSON.stringify(await page.evaluate(() => ({
    fsContent: window.__fs['test-a.md'],
    writes: window.__writeCount,
    dot: getComputedStyle(document.getElementById('modifiedIndicator')).display,
  }))), '| dot during typing:', dotMid);

  // 3. 撤销 → 磁盘内容同步回退
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(1300);
  console.log('after undo:', JSON.stringify(await page.evaluate(() => ({
    fsContent: window.__fs['test-a.md'],
    writes: window.__writeCount,
  }))));

  // 4. Ctrl+S 手动刷盘（非静默 toast）
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(600);
  console.log('ctrl+s:', JSON.stringify(await page.evaluate(() => ({
    writes: window.__writeCount,
    toast: document.querySelector('.toast, #toast')?.textContent?.trim() || null,
  }))));

  // 5. 新建文件不再弹确认，且旧文件内容保留
  await page.click('#btnNew');
  await page.waitForTimeout(500);
  console.log('after new:', JSON.stringify(await page.evaluate(() => ({
    editorText: document.querySelector('.cm-content').textContent,
    oldFileKept: window.__fs['test-a.md'],
  }))));

  // 6. 新建文档（无句柄）编辑不自动写盘；Ctrl+S 走另存为
  await page.click('#editorContainer .cm-content');
  await page.keyboard.insertText('brand new doc');
  await page.waitForTimeout(1300);
  const writesBeforeSave = await page.evaluate(() => window.__writeCount);
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(700);
  console.log('new doc save-as:', JSON.stringify(await page.evaluate((w) => ({
    writesBefore: w,
    writesNow: window.__writeCount,
    manualContent: window.__fs['manual-save.md'],
    title: document.title,
  }), writesBeforeSave)));

  // 7. 另存为后的编辑进入自动保存
  await page.keyboard.insertText(' + more');
  await page.waitForTimeout(1300);
  console.log('autosave after save-as:', JSON.stringify(await page.evaluate(() => ({
    manualContent: window.__fs['manual-save.md'],
    dot: getComputedStyle(document.getElementById('modifiedIndicator')).display,
  }))));

  // 8. 保存按钮已移除
  console.log('btnSave gone:', await page.evaluate(() => !document.getElementById('btnSave')));

  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
  server.close();
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
