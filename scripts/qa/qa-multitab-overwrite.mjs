import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8967;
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
    const root = window.__root || (await navigator.storage.getDirectory());
    const fh = await root.getFileHandle('a.md');
    return await (await fh.getFile()).text();
  };
};

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const openTab = async (tag) => {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log(`!! ${tag} pageerror:`, e.message));
    await page.addInitScript(INIT);
    await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=${tag}-${Date.now()}`);
    await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
    await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
    await page.waitForTimeout(400);
    return page;
  };
  const openA = async (page) => {
    await page.evaluate(() => {
      [...document.querySelectorAll('.tree-item')].find((e) => e.textContent.includes('a.md'))?.click();
    });
    await page.waitForTimeout(700);
  };
  const toasts = (page) => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join('|'));

  const tabA = await openTab('A');
  const box = await tabA.locator('#fileTree').boundingBox();
  await tabA.mouse.dblclick(box.x + box.width / 2, box.y + box.height - 20);
  await tabA.waitForTimeout(700);
  await openA(tabA);
  console.log('A 打开 a.md，磁盘:', JSON.stringify(await tabA.evaluate(() => window.__readA())));

  console.log('\n== 1. 新开标签 B（模拟再点一次扩展图标）==');
  const tabB = await openTab('B');
  await tabB.waitForTimeout(900);
  const bState = await tabB.evaluate(() => ({
    title: document.title,
    text: (document.querySelector('.cm-content')?.textContent || '').slice(0, 16),
    tree: [...document.querySelectorAll('.tree-item-name')].map((e) => e.textContent),
  }));
  console.log('  B 标题:', JSON.stringify(bState.title), '正文:', JSON.stringify(bState.text));
  console.log('  B 文件树:', JSON.stringify(bState.tree), '(文件夹应已恢复，文档不自动打开)');
  console.log('  B 提示:', await toasts(tabB));

  console.log('\n== 2. 在 B 里输入内容 ==');
  await tabB.evaluate(() => document.querySelector('.cm-content').focus());
  await tabB.keyboard.press('Control+A');
  await tabB.keyboard.type('# B 的新内容');
  await tabB.waitForTimeout(1200);
  const disk1 = await tabA.evaluate(() => window.__readA());
  console.log('  磁盘:', JSON.stringify(disk1), disk1.includes('B 的新内容') ? '→ 被覆盖（BUG）' : '→ 未被覆盖 ✓');

  console.log('\n== 3. B 从文件树点 a.md → 应只读、不写盘 ==');
  await openA(tabB);
  console.log('  B 提示:', await toasts(tabB));
  await tabB.evaluate(() => document.querySelector('.cm-content').focus());
  await tabB.keyboard.press('Control+A');
  await tabB.keyboard.type('# B 从树里点开后输入');
  await tabB.waitForTimeout(1200);
  const disk2 = await tabA.evaluate(() => window.__readA());
  console.log('  磁盘:', JSON.stringify(disk2), disk2.includes('B 从树里点开后输入') ? '→ 仍被覆盖（BUG）' : '→ 未被覆盖 ✓');

  console.log('\n== 4. A 继续编辑仍能正常自动保存 ==');
  await tabA.evaluate(() => document.querySelector('.cm-content').focus());
  await tabA.keyboard.type(' A 的改动');
  await tabA.waitForTimeout(1200);
  const disk3 = await tabA.evaluate(() => window.__readA());
  console.log('  磁盘:', JSON.stringify(disk3), disk3.includes('A 的改动') ? '→ A 写盘正常 ✓' : '→ A 写盘失效（BUG）');

  console.log('\n== 5. 关掉 A 后 B 应能接管写盘 ==');
  await tabA.close();
  await tabB.waitForTimeout(400);
  await openA(tabB);
  await tabB.evaluate(() => document.querySelector('.cm-content').focus());
  await tabB.keyboard.press('Control+A');
  await tabB.keyboard.type('# B 接管后写入');
  await tabB.waitForTimeout(1400);
  const disk4 = await tabB.evaluate(() => window.__readA());
  console.log('  磁盘:', JSON.stringify(disk4), disk4.includes('B 接管后写入') ? '→ B 已可写盘 ✓' : '→ B 仍不能写盘（BUG）');
  console.log('  B 提示:', await toasts(tabB));

  await browser.close();
  server.close();
})();