// ==========================================
// 快捷键自定义：默认绑定 + localStorage 持久化
// document 捕获阶段监听，编辑器内外都生效。
// 设置 UI：initShortcutModal()
// ==========================================

const STORAGE_KEY = 'md-editor-shortcuts';

export const SHORTCUT_ACTIONS = [
  { id: 'bold', label: '加粗' },
  { id: 'italic', label: '斜体' },
  { id: 'toggleView', label: '源代码 / 实时预览切换' },
  { id: 'help', label: '使用说明' },
];

export const DEFAULT_SHORTCUTS = {
  bold: 'Ctrl+B',
  italic: 'Ctrl+I',
  toggleView: 'Ctrl+Shift+E',
  help: 'Ctrl+Shift+/',
};

const MOD_ORDER = ['Ctrl', 'Alt', 'Shift', 'Cmd'];

// 标点键按未变位的物理字符归一，避开 Shift 把 / 变成 ? 的布局差异
const PUNCT_BASE = {
  Slash: '/',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backquote: '`',
};

export function loadBindings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    // 只保留当前存在的动作，丢弃旧版本遗留的绑定（如已移除的 save）
    const known = Object.keys(DEFAULT_SHORTCUTS);
    const merged = { ...DEFAULT_SHORTCUTS };
    for (const id of known) {
      if (typeof saved[id] === 'string') merged[id] = saved[id];
    }
    return merged;
  } catch {
    return { ...DEFAULT_SHORTCUTS };
  }
}

export function saveBindings(bindings) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(bindings));
}

export function resetBindings() {
  localStorage.removeItem(STORAGE_KEY);
}

/**
 * KeyboardEvent → 规范化组合键字符串，如 "Ctrl+Shift+K"、"F5"。
 * @param {{ctrlKey:boolean, altKey:boolean, shiftKey:boolean, metaKey:boolean, code:string, key:string}} e
 * @returns {string|null}
 */
export function comboFromEvent(e) {
  const mods = [];
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Cmd');

  let base = '';
  if (/^Key[A-Z]$/.test(e.code || '')) {
    base = e.code.slice(3);
  } else if (/^Digit[0-9]$/.test(e.code || '')) {
    base = e.code.slice(5);
  } else if (PUNCT_BASE[e.code]) {
    base = PUNCT_BASE[e.code];
  } else if (/^F\d{1,2}$/.test(e.key || '')) {
    base = e.key;
  }

  if (!base) return null;
  // 单 F 键可无修饰符；其余必须至少带一个修饰键
  if (!mods.length && !/^F\d{1,2}$/.test(base)) return null;
  const ordered = MOD_ORDER.filter((m) => mods.includes(m));
  return [...ordered, base].join('+');
}

/** 可输入区域：代码编辑器、输入框、WYSIWYG 预览 */
export function isEditableTarget(node) {
  if (!node || typeof node.closest !== 'function') return false;
  return !!node.closest(
    'input, textarea, select, [contenteditable="true"], [contenteditable=""], .cm-content'
  );
}

/**
 * 安装快捷键监听。setBinding 会同步写入 localStorage。
 * @param {{runAction: (id: string) => boolean}} opts
 * @returns {{setBinding: (id: string, combo: string|null) => string, getBinding: (id: string) => string, resetAll: () => void}}
 */
export function installShortcuts(opts) {
  const doc = opts.doc || globalThis.document;
  let bindings = loadBindings();

  const persist = () => saveBindings(bindings);

  const onKeyDown = (e) => {
    if (e.defaultPrevented) return;
    const combo = comboFromEvent(e);
    if (!combo) return;
    // 纯 Shift 组合（如 Shift+/ 就是 ?）在可输入区域让位于正常输入，
    // 否则正文里打不出问号；带 Ctrl / Alt / Cmd 的组合照常生效。
    if (isEditableTarget(e.target) && !/(Ctrl|Alt|Cmd)\+/.test(combo)) return;
    const actionId = Object.keys(bindings).find((id) => bindings[id] === combo);
    if (!actionId) return;
    if (opts.runAction(actionId)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  doc.addEventListener('keydown', onKeyDown, true);

  return {
    setBinding(actionId, combo) {
      if (combo) {
        // 同一组合键只能属于一个动作
        for (const id of Object.keys(bindings)) {
          if (bindings[id] === combo) bindings[id] = '';
        }
      }
      bindings[actionId] = combo || '';
      persist();
      return bindings[actionId];
    },
    getBinding(actionId) {
      return bindings[actionId] || '';
    },
    resetAll() {
      resetBindings();
      bindings = { ...DEFAULT_SHORTCUTS };
      persist();
    },
  };
}

/**
 * 快捷键设置弹窗：点击按键进入捕获，按下组合键即保存生效。
 * @param {{shortcutApi: {setBinding: Function, getBinding: Function, resetAll: Function}}} opts
 * @returns {{open: () => void, close: () => void}}
 */
export function initShortcutModal(opts) {
  const modal = document.getElementById('shortcutModal');
  const listEl = document.getElementById('shortcutList');
  if (!modal || !listEl) return { open() {}, close() {} };

  let capturingRow = null;

  const render = () => {
    listEl.textContent = '';
    for (const action of SHORTCUT_ACTIONS) {
      const row = document.createElement('div');
      row.className = 'shortcut-row';
      row.dataset.action = action.id;

      const label = document.createElement('span');
      label.className = 'shortcut-label';
      label.textContent = action.label;

      const keyBtn = document.createElement('button');
      keyBtn.type = 'button';
      keyBtn.className = 'shortcut-key';
      keyBtn.textContent = opts.shortcutApi.getBinding(action.id) || '未设置';
      keyBtn.title = '点击后按下新的组合键';

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'shortcut-clear';
      clearBtn.textContent = '×';
      clearBtn.title = '清除该快捷键';

      row.append(label, keyBtn, clearBtn);
      listEl.appendChild(row);
    }
  };

  const endCapture = () => {
    if (!capturingRow) return;
    capturingRow.classList.remove('capturing');
    capturingRow = null;
  };

  listEl.addEventListener('click', (e) => {
    const row = e.target.closest('.shortcut-row');
    if (!row) return;
    if (e.target.closest('.shortcut-key')) {
      endCapture();
      capturingRow = row;
      row.classList.add('capturing');
      row.querySelector('.shortcut-key').textContent = '按下新快捷键…';
    } else if (e.target.closest('.shortcut-clear')) {
      opts.shortcutApi.setBinding(row.dataset.action, null);
      render();
    }
  });

  // 捕获阶段拦截：录制中接 Esc 取消录制；未录制时接 Esc 关闭弹窗
  document.addEventListener(
    'keydown',
    (e) => {
      if (modal.hidden) return;
      if (!capturingRow) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        render();
        endCapture();
        return;
      }
      const combo = comboFromEvent(e);
      if (!combo) return; // 等待完整组合
      opts.shortcutApi.setBinding(capturingRow.dataset.action, combo);
      endCapture();
      render();
    },
    true
  );

  const open = () => {
    render();
    modal.hidden = false;
  };
  const close = () => {
    endCapture();
    modal.hidden = true;
  };

  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });
  document.getElementById('shortcutReset')?.addEventListener('click', () => {
    opts.shortcutApi.resetAll();
    render();
  });

  return { open, close };
}
