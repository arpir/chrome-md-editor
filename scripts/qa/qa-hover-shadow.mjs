import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8954;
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
  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=hv-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => {
    document.getElementById('onboardingOverlay')?.remove();
    localStorage.setItem('md-editor-theme', 'light');
    localStorage.setItem('md-editor-view-mode', 'preview');
  });
  await page.reload();
  await page.waitForSelector('#previewContainer h1');
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(400);

  const vars = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const names = ['--bg-primary', '--bg-secondary', '--bg-statusbar', '--bg-panel-header', '--bg-hover', '--border-primary', '--border-subtle'];
    return Object.fromEntries(names.map((n) => [n, cs.getPropertyValue(n).trim()]));
  });
  console.log('亮色主题变量:', JSON.stringify(vars, null, 1));

  const snap = async (label, x, y) => {
    await page.mouse.move(x, y);
    await page.waitForTimeout(250);
    const info = await page.evaluate(() => {
      const chain = [...document.querySelectorAll(':hover')].map((e) => (e.id ? '#' + e.id : e.tagName.toLowerCase()) + (e.classList.length ? '.' + [...e.classList].slice(0, 2).join('.') : ''));
      const at = (px, py) => document.elementsFromPoint(px, py).slice(0, 4).map((el) => {
        const cs = getComputedStyle(el);
        return {
          n: (el.id ? '#' + el.id : el.tagName.toLowerCase()) + (el.classList.length ? '.' + [...el.classList].slice(0, 2).join('.') : ''),
          hovered: el.matches(':hover'),
          bg: cs.backgroundColor,
          bl: cs.borderLeftWidth + ' ' + cs.borderLeftColor,
          bt: cs.borderTopWidth + ' ' + cs.borderTopColor,
          br: cs.borderRightWidth + ' ' + cs.borderRightColor,
          shadow: cs.boxShadow === 'none' ? null : cs.boxShadow,
        };
      });
      return { chain, leftEdge: at(240, 400), bottomEdge: at(600, 864), sidebarBg: getComputedStyle(document.getElementById('fileSidebar')).backgroundColor, statusBg: getComputedStyle(document.getElementById('statusbar')).backgroundColor };
    });
    console.log(`\n### ${label}（鼠标 ${x},${y}）`);
    console.log('hover 链:', info.chain.join(' > '));
    console.log('左界 x=240:', JSON.stringify(info.leftEdge));
    console.log('下界 y=864:', JSON.stringify(info.bottomEdge));
    await page.screenshot({ path: `hv-${label}-left.png`, clip: { x: 200, y: 300, width: 120, height: 260 } });
    await page.screenshot({ path: `hv-${label}-bottom.png`, clip: { x: 240, y: 820, width: 800, height: 80 } });
  };

  await snap('rest', 700, 300);
  await snap('hover-statusbar', 600, 875);
  await snap('hover-sidebar', 120, 400);
  await snap('hover-edge', 241, 400);

  await browser.close();
  server.close();
})();