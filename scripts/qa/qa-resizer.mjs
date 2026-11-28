import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const ROOT = 'dist';
const PORT = 8949;
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/src/editor.html';
  const file = path.join(process.cwd(), ROOT, p);
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('nf'); }
    res.writeHead(200, { 'Content-Type': (MIME[path.extname(file)] || 'application/octet-stream') + '; charset=utf-8' });
    res.end(buf);
  });
});

const geom = (page) => page.evaluate(() => {
  const r = (id) => { const e = document.getElementById(id); const q = e.getBoundingClientRect(); return { x: Math.round(q.x), right: Math.round(q.right), w: Math.round(q.width) }; };
  const main = document.getElementById('editorMain').getBoundingClientRect();
  const nav = document.getElementById('articleNav');
  const navR = nav.getBoundingClientRect();
  return {
    mode: document.getElementById('editorMain').dataset.mode,
    mainRight: Math.round(main.right),
    editor: r('editorPanel'),
    preview: r('previewPanel'),
    resizer: r('resizer'),
    inlineFlex: [document.getElementById('editorPanel').style.flex, document.getElementById('previewPanel').style.flex],
    vars: {
      eg: document.getElementById('editorMain').style.getPropertyValue('--split-editor-grow'),
      pg: document.getElementById('editorMain').style.getPropertyValue('--split-preview-grow'),
    },
    stored: localStorage.getItem('md-editor-split-ratio'),
    navRect: { x: Math.round(navR.x), right: Math.round(navR.right), w: Math.round(navR.width) },
    navHidden: nav.hidden,
    navTransform: getComputedStyle(nav).transform,
    navListOpacity: getComputedStyle(nav.querySelector('.toc-list')).opacity,
    tocRows: nav.querySelectorAll('.toc-row').length,
  };
});

// 用 rAF 计数估算拖拽期间的丢帧情况
async function dragWithPerf(page, fromX, toX, steps = 60) {
  await page.evaluate(() => {
    window.__perf = { frames: 0, long: 0, last: 0 };
    const tick = (t) => {
      const p = window.__perf;
      if (p.last) { const d = t - p.last; if (d > 20) p.long++; }
      p.last = t; p.frames++;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.mouse.move(fromX, 450);
  await page.mouse.down();
  const t0 = Date.now();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(fromX + ((toX - fromX) * i) / steps, 450);
  }
  const elapsed = Date.now() - t0;
  await page.mouse.up();
  const perf = await page.evaluate(() => window.__perf);
  return { elapsed, steps, perf };
}

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/405|404/.test(m.text())) errors.push('console: ' + m.text()); });

  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=rz-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-content');
  await page.evaluate(() => { document.getElementById('onboardingOverlay')?.remove(); localStorage.setItem('md-editor-view-mode', 'split'); localStorage.removeItem('md-editor-split-ratio'); });
  await page.reload();
  await page.waitForSelector('#editorContainer .cm-content');
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(400);

  console.log('== 1. 初始等分 ==');
  let g = await geom(page);
  console.log(JSON.stringify(g));

  const rz = await page.locator('#resizer').boundingBox();
  const cx = rz.x + rz.width / 2;

  console.log('\n== 2. 拖拽到 ~70% ==');
  const target = 240 + Math.round((1400 - 240) * 0.7);
  const perf = await dragWithPerf(page, cx, target);
  g = await geom(page);
  const areaW = g.mainRight - g.editor.x;
  console.log('drag:', JSON.stringify(perf), 'areaW=', areaW);
  console.log('editor w=', g.editor.w, `ratio=${(g.editor.w / areaW).toFixed(3)}`, 'preview w=', g.preview.w, 'preview right=', g.preview.right, 'mainRight=', g.mainRight);
  console.log('vars=', JSON.stringify(g.vars), 'stored=', g.stored, 'inlineFlex=', JSON.stringify(g.inlineFlex));
  console.log('divider 跟随光标偏差=', Math.abs(g.resizer.x - (target - 2)), 'px');
  await page.screenshot({ path: 'rz-split.png' });

  console.log('\n== 3. 拖拽后切单栏实时预览 ==');
  await page.click('#btnViewSplit'); // 双栏 -> 单栏
  await page.waitForTimeout(250);
  await page.click('#btnSwitchToPreview'); // 单栏源代码 -> 实时预览
  await page.waitForTimeout(300);
  g = await geom(page);
  console.log('mode=', g.mode, 'preview w=', g.preview.w, 'preview right=', g.preview.right, 'mainRight=', g.mainRight, 'blank=', g.mainRight - g.preview.right);
  console.log('inlineFlex=', JSON.stringify(g.inlineFlex), 'vars=', JSON.stringify(g.vars));

  console.log('\n== 4. 悬停右边缘展开 TOC ==');
  await page.mouse.move(1400 - 6, 450);
  await page.waitForTimeout(450);
  g = await geom(page);
  console.log('navHidden=', g.navHidden, 'rows=', g.tocRows, 'transform=', g.navTransform, 'listOpacity=', g.navListOpacity, 'nav=', JSON.stringify(g.navRect), 'viewportRight=1400');
  await page.screenshot({ path: 'rz-preview-toc.png' });

  console.log('\n== 5. 单栏源代码宽度 ==');
  await page.click('#btnSwitchToEdit');
  await page.waitForTimeout(250);
  g = await geom(page);
  console.log('mode=', g.mode, 'editor w=', g.editor.w, 'editor x=', g.editor.x, 'mainRight=', g.mainRight);

  console.log('\n== 6. 刷新后比例保持 ==');
  await page.evaluate(() => localStorage.setItem('md-editor-view-mode', 'split'));
  await page.reload();
  await page.waitForSelector('#editorContainer .cm-content');
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(300);
  g = await geom(page);
  console.log('mode=', g.mode, 'stored=', g.stored, 'vars=', JSON.stringify(g.vars), 'editor w=', g.editor.w);

  console.log('\n== 7. 双击分隔条恢复等分 ==');
  const rz2 = await page.locator('#resizer').boundingBox();
  await page.mouse.dblclick(rz2.x + rz2.width / 2, 450);
  await page.waitForTimeout(250);
  g = await geom(page);
  console.log('editor w=', g.editor.w, 'preview w=', g.preview.w, 'stored=', g.stored, 'vars=', JSON.stringify(g.vars));

  console.log('\nERRORS', errors.length ? errors : 'none');
  await browser.close();
  server.close();
})();