import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8961;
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

const INIT_SCRIPT = () => {
  window.showDirectoryPicker = async () => {
    const root = await navigator.storage.getDirectory();
    const sub = await root.getDirectoryHandle('子目录', { create: true });
    for (const [dir, name] of [[root, '144粉，把一个小麻.md'], [root, '2026最值钱的应该是.md'], [root, '开源了一版免费的无.md'], [sub, '深层文件.md']]) {
      const fh = await dir.getFileHandle(name, { create: true });
      const w = await fh.createWritable();
      await w.write('# ' + name + '\n');
      await w.close();
    }
    return root;
  };
};

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  page.on('pageerror', (e) => console.log('!! pageerror:', e.message));
  await page.addInitScript(INIT_SCRIPT);
  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=al-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(300);

  const box = await page.locator('#fileTree').boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height - 20);
  await page.waitForTimeout(800);

  const rows = await page.evaluate(() => {
    const panel = document.getElementById('fileTree').getBoundingClientRect();
    return [...document.querySelectorAll('#fileTree .tree-item')].map((el) => {
      const icon = el.querySelector('.tree-item-icon');
      const name = el.querySelector('.tree-item-name');
      const ir = icon.getBoundingClientRect();
      const nr = name.getBoundingClientRect();
      return {
        label: name.textContent.slice(0, 12),
        iconX: Math.round(ir.x - panel.x),
        textX: Math.round(nr.x - panel.x),
        hasChevron: !!el.querySelector('.tree-item-chevron'),
        shown: ir.width > 0,
      };
    });
  });
  console.log('相对文件面板左缘的偏移：');
  for (const r of rows) console.log(`  ${r.hasChevron ? '▸' : ' '}${(r.label || '(根)').padEnd(14)} iconX=${String(r.iconX).padStart(3)}  textX=${String(r.textX).padStart(3)}${r.shown ? '' : '  （折叠）'}`);

  const visible = (r) => r.iconX > 0 || r.label.trim() === '';
  const rootRow = rows[0];
  const fileRows = rows.filter((r) => !r.hasChevron && visible(r));
  const aligned = fileRows.every((r) => r.iconX === rootRow.iconX);
  console.log('\n根标题 iconX=' + rootRow.iconX, '| 第一层文件 iconX=' + [...new Set(fileRows.map((r) => r.iconX))].join(','), '| 左对齐:', aligned ? '✓' : '✗');

  // 展开子目录，检查下一层缩进 +16
  await page.click('.tree-item:has(.tree-item-chevron)');
  await page.waitForTimeout(400);
  const deep = await page.evaluate(() => {
    const panel = document.getElementById('fileTree').getBoundingClientRect();
    const el = [...document.querySelectorAll('.tree-item')].find((e) => e.textContent.includes('深层文件'));
    if (!el) return null;
    return { iconX: Math.round(el.querySelector('.tree-item-icon').getBoundingClientRect().x - panel.x) };
  });
  console.log('第二层文件 iconX=' + (deep ? deep.iconX : '未找到'), '（应为', rootRow.iconX + 16, '）');

  await page.screenshot({ path: 'tree-align.png', clip: { x: 0, y: 0, width: 250, height: 420 } });
  await browser.close();
  server.close();
})();