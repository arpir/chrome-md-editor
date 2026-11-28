import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'playwright';

const ROOT = 'dist';
const PORT = 8948;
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

const probe = (page) => page.evaluate(() => {
  const btn = (id) => {
    const el = document.getElementById(id);
    if (!el) return { missing: true };
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const svg = el.querySelector('svg');
    const sr = svg && svg.getBoundingClientRect();
    const label = el.querySelector('span[id$="PanelTitle"]');
    const lr = label && label.getBoundingClientRect();
    const hitIcon = sr && sr.width > 0 ? document.elementFromPoint(sr.x + sr.width / 2, sr.y + sr.height / 2) : null;
    const hitLabel = lr && lr.width > 0 ? document.elementFromPoint(lr.x + lr.width / 2, lr.y + lr.height / 2) : null;
    return {
      label: label ? label.textContent : null,
      disabled: el.disabled,
      btnW: Math.round(r.width),
      iconShown: !!sr && sr.width > 0 && getComputedStyle(svg).display !== 'none',
      iconLeftOfLabel: lr && sr ? sr.right <= lr.left + 1 : null,
      iconHit: !!hitIcon && el.contains(hitIcon),
      labelHit: !!hitLabel && el.contains(hitLabel),
      title: el.title,
      color: cs.color,
    };
  };
  return {
    mode: document.getElementById('editorMain').dataset.mode,
    toPreview: btn('btnSwitchToPreview'),
    toEdit: btn('btnSwitchToEdit'),
    tocHidden: document.getElementById('articleNav').hidden,
    legacy: ['btnModeEdit', 'btnModePreview', 'viewModeLabel', 'btnViewToggle'].filter((id) => document.getElementById(id)),
  };
});

const line = (s) => {
  const f = (k) => {
    const b = s[k];
    return `${k}="${b.label}" dis=${b.disabled} icon=${b.iconShown} 宽=${b.btnW} 图标命中=${b.iconHit} 文字命中=${b.labelHit} tip="${b.title}"`;
  };
  return [f('toPreview'), f('toEdit')].join('\n    ');
};

const click = async (page, sel) => { await page.click(sel, { timeout: 3000 }); await page.waitForTimeout(220); };

// 直接鼠标点击文字中心，验证“整块可点”而不只图标
const clickLabel = async (page, id) => {
  const box = await page.locator('#' + id).boundingBox();
  if (!box) throw new Error('no box for ' + id);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(220);
};

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push('console: ' + m.text()); });

  await page.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=vm-${Date.now()}`);
  await page.waitForSelector('#editorContainer .cm-content');
  await page.evaluate(() => { document.getElementById('onboardingOverlay')?.remove(); localStorage.setItem('md-editor-view-mode', 'split'); });
  await page.reload();
  await page.waitForSelector('#editorContainer .cm-content');
  await page.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await page.waitForTimeout(350);

  console.log('== 双栏 ==');
  let s = await probe(page);
  console.log('mode=' + s.mode, line(s));
  console.log('tocHidden=' + s.tocHidden, 'legacy=' + (s.legacy.join(',') || 'none'));
  await page.screenshot({ path: 'vm-split.png' });

  // 双栏下点标题文字应无反应
  await clickLabel(page, 'editPanelTitle');
  s = await probe(page);
  console.log('点标题后 mode=' + s.mode);

  console.log('\n== 单栏源代码 ==');
  await click(page, '#btnViewSplit');
  s = await probe(page);
  console.log('mode=' + s.mode, line(s));
  await page.screenshot({ path: 'vm-edit.png' });

  console.log('\n== 点「源代码」文字 -> 实时预览 ==');
  await clickLabel(page, 'editPanelTitle');
  s = await probe(page);
  console.log('mode=' + s.mode, line(s), 'tocHidden=' + s.tocHidden);
  await page.screenshot({ path: 'vm-preview.png' });

  console.log('\n== 点「实时预览」文字 -> 源代码 ==');
  await clickLabel(page, 'previewPanelTitle');
  s = await probe(page);
  console.log('mode=' + s.mode, line(s));

  console.log('\n== 回双栏 ==');
  await click(page, '#btnViewSplit');
  s = await probe(page);
  console.log('mode=' + s.mode, line(s));

  // 源代码滚动条：用矮视口制造溢出
  console.log('\n== 源代码区滚动条（1400x300 溢出） ==');
  const shortCtx = await browser.newContext({ viewport: { width: 1400, height: 300 } });
  const sp = await shortCtx.newPage();
  await sp.goto(`http://127.0.0.1:${PORT}/src/editor.html?i=sb-${Date.now()}`);
  await sp.waitForSelector('#editorContainer .cm-content');
  await sp.evaluate(() => { document.getElementById('onboardingOverlay')?.remove(); localStorage.setItem('md-editor-view-mode', 'split'); });
  await sp.reload();
  await sp.waitForSelector('#editorContainer .cm-content');
  await sp.evaluate(() => document.getElementById('onboardingOverlay')?.remove());
  await sp.waitForTimeout(350);
  const sb = await sp.evaluate(() => {
    const sc = document.querySelector('.cm-scroller');
    const cs = getComputedStyle(sc);
    return {
      overflow: sc.scrollHeight > sc.clientHeight,
      scrollbarWidth: cs.scrollbarWidth,
      reservedPx: sc.offsetWidth - sc.clientWidth,
      canScroll: (() => { sc.scrollTop = 120; const ok = sc.scrollTop > 0; sc.scrollTop = 0; return ok; })(),
      previewReservedPx: (() => { const p = document.getElementById('previewContainer'); return p.offsetWidth - p.clientWidth; })(),
    };
  });
  console.log(JSON.stringify(sb));
  await sp.screenshot({ path: 'vm-scrollbar.png' });
  await shortCtx.close();

  const cssText = await page.evaluate(async () => {
    const links = [...document.querySelectorAll('link[rel=stylesheet]')];
    return (await Promise.all(links.map((l) => fetch(l.href).then((r) => r.text()).catch(() => '')))).join('\n');
  });
  console.log('\nCSS dead selectors:', ['view-mode-label', 'btnViewToggle', 'panel-title-switch', '.mode-btn'].filter((x) => cssText.includes(x)).join(', ') || 'none');
  console.log('ERRORS', errors.length ? errors : 'none');
  await browser.close();
  server.close();
})();