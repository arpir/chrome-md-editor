import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { chromium } from 'playwright';

const PORT = 8956;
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

const h = (buf) => crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);

const CLIPS = {
  左界: { x: 210, y: 300, width: 60, height: 300 },
  下界: { x: 250, y: 830, width: 700, height: 60 },
  整页: null,
};

const scan = (page) => page.evaluate(() => {
  const shadowed = [];
  const outlined = [];
  for (const el of document.querySelectorAll('*')) {
    for (const pseudo of [null, '::before', '::after']) {
      const cs = getComputedStyle(el, pseudo);
      const name = (el.id ? '#' + el.id : el.tagName.toLowerCase()) + (el.classList.length ? '.' + [...el.classList].slice(0, 3).join('.') : '') + (pseudo ? '::' + pseudo.slice(2) : '');
      if (cs.boxShadow && cs.boxShadow !== 'none') shadowed.push({ n: name, shadow: cs.boxShadow, rect: [Math.round(el.getBoundingClientRect().x), Math.round(el.getBoundingClientRect().y), Math.round(el.getBoundingClientRect().width), Math.round(el.getBoundingClientRect().height)].join(',') });
      if (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) outlined.push({ n: name, outline: cs.outline, focused: el.matches(':focus') });
    }
  }
  return {
    shadowed,
    outlined,
    active: document.activeElement ? (document.activeElement.id ? '#' + document.activeElement.id : document.activeElement.tagName + '.' + [...document.activeElement.classList].slice(0, 2).join('.')) : null,
    sidebarBg: getComputedStyle(document.getElementById('fileSidebar')).backgroundColor,
    statusBg: getComputedStyle(document.getElementById('statusbar')).backgroundColor,
    bodyBg: getComputedStyle(document.body).backgroundColor,
  };
});

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=ck-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-editor', { state: 'attached' });
  await page.evaluate(() => { document.getElementById('onboardingOverlay')?.remove(); localStorage.setItem('md-editor-theme', 'light'); localStorage.setItem('md-editor-view-mode', 'preview'); });
  await page.reload();
  await page.waitForSelector('#previewContainer h1');
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(500);

  const states = {};
  const cap = async (label) => {
    const one = {};
    for (const [k, clip] of Object.entries(CLIPS)) one[k] = clip ? h(await page.screenshot({ clip })) : h(await page.screenshot());
    one.__scan = await scan(page);
    states[label] = one;
    console.log(`\n### ${label}`);
    console.log('  像素:', Object.entries(one).filter(([k]) => k !== '__scan').map(([k, v]) => `${k}=${v}`).join(' '));
    console.log('  activeElement:', one.__scan.active, '| sidebar', one.__scan.sidebarBg, '| status', one.__scan.statusBg, '| body', one.__scan.bodyBg);
    console.log('  有 box-shadow 的元素:', one.__scan.shadowed.length ? JSON.stringify(one.__scan.shadowed) : '无');
    console.log('  有 outline 的元素:', one.__scan.outlined.length ? JSON.stringify(one.__scan.outlined.slice(0, 6)) : '无');
  };

  await cap('未点击');
  await page.mouse.click(120, 400);           // 点侧边栏空白
  await page.waitForTimeout(300);
  await cap('点过侧边栏');
  await page.mouse.click(600, 878);           // 点状态栏空白
  await page.waitForTimeout(300);
  await cap('点过状态栏');
  await page.mouse.click(700, 400);           // 点正文
  await page.waitForTimeout(300);
  await cap('点过正文');

  const base = states['未点击'];
  for (const [label, one] of Object.entries(states)) {
    if (label === '未点击') continue;
    const diff = Object.keys(CLIPS).filter((k) => one[k] !== base[k]);
    console.log(`\n${label} vs 未点击: ${diff.length ? '变化 → ' + diff.join(',') : '像素完全一致'}`);
  }

  await browser.close();
  server.close();
})();