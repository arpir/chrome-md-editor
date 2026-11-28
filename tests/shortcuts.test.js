import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML, Event as LinkedomEvent } from 'linkedom';

import {
  comboFromEvent,
  DEFAULT_SHORTCUTS,
  installShortcuts,
  isEditableTarget,
  SHORTCUT_ACTIONS,
} from '../src/shortcuts.js';

const STORAGE_KEY = 'md-editor-shortcuts';

function makeStorage() {
  const store = {};
  return {
    store,
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
}

function keyEvent(props) {
  return {
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    code: '',
    key: '',
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() {},
    ...props,
  };
}

function fire(doc, props) {
  const e = keyEvent(props);
  const ev = new LinkedomEvent('keydown');
  ev.ctrlKey = e.ctrlKey;
  ev.altKey = e.altKey;
  ev.shiftKey = e.shiftKey;
  ev.metaKey = e.metaKey;
  ev.code = e.code;
  ev.key = e.key;
  ev.preventDefault = () => { e.defaultPrevented = true; ev.defaultPrevented = true; };
  ev.stopPropagation = () => {};
  doc.dispatchEvent(ev);
  return e;
}

const ctrl = (code, key) => ({ ctrlKey: true, code, key });

test('comboFromEvent normalizes modifier order and base key', () => {
  assert.equal(comboFromEvent(keyEvent({ shiftKey: true, ctrlKey: true, code: 'KeyK', key: 'k' })), 'Ctrl+Shift+K');
});

test('comboFromEvent rejects bare letters, accepts F-keys and digits', () => {
  assert.equal(comboFromEvent(keyEvent({ code: 'KeyA', key: 'a' })), null);
  assert.equal(comboFromEvent(keyEvent({ key: 'F9' })), 'F9');
  assert.equal(comboFromEvent(keyEvent({ altKey: true, code: 'Digit3', key: '3' })), 'Alt+3');
  assert.equal(comboFromEvent(keyEvent({ ctrlKey: true, code: 'Space', key: ' ' })), null);
});

test('configurable actions cover formatting, view toggle and help', () => {
  assert.deepEqual(SHORTCUT_ACTIONS.map((a) => a.id), ['bold', 'italic', 'toggleView', 'help']);
  assert.equal(DEFAULT_SHORTCUTS.toggleView, 'Ctrl+Shift+E');
  assert.equal(DEFAULT_SHORTCUTS.help, 'Ctrl+Shift+/');
});

test('punctuation keys normalize by physical position', () => {
  assert.equal(comboFromEvent(keyEvent({ shiftKey: true, code: 'Slash', key: '?' })), 'Shift+/');
  assert.equal(comboFromEvent(keyEvent({ ctrlKey: true, code: 'Comma', key: ',' })), 'Ctrl+,');
  assert.equal(comboFromEvent(keyEvent({ ctrlKey: true, shiftKey: true, code: 'BracketRight', key: '}' })), 'Ctrl+Shift+]');
  // 无修饰符的标点会被拒，否则会把正常输入吞掉
  assert.equal(comboFromEvent(keyEvent({ code: 'Slash', key: '/' })), null);
  assert.equal(comboFromEvent(keyEvent({ code: 'Period', key: '.' })), null);
});

test('installShortcuts dispatches default bindings via document keydown', () => {
  const { document } = parseHTML('<!doctype html><html><body></body></html>');
  const calls = [];
  global.localStorage = makeStorage();
  installShortcuts({ doc: document, runAction: (id) => { calls.push(id); return true; } });

  fire(document, ctrl('KeyB', 'b'));
  fire(document, ctrl('KeyI', 'i'));
  fire(document, { ctrlKey: true, shiftKey: true, code: 'KeyE', key: 'E' });
  fire(document, { ctrlKey: true, shiftKey: true, code: 'Slash', key: '?' });
  assert.deepEqual(calls, ['bold', 'italic', 'toggleView', 'help']);
});

test('new action keeps its default when old storage lacks it', () => {
  const storage = makeStorage();
  storage.store[STORAGE_KEY] = JSON.stringify({ bold: 'Ctrl+Alt+B', italic: 'Ctrl+I' });
  global.localStorage = storage;
  const { document } = parseHTML('<!doctype html><html><body></body></html>');
  const calls = [];
  const api = installShortcuts({ doc: document, runAction: (id) => { calls.push(id); return true; } });

  assert.equal(api.getBinding('toggleView'), 'Ctrl+Shift+E');
  fire(document, { ctrlKey: true, shiftKey: true, code: 'KeyE', key: 'E' });
  assert.deepEqual(calls, ['toggleView']);
});

test('customized binding replaces the old combo', () => {
  const { document } = parseHTML('<!doctype html><html><body></body></html>');
  const calls = [];
  global.localStorage = makeStorage();
  const api = installShortcuts({ doc: document, runAction: (id) => { calls.push(id); return true; } });

  api.setBinding('bold', 'Ctrl+Alt+B');
  fire(document, ctrl('KeyB', 'b'));
  assert.deepEqual(calls, []);
  fire(document, { ctrlKey: true, altKey: true, code: 'KeyB', key: 'b' });
  assert.deepEqual(calls, ['bold']);
});

test('setBinding resolves conflicts: same combo moves to the new action', () => {
  global.localStorage = makeStorage();
  const { document } = parseHTML('<!doctype html><html><body></body></html>');
  const api = installShortcuts({ doc: document, runAction: () => true });

  api.setBinding('bold', 'Ctrl+I');
  assert.equal(api.getBinding('bold'), 'Ctrl+I');
  assert.equal(api.getBinding('italic'), '');
});

test('legacy save/open bindings from old storage are ignored', () => {
  const storage = makeStorage();
  storage.store[STORAGE_KEY] = JSON.stringify({ save: 'Ctrl+S', open: 'Ctrl+Alt+O', bold: 'Ctrl+Alt+B' });
  global.localStorage = storage;
  const { document } = parseHTML('<!doctype html><html><body></body></html>');
  const calls = [];
  const api = installShortcuts({ doc: document, runAction: (id) => { calls.push(id); return true; } });

  // 已移除的动作不再存在
  assert.equal(api.getBinding('save'), '');
  assert.equal(api.getBinding('open'), '');
  // 仍保留的自定义绑定不丢
  assert.equal(api.getBinding('bold'), 'Ctrl+Alt+B');

  fire(document, ctrl('KeyS', 's'));
  fire(document, { ctrlKey: true, altKey: true, code: 'KeyO', key: 'o' });
  assert.deepEqual(calls, []);
});

test('cleared binding never triggers and survives reload', () => {
  const { document } = parseHTML('<!doctype html><html><body></body></html>');
  global.localStorage = makeStorage();
  const calls = [];
  const api = installShortcuts({ doc: document, runAction: (id) => { calls.push(id); return true; } });
  api.setBinding('bold', null);

  fire(document, ctrl('KeyB', 'b'));
  assert.deepEqual(calls, []);

  const api2 = installShortcuts({ doc: parseHTML('<!doctype html><html></html>').document, runAction: () => true });
  assert.equal(api2.getBinding('bold'), '');
});

test('resetAll restores defaults', () => {
  const { document } = parseHTML('<!doctype html><html><body></body></html>');
  global.localStorage = makeStorage();
  const api = installShortcuts({ doc: document, runAction: () => true });
  api.setBinding('bold', 'F8');
  api.resetAll();
  assert.equal(api.getBinding('bold'), DEFAULT_SHORTCUTS.bold);
});

test('every declared action has a default binding', () => {
  for (const action of SHORTCUT_ACTIONS) {
    assert.ok(DEFAULT_SHORTCUTS[action.id], `missing default for ${action.id}`);
  }
});

test('Shift-only combos yield to typing inside editable targets', () => {
  const { document } = parseHTML(
    '<!doctype html><html><body><input id="box" /><div id="plain">' +
      '<div class="cm-content" id="cm"></div></div></body></html>'
  );
  // linkedom 不把元素事件冒泡到 document，这里直接验判定本身
  assert.equal(isEditableTarget(document.getElementById('box')), true);
  assert.equal(isEditableTarget(document.getElementById('cm')), true);
  assert.equal(isEditableTarget(document.getElementById('plain')), false);
  assert.equal(isEditableTarget(document.body), false);
  assert.equal(isEditableTarget(null), false);

  // 纯 Shift 组合不含 Ctrl / Alt / Cmd，因此会被让位规则拦下
  const shiftSlash = comboFromEvent(keyEvent({ shiftKey: true, code: 'Slash', key: '?' }));
  assert.equal(shiftSlash, 'Shift+/');
  assert.equal(/(Ctrl|Alt|Cmd)\+/.test(shiftSlash), false);
  assert.equal(/(Ctrl|Alt|Cmd)\+/.test(DEFAULT_SHORTCUTS.toggleView), true);
  // 默认的使用说明快捷键带 Ctrl，在正文里也能用，不会和敲问号冲突
  assert.equal(comboFromEvent(keyEvent({ ctrlKey: true, shiftKey: true, code: 'Slash', key: '?' })), DEFAULT_SHORTCUTS.help);
});
