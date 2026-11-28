// ==========================================
// 文章导航（TOC）：纯预览模式下显示标题大纲 + 滚动高亮
// 逻辑参考 auto-toc 油猴脚本：收集标题 → 建立层级树 → 点击跳转 → 滚动时同步 active
// ==========================================

const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';
const ID_PREFIX = 'md-editor-h';
// 判定 active 标题时，距滚动容器顶部的偏移量（px）
const ACTIVE_OFFSET = 80;

/**
 * 收集预览区标题，补上稳定 id。
 * @param {HTMLElement} root
 * @returns {Array<{el: HTMLElement, level: number, text: string, id: string}>}
 */
export function collectHeadings(root) {
  if (!root) return [];
  const used = new Set();
  const list = [];

  root.querySelectorAll(HEADING_SELECTOR).forEach((el, index) => {
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim() || '（无标题）';
    const level = Number(el.tagName.slice(1)) || 1;

    // 保留作者已有的 id（供锚点链接使用），缺失或重复时补一个稳定 id
    let id = el.id;
    if (!id || used.has(id)) {
      id = `${ID_PREFIX}-${index + 1}`;
      el.id = id;
    }
    used.add(id);
    list.push({ el, level, text, id });
  });

  return list;
}

/**
 * 扁平标题列表 → 嵌套树。跳级标题（如 h1 → h3）挂在最近祖先下。
 * @param {Array<{level: number}>} headings
 * @returns {Array<{heading: object, children: Array}>}
 */
export function buildTocTree(headings) {
  const roots = [];
  const stack = [];

  headings.forEach((heading) => {
    const node = { heading, children: [] };
    while (stack.length && stack[stack.length - 1].heading.level >= heading.level) {
      stack.pop();
    }
    if (stack.length) {
      stack[stack.length - 1].children.push(node);
    } else {
      roots.push(node);
    }
    stack.push(node);
  });

  return roots;
}

function createItem(node, documentImpl, number) {
  const li = documentImpl.createElement('li');
  const row = documentImpl.createElement('div');
  row.className = 'toc-row';
  row.dataset.level = String(node.heading.level);
  row.dataset.number = number;

  const link = documentImpl.createElement('a');
  link.className = 'toc-link';
  link.href = `#${node.heading.id}`;
  link.dataset.target = node.heading.id;
  link.title = node.heading.text;
  link.textContent = node.heading.text; // textContent：不解析 HTML

  const marker = documentImpl.createElement('span');
  marker.className = 'toc-marker';

  const num = documentImpl.createElement('span');
  num.className = 'toc-num';
  num.textContent = number;

  row.append(num, link, marker);
  li.appendChild(row);

  if (node.children.length) {
    const ul = documentImpl.createElement('ul');
    ul.className = 'toc-children';
    node.children.forEach((child, i) =>
      ul.appendChild(createItem(child, documentImpl, `${number}.${i + 1}`))
    );
    li.appendChild(ul);
  }

  return li;
}

/**
 * 渲染导航列表。
 * @param {HTMLElement} navEl 目标容器（内部 <ul> 会被替换）
 * @param {Array} tree buildTocTree 的结果
 * @param {{document?: Document}} [dom]
 */
export function renderTocNav(navEl, tree, dom = {}) {
  const documentImpl = dom.document || document;
  const list = navEl.querySelector(':scope > ul') || documentImpl.createElement('ul');
  list.className = 'toc-list';
  list.textContent = '';
  // 层级编号：1 / 1.1 / 1.2 / 2 / 2.1 …
  tree.forEach((node, i) => list.appendChild(createItem(node, documentImpl, String(i + 1))));
  if (!list.parentElement) navEl.appendChild(list);

  // 只去掉全文最后一个条目的分隔线，避免嵌套层末尾在列表中间造成断线
  const allItems = list.querySelectorAll('li');
  const last = allItems[allItems.length - 1];
  if (last) last.classList.add('toc-last');

  return list;
}

/**
 * 当前视口顶部的标题索引（用于高亮）。
 * 用 rect 计算，不依赖 offsetParent。
 * 滚到底部时直接取最后一个标题，避免末尾短章节无法高亮。
 * @param {Array<{el: HTMLElement}>} headings 按文档顺序
 * @param {HTMLElement} scrollContainer
 * @param {number} [offset]
 * @returns {number} 索引；无标题时 -1
 */
