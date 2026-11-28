// 上游移植分支专用：验证「同一文件只允许一个标签写」
// Playwright 驱动不了系统文件选择框，因此用 OPFS 真实句柄桩掉 showDirectoryPicker。
import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8973;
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
    // 只在文件不存在时播种，避免每次选文件夹都把 a.md 重置回原文
    try {
      await root.getFileHandle('a.md');
    } catch {
      const fh = await root.getFileHandle('a.md', { create: true });
      const w = await fh.createWritable();
      await w.write('# 原文\n');
      await w.close();
    }
    return root;
  };
  window.__readA = async () => {
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle('a.md');
    return await (await fh.getFile()).text();
  };
  window.__claims = () => localStorage.getItem('md-editor-file-claims');
};

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });

  // 每个动作前清空 toast，避免读到上一步的残留
  const fresh = (page) => page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
  const toastOf = (page) => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join('|'));

  const openTab = async (tag) => {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log(`!! ${tag} pageerror:`, e.message));
    page.on('dialog', (d) => d.accept().catch(() => {})); // 未保存确认框一律确认
    await page.addInitScript(INIT);
    await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=${tag}-${Date.now()}`);
    await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
    await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
    await page.waitForTimeout(300);
    await page.click('#btnOpenFolder');
    await page.waitForTimeout(700);
    return page;
  };
  const openA = async (page) => {
    await fresh(page);
    await page.evaluate(() => {
      [...document.querySelectorAll('.tree-item')].find((e) => e.textContent.includes('a.md'))?.click();
    });
    await page.waitForTimeout(600);
    return toastOf(page);
  };
  const typeAndSave = async (page, text) => {
    await fresh(page);
    await page.evaluate(() => document.querySelector('.cm-content').focus());
    await page.keyboard.press('Control+A');
    await page.keyboard.type(text);
    await page.keyboard.press('Control+S');
    await page.waitForTimeout(700);
    return toastOf(page);
  };

  // 干净的起点
  const seed = await ctx.newPage();
  await seed.addInitScript(INIT);
  await seed.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=seed-${Date.now()}`);
  await seed.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle('a.md', { create: true });
    const w = await fh.createWritable();
    await w.write('# 原文\n');
    await w.close();
    localStorage.removeItem('md-editor-file-claims');
  });
  await seed.close();

  const tabA = await openTab('A');
  console.log('1 A 打开 a.md →', await openA(tabA));
  console.log('  认领表:', await tabA.evaluate(() => window.__claims()));
  console.log('2 A 编辑并 Ctrl+S →', await typeAndSave(tabA, '# A 的内容'));
  console.log('  磁盘:', JSON.stringify(await tabA.evaluate(() => window.__readA())));

  console.log('\n3 B 打开同一文件 → 应只读');
  const tabB = await openTab('B');
  console.log('   B 提示:', await openA(tabB));
  console.log('   B 保存 →', await typeAndSave(tabB, '# B 想覆盖'));
  const diskAfterB = await tabB.evaluate(() => window.__readA());
  console.log('   磁盘:', JSON.stringify(diskAfterB), diskAfterB.includes('B 想覆盖') ? '→ 被覆盖（BUG）' : '→ 未被覆盖 ✓');

  console.log('\n4 关掉 A 后 B 重新打开 → 应恢复写权');
  await tabA.close();
  await tabB.waitForTimeout(700);
  console.log('   关闭后认领表:', await tabB.evaluate(() => window.__claims()));
  console.log('   B 重新打开 →', await openA(tabB));
  console.log('   B 保存 →', await typeAndSave(tabB, '# B 接管'));
  const diskFinal = await tabB.evaluate(() => window.__readA());
  console.log('   磁盘:', JSON.stringify(diskFinal), diskFinal.includes('B 接管') ? '→ B 已可写盘 ✓' : '→ 仍不能写盘（BUG）');

  await browser.close();
  server.close();
})();