import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8951;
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
  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=sh-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-content');
  await page.evaluate(() => { document.getElementById('onboardingOverlay')?.remove(); localStorage.setItem('md-editor-view-mode', 'split'); });
  await page.reload();
  await page.waitForSelector('#editorContainer .cm-content');
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(400);

  const out = await page.evaluate(() => {
    const desc = (el, pseudo) => {
      const cs = getComputedStyle(el, pseudo);
      const id = el.id ? '#' + el.id : '';
      const cls = [...el.classList].length ? '.' + [...el.classList].slice(0, 3).join('.') : el.tagName.toLowerCase();
      return { sel: cls + id + (pseudo ? '::' + pseudo.slice(2) : ''), boxShadow: cs.boxShadow, outline: cs.outlineWidth + ' ' + cs.outlineStyle, border: cs.borderTopWidth + ' ' + cs.borderTopStyle, bg: cs.backgroundColor };
    };
    const hits = [];
    for (const el of document.querySelectorAll('*')) {
      for (const pseudo of [null, '::before', '::after']) {
        const cs = getComputedStyle(el, pseudo);
        if (cs.boxShadow && cs.boxShadow !== 'none') hits.push(desc(el, pseudo));
      }
    }
    // 关键容器
    const named = ['fileSidebar', 'statusbar', 'editorMain', 'previewPanel', 'editorPanel', 'sidebarHeader'].map((id) => {
      const el = document.getElementById(id);
      if (!el) return { sel: '#' + id, missing: true };
      const cs = getComputedStyle(el);
      return { sel: '#' + id + '.' + [...el.classList].join('.'), boxShadow: cs.boxShadow, bg: cs.backgroundColor, borderTop: cs.borderTop, borderRight: cs.borderRight };
    });
    // 滚动条可见性
    const cm = document.querySelector('.cm-scroller');
    const cmcs = cm && getComputedStyle(cm);
    return {
      shadowElements: hits,
      named,
      scroller: cmcs ? { overflowY: cmcs.overflowY, scrollbarWidth: cmcs.scrollbarWidth, clientW: cm.clientWidth, offsetW: cm.offsetWidth, hasVScroll: cm.offsetWidth - cm.clientWidth } : null,
    };
  });
  console.log(JSON.stringify(out, null, 1));

  // 截侧边栏右缘与状态栏上缘的放大图
  await page.screenshot({ path: 'sh-sidebar-edge.png', clip: { x: 200, y: 40, width: 90, height: 300 } });
  await page.screenshot({ path: 'sh-statusbar-edge.png', clip: { x: 0, y: 845, width: 700, height: 55 } });
  await browser.close();
  server.close();
})();