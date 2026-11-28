import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../public/background.js', import.meta.url), 'utf8');
const editorUrl = 'chrome-extension://test-extension/src/editor.html';
const editor = { id: 'test-extension', url: editorUrl + '?i=123' };
const payload = { url: 'https://api.openai.com/v1/chat/completions', method: 'POST', body: '{}' };
const okFetch = async () => ({ ok: true, status: 200, text: async () => 'ok' });

function harness(fetchImpl = okFetch, options = {}) {
  const grantedOrigins = options.grantedOrigins ?? null; // null = 环境里没有 permissions API
  const containsCalls = [];
  let listener;
  const calls = [];
  const chrome = {
    runtime: {
      id: 'test-extension',
      getURL: (path) => `chrome-extension://test-extension/${path}`,
      onMessage: { addListener: (fn) => { listener = fn; } },
    },
    action: { onClicked: { addListener: () => {} } },
  };
  if (grantedOrigins) {
    chrome.permissions = {
      contains: (descriptors, cb) => {
        containsCalls.push(descriptors.origins[0]);
        cb(grantedOrigins.includes(descriptors.origins[0]));
      },
    };
  }
  runInNewContext(source, {
    URL,
    chrome,
    fetch: (...args) => { calls.push(args); return fetchImpl(...args); },
  });
  return {
    calls,
    containsCalls,
    send: (sender, data = payload) => new Promise((resolve) => {
      listener({ type: 'translate-fetch', payload: data }, sender, resolve);
    }),
  };
}

test('translation proxy only accepts the editor page of this extension', async () => {
  for (const sender of [undefined, {}, { ...editor, id: 'other' },
    { ...editor, url: 'file:///tmp/private.md', tab: { id: 1 } },
    { ...editor, url: 'https://example.com', tab: { id: 1 } },
    { ...editor, url: editorUrl + '/other' }, { id: editor.id }]) {
    const h = harness();
    assert.equal((await h.send(sender)).error, 'forbidden sender');
    assert.equal(h.calls.length, 0);
  }
  const h = harness();
  assert.equal((await h.send(editor)).ok, true);
  assert.equal(h.calls.length, 1);
});

test('translation proxy rejects method and URL credential bypasses', async () => {
  for (const override of [{ method: 'GET' },
    { url: 'https://user:pass@api.openai.com/v1' },
    { url: 'http://user:pass@localhost:3000/v1' },
    { url: 'http://user:pass@192.168.5.40:3425/v1' },
    { url: 'not a URL' }]) {
    const h = harness(okFetch, { grantedOrigins: ['http://192.168.5.40/*', 'http://localhost/*'] });
    assert.equal((await h.send(editor, { ...payload, ...override })).ok, false);
    assert.equal(h.calls.length, 0);
  }
});

test('non-http(s) schemes are hard-rejected', async () => {
  for (const url of ['ftp://localhost/v1', 'ws://localhost:3000/v1', 'file:///etc/passwd', 'data:text/plain,hi']) {
    const h = harness(okFetch, { grantedOrigins: ['http://localhost/*'] });
    assert.equal((await h.send(editor, { ...payload, url })).ok, false, url);
    assert.equal(h.calls.length, 0, url);
  }
});

test('translation proxy uses allowed headers and disables redirects and cookies', async () => {
  const h = harness();
  const response = await h.send(editor, { ...payload, headers: {
    Authorization: 'test-value', 'x-api-key': 'test-value', Cookie: 'secret', 'X-Forwarded-Host': 'evil.test' } });
  assert.equal(response.text, 'ok');
  const init = h.calls[0][1];
  assert.equal(init.redirect, 'error');
  assert.equal(init.credentials, 'omit');
  assert.deepEqual(Object.keys(init.headers).sort(), ['Authorization', 'x-api-key']);
});

test('translation proxy surfaces a failed redirect without returning success', async () => {
  const h = harness(async () => { throw new TypeError('redirect blocked'); });
  const response = await h.send(editor);
  assert.equal(response.ok, false);
  assert.equal(response.status, 0);
});

test('loopback http works without any grant', async () => {
  for (const url of [
    'http://localhost:3000/v1/chat/completions',
    'http://127.0.0.1:11434/v1/chat/completions',
    'http://127.0.0.53:8080/v1/chat/completions',
    'http://[::1]:1234/v1/chat/completions',
    'http://LOCALHOST/v1/chat/completions',
  ]) {
    const h = harness(okFetch, { grantedOrigins: [] });
    const response = await h.send(editor, { ...payload, url });
    assert.equal(response.ok, true, `should accept ${url}`);
    assert.deepEqual(h.containsCalls, [], `should not consult permissions for ${url}`);
    // 代理传回的是规范化后的 href（主机名小写、补默认端口）
    assert.equal(h.calls[0][0], new URL(url).href);
  }
});

test('ungranted hosts are rejected, keyed by port-less pattern', async () => {
  for (const [url, pattern] of [
    ['http://192.168.5.40:3425/v1/chat/completions', 'http://192.168.5.40/*'],
    ['http://10.0.0.1:11434/v1/chat/completions', 'http://10.0.0.1/*'],
    ['http://nas.internal:3000/v1/chat/completions', 'http://nas.internal/*'],
    ['http://evil.test/v1/chat/completions', 'http://evil.test/*'],
    ['https://relay.example.com/v1/chat/completions', 'https://relay.example.com/*'],
    ['https://api.openai.com.evil.test/v1', 'https://api.openai.com.evil.test/*'],
    ['https://api.openai.com:8443/v1', 'https://api.openai.com/*'],
    // URL 规范化会把 ::ffff:127.0.0.1 压缩成 ::ffff:7f00:1
    ['http://[::ffff:127.0.0.1]:3000/v1', 'http://[::ffff:7f00:1]/*'],
  ]) {
    const h = harness(okFetch, { grantedOrigins: [] });
    const response = await h.send(editor, { ...payload, url });
    assert.equal(response.ok, false, url);
    assert.match(response.error, /origin not allowed/, url);
    assert.deepEqual(h.containsCalls, [pattern], url);
    assert.equal(h.calls.length, 0, url);
  }
});

test('LAN http endpoint works once that host is granted', async () => {
  const h = harness(okFetch, { grantedOrigins: ['http://192.168.5.40/*'] });
  const url = 'http://192.168.5.40:3425/v1/chat/completions';
  const response = await h.send(editor, { ...payload, url });
  assert.equal(response.ok, true);
  assert.equal(h.calls.length, 1);
  // 端口保留在实际请求里，只是权限模式不带端口（覆盖该主机所有端口）
  assert.equal(h.calls[0][0], url);
});

test('custom https host works once granted', async () => {
  const h = harness(okFetch, { grantedOrigins: ['https://relay.example.com/*'] });
  const url = 'https://relay.example.com/v1/chat/completions';
  assert.equal((await h.send(editor, { ...payload, url })).ok, true);
  assert.equal(h.calls[0][0], url);
});

test('allowlist origins never consult permissions', async () => {
  for (const url of ['https://api.openai.com/v1/chat/completions', 'https://api.deepseek.com/chat/completions']) {
    const h = harness(okFetch, { grantedOrigins: [] });
    assert.equal((await h.send(editor, { ...payload, url })).ok, true, url);
    assert.deepEqual(h.containsCalls, [], url);
  }
});

test('background keeps the port-less pattern rule in sync with translate.js', () => {
  // 两处实现必须一致：http(s)://host/*（不含端口）
  assert.match(source, /function permissionPatternFor/);
  assert.match(source, /return `\$\{u\.protocol\}\/\/\$\{u\.hostname\}\/\*`/);
});