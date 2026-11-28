import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';

import {
  collectHeadings,
  buildTocTree,
  renderTocNav,
} from '../src/article-nav.js';

function setup(html) {
  const { document } = parseHTML(
    `<!DOCTYPE html><html><body><div id="root">${html}</div></body></html>`
  );
  return { document, root: document.getElementById('root') };
}

test('collectHeadings returns level + text in document order', () => {
  const { root } = setup('<h1>A</h1><h3>C</h3><h2>B</h2>');
  const list = collectHeadings(root);
  assert.deepEqual(
    list.map((h) => [h.level, h.text]),
    [
      [1, 'A'],
      [3, 'C'],
      [2, 'B'],
    ]
  );
});

test('collectHeadings assigns stable ids and reuses existing ones', () => {
  const { root } = setup('<h1 id="keep-me">A</h1><h2>B</h2>');
  const list = collectHeadings(root);
  assert.equal(list[0].id, 'keep-me');
  assert.ok(list[1].id.startsWith('md-editor-h-'));
  assert.equal(root.querySelectorAll('h2')[0].id, list[1].id);
});

test('collectHeadings normalizes whitespace and handles empty text', () => {
  const { root } = setup('<h1>  多   行\n标题  </h1><h2></h2>');
  const list = collectHeadings(root);
  assert.equal(list[0].text, '多 行 标题');
  assert.equal(list[1].text, '（无标题）');
});

test('collectHeadings on empty root', () => {
  const { root } = setup('<p>no headings</p>');
  assert.deepEqual(collectHeadings(root), []);
});

test('buildTocTree nests children under the nearest shallower heading', () => {
  const { root } = setup('<h1>A</h1><h2>A1</h2><h2>A2</h2><h1>B</h1><h2>B1</h2>');
  const tree = buildTocTree(collectHeadings(root));
  assert.deepEqual(
    tree.map((n) => [n.heading.text, n.children.map((c) => c.heading.text)]),
    [
      ['A', ['A1', 'A2']],
      ['B', ['B1']],
    ]
  );
});

test('buildTocTree attaches skipped levels to the nearest ancestor', () => {
  const { root } = setup('<h1>A</h1><h3>A3</h3><h2>B</h2>');
  const tree = buildTocTree(collectHeadings(root));
  assert.equal(tree.length, 1);
  assert.deepEqual(
    tree[0].children.map((c) => c.heading.text),
    ['A3', 'B']
  );
});

test('buildTocTree with leading deep heading still yields a root', () => {
  const { root } = setup('<h3>orphan</h3><h1>A</h1>');
  const tree = buildTocTree(collectHeadings(root));
  assert.deepEqual(
    tree.map((n) => n.heading.text),
    ['orphan', 'A']
  );
});

test('renderTocNav builds nested list with textContent only (no HTML injection)', () => {
  const { document, root } = setup('<h1>&lt;img src=x onerror=alert(1)&gt;</h1><h2>sub</h2>');
  const nav = document.createElement('nav');
  const tree = buildTocTree(collectHeadings(root));
  const list = renderTocNav(nav, tree, { document });

  const links = list.querySelectorAll('.toc-link');
  assert.equal(links.length, 2);
  assert.equal(links[0].textContent, '<img src=x onerror=alert(1)>');
  assert.equal(list.querySelectorAll('img').length, 0);
  assert.equal(links[0].dataset.target, root.querySelectorAll('h1')[0].id);
  assert.equal(links[0].getAttribute('href'), `#${links[0].dataset.target}`);
});

test('renderTocNav shows hierarchical numbers (1 / 1.1 / 1.2)', () => {
  const { document, root } = setup('<h1>A</h1><h3>C</h3><h2>B</h2>');
  const nav = document.createElement('nav');
  const list = renderTocNav(nav, buildTocTree(collectHeadings(root)), { document });

  const nums = [...list.querySelectorAll('.toc-num')].map((n) => n.textContent);
  // C 挂在 A 下（跳级不新开层），B 也是 A 的子项
  assert.deepEqual(nums, ['1', '1.1', '1.2']);
  // 序号与链接同属一行
  const firstRow = list.querySelector('.toc-row');
  assert.equal(firstRow.querySelector('.toc-num').nextElementSibling, firstRow.querySelector('.toc-link'));
});

test('renderTocNav numbers top-level siblings sequentially', () => {
  const { document, root } = setup('<h1>A</h1><h2>A1</h2><h1>B</h1><h2>B1</h2>');
  const nav = document.createElement('nav');
  const list = renderTocNav(nav, buildTocTree(collectHeadings(root)), { document });

  assert.deepEqual(
    [...list.querySelectorAll('.toc-num')].map((n) => n.textContent),
    ['1', '1.1', '2', '2.1']
  );
});

test('renderTocNav marks only the final item with toc-last', () => {
  const { document, root } = setup('<h1>A</h1><h2>A1</h2><h1>B</h1>');
  const nav = document.createElement('nav');
  const list = renderTocNav(nav, buildTocTree(collectHeadings(root)), { document });

  const items = [...list.querySelectorAll('li')];
  assert.equal(items.filter((li) => li.classList.contains('toc-last')).length, 1);
  assert.equal(items[items.length - 1].classList.contains('toc-last'), true);
  // 嵌套层的末尾（A1）不应被标记，否则列表中间会断线
  assert.equal(items[1].classList.contains('toc-last'), false);
});

test('renderTocNav re-render replaces the previous list', () => {
  const { document, root } = setup('<h1>A</h1><h2>B</h2>');
  const nav = document.createElement('nav');
  const first = renderTocNav(nav, buildTocTree(collectHeadings(root)), { document });
  const { root: root2 } = setup('<h1>Only</h1>');
  renderTocNav(nav, buildTocTree(collectHeadings(root2)), { document });
  assert.equal(nav.querySelectorAll('.toc-link').length, 1);
  assert.equal(nav.querySelector('.toc-link').textContent, 'Only');
  assert.ok(first.parentElement === nav);
});

// ---------- 展开态连接线标记 ----------

test('renderTocNav gives every row a marker square for the connecting line', () => {
  const { document, root } = setup('<h1>A</h1><h2>B</h2><h3>C</h3>');
  const nav = document.createElement('nav');
  const list = renderTocNav(nav, buildTocTree(collectHeadings(root)), { document });
  const rows = [...list.querySelectorAll('.toc-row')];
  assert.equal(rows.length, 3);
  // 每行一个小方块，CSS 用 .toc-list::before 把它们连起来
  rows.forEach((r) => assert.equal(r.querySelectorAll(':scope > .toc-marker').length, 1));
});

test('article nav has no collapsed-state rail element', () => {
  const { document, root } = setup('<h1>A</h1><h2>B</h2>');
  const nav = document.createElement('nav');
  renderTocNav(nav, buildTocTree(collectHeadings(root)), { document });
  assert.equal(nav.querySelector('.toc-rail'), null);
});