export function findActiveIndex(headings, scrollContainer, offset = ACTIVE_OFFSET) {
  if (!headings.length) return -1;
  const atBottom =
    scrollContainer.scrollTop + scrollContainer.clientHeight >=
    scrollContainer.scrollHeight - 4;
  if (atBottom) return headings.length - 1;

  const containerTop = scrollContainer.getBoundingClientRect().top;
  let active = 0;
  for (let i = 0; i < headings.length; i++) {
    const top = headings[i].el.getBoundingClientRect().top - containerTop;
    if (top <= offset) active = i;
    else break;
  }
  return active;
}

/**
 * 高亮对应条目，并把导航面板滚到该项可见。
 * 祖先条目加 active-path（可单独样式），active 只标当前项。
 * 手动计算 scrollTop，避免 scrollIntoView 带动整页滚动。
 */
export function setActiveLink(list, headings, index) {
  if (!list) return;
  const links = list.querySelectorAll('.toc-link');
  list.querySelectorAll('li.active, li.active-path').forEach((li) => {
    li.classList.remove('active', 'active-path');
  });

  const link = index >= 0 ? links[index] : null;
  if (!link) return;

  const li = link.closest('li');
  if (!li) return;
  li.classList.add('active');

  let parent = li.parentElement;
  while (parent && parent !== list) {
    if (parent.tagName === 'LI') parent.classList.add('active-path');
    parent = parent.parentElement;
  }

  const nav = list.parentElement;
  if (nav && nav.scrollHeight > nav.clientHeight) {
    const navTop = nav.getBoundingClientRect().top;
    const liTop = li.getBoundingClientRect().top - navTop;
    if (liTop < 8) {
      nav.scrollTop += liTop - 8;
    } else if (liTop + li.offsetHeight > nav.clientHeight - 8) {
      nav.scrollTop += liTop + li.offsetHeight - nav.clientHeight + 8;
    }
  }
}

/**
 * 在预览容器上安装文章导航。重复调用会先清理旧监听。
 * @param {{
 *   previewContainer: HTMLElement,
 *   navEl: HTMLElement,
 *   scrollContainer?: HTMLElement,
 * }} opts
 * @returns {{refresh: () => void, destroy: () => void}}
 */
export function createArticleNav(opts) {
  const { previewContainer, navEl } = opts;
  const scrollContainer = opts.scrollContainer || previewContainer;
  if (!previewContainer || !navEl) {
    return { refresh() {}, destroy() {} };
  }

  let headings = [];
  let list = null;
  let lastIndex = -1;
  let raf = 0;

  const refresh = () => {
    headings = collectHeadings(previewContainer);
    list = renderTocNav(navEl, buildTocTree(headings));
    navEl.classList.toggle('toc-empty', headings.length === 0);
    lastIndex = -1;
    sync();
  };

  const sync = () => {
    if (!list) return;
    const index = findActiveIndex(headings, scrollContainer);
    if (index === lastIndex) return;
    lastIndex = index;
    setActiveLink(list, headings, index);
  };

  const onScroll = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      sync();
    });
  };

  const onClick = (event) => {
    const link = event.target.closest && event.target.closest('.toc-link');
    if (!link) return;
    event.preventDefault();
    const target = previewContainer.querySelector(
      `#${CSS.escape(link.dataset.target || '')}`
    );
    if (!target) return;
    const containerTop = scrollContainer.getBoundingClientRect().top;
    const targetTop = target.getBoundingClientRect().top - containerTop;
    scrollContainer.scrollTo({
      top: Math.max(0, scrollContainer.scrollTop + targetTop - 12),
      behavior: 'smooth',
    });
  };

  scrollContainer.addEventListener('scroll', onScroll, { passive: true });
  navEl.addEventListener('click', onClick);

  return {
    refresh,
    destroy() {
      scrollContainer.removeEventListener('scroll', onScroll);
      navEl.removeEventListener('click', onClick);
      if (raf) cancelAnimationFrame(raf);
    },
  };
}
