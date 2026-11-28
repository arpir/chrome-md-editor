import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PORT = 8953;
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

const describe = (el, pseudo) => {
  const cs = getComputedStyle(el, pseudo);
  const r = el.getBoundingClientRect();
  const b = (s) => (cs[s] === '0px none' || cs[s] === '0px solid' ? null : cs[s]);
  return {
    node: (el.id ? '#' + el.id : el.tagName.toLowerCase()) + (el.classList.length ? '.' + [...el.classList].slice(0, 3).join('.') : '') + (pseudo ? '::' + pseudo.slice(2) : ''),
    rect: `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`,
    borderTop: b('borderTopWidth') && cs.borderTopWidth + ' ' + cs.borderTopColor,
    borderRight: b('borderRightWidth') && cs.borderRightWidth + ' ' + cs.borderRightColor,
    borderBottom: b('borderBottomWidth') && cs.borderBottomWidth + ' ' + cs.borderBottomColor,
    borderLeft: b('borderLeftWidth') && cs.borderLeftWidth + ' ' + cs.borderLeftColor,
    bg: cs.backgroundColor,
    shadow: cs.boxShadow === 'none' ? null : cs.boxShadow,
    outline: cs.outlineStyle === 'none' ? null : cs.outline,
  };
};

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=ed-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => { document.getElementById('onboardingOverlay')?.remove(); localStorage.setItem('md-editor-theme', 'light'); localStorage.setItem('md-editor-view-mode', 'preview'); });
  await page.reload();
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(400);

  const out = await page.evaluate(() => {
    const res = {};
    const dump = (x, y) => document.elementsFromPoint(x, y).slice(0, 6).map((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const pick = (v) => (v && v !== 'none' && v !== '0px none' ? v : undefined);
      return {
        n: (el.id ? '#' + el.id : el.tagName.toLowerCase()) + (el.classList.length ? '.' + [...el.classList].slice(0, 2).join('.') : ''),
        rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)].join(','),
        bt: pick(cs.borderTop), br: pick(cs.borderRight), bb: pick(cs.borderBottom), bl: pick(cs.borderLeft),
        bg: cs.backgroundColor,
        shadow: cs.boxShadow === 'none' ? undefined : cs.boxShadow,
      };
    });
    // 侧边栏右界（x=240）与状态栏上界（y=864）附近逐列取样
    res.sidebarEdge = [236, 238, 240, 241, 242, 244].map((x) => ({ x, y: 400, els: dump(x, 400) }));
    res.statusEdge = [858, 860, 862, 863, 864, 866].map((y) => ({ x: 600, y, els: dump(600, y) }));
    return res;
  });

  // 只打印关键差异，避免刷屏
  const brief = (list, axis) => {
    for (const s of list) {
      const top = s.els[0];
      console.log(`  ${axis}=${s[axis]}  ${top.n} rect=${top.rect} bg=${top.bg}` +
        (top.shadow ? ` shadow=${top.shadow}` : '') +
        (top.bl ? ` L=${top.bl}` : '') + (top.bt ? ` T=${top.bt}` : ''));
    }
  };
  console.log('== 侧边栏 / 内容 交界 ==');
  brief(out.sidebarEdge, 'x');
  console.log('== 内容 / 状态栏 交界 ==');
  brief(out.statusEdge, 'y');

  console.log('\n== 关键容器样式 ==');
  console.log(JSON.stringify(await page.evaluate(() => {
    const d = (id) => { const el = document.getElementById(id); const cs = getComputedStyle(el); return { id, rect: [Math.round(el.getBoundingClientRect().x), Math.round(el.getBoundingClientRect().y), Math.round(el.getBoundingClientRect().width), Math.round(el.getBoundingClientRect().height)].join(','), borderTop: cs.borderTop, borderRight: cs.borderRight, bg: cs.backgroundColor, shadow: cs.boxShadow }; };
    return [d('fileSidebar'), d('statusbar'), d('previewPanel'), d('previewContainer')].concat([{ id: 'theme', bg: getComputedStyle(document.body).backgroundColor }]);
  }), null, 1));

  await page.screenshot({ path: 'ed-light-preview.png' });
  await page.screenshot({ path: 'ed-light-edge-left.png', clip: { x: 215, y: 300, width: 80, height: 260 } });
  await page.screenshot({ path: 'ed-light-edge-bottom.png', clip: { x: 240, y: 830, width: 700, height: 70 } });
  await browser.close();
  server.close();
})();