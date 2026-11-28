import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DB_NAME,
  HANDLE_STORE,
  DIRECTORY_KEY,
  FILE_KEY,
  canStoreHandles,
  putRecord,
  getRecord,
  removeRecord,
  saveDirectoryHandle,
  loadDirectoryHandle,
  saveFileRecord,
  loadFileRecord,
  clearAllRecords,
} from '../src/handle-store.js';

// ==========================================
// 最小 IndexedDB 假实现：够跑 openDB / put / get / delete
// ==========================================
function createFakeIndexedDb() {
  const databases = new Map();

  const fire = (request) => setTimeout(() => request.onsuccess?.(), 0);

  function makeDb(storeMap) {
    return {
      objectStoreNames: { contains: (name) => storeMap.has(name) },
      createObjectStore: (name) => storeMap.set(name, new Map()),
      transaction(name) {
        const records = storeMap.get(name) || new Map();
        const tx = {};
        // 晚于请求回调，模拟真实事务的完成时机
        setTimeout(() => tx.oncomplete?.(), 5);
        return Object.assign(tx, {
          objectStore: () => ({
            put(value, key) {
              const request = {};
              records.set(key, value);
              fire(request);
              return request;
            },
            get(key) {
              const request = { result: records.get(key) };
              fire(request);
              return request;
            },
            delete(key) {
              const request = {};
              records.delete(key);
              fire(request);
              return request;
            },
          }),
        });
      },
    };
  }

  return {
    __databases: databases,
    open(dbName) {
      const request = {};
      setTimeout(() => {
        const fresh = !databases.has(dbName);
        if (fresh) databases.set(dbName, new Map());
        request.result = makeDb(databases.get(dbName));
        if (fresh) request.onupgradeneeded?.();
        request.onsuccess?.();
      }, 0);
      return request;
    },
  };
}

function brokenIndexedDb() {
  return {
    open() {
      const request = {};
      setTimeout(() => {
        request.error = new Error('quota');
        request.onerror?.();
      }, 0);
      return request;
    },
  };
}

const withFakeDb = async (fn) => {
  globalThis.indexedDB = createFakeIndexedDb();
  try {
    return await fn();
  } finally {
    delete globalThis.indexedDB;
  }
};

test('constants describe the single-object-store layout', () => {
  assert.equal(DB_NAME, 'md-editor-handles');
  assert.equal(HANDLE_STORE, 'handles');
  assert.notEqual(DIRECTORY_KEY, FILE_KEY);
});

test('canStoreHandles reflects environment support', () => {
  delete globalThis.indexedDB;
  assert.equal(canStoreHandles(), false);
  globalThis.indexedDB = createFakeIndexedDb();
  assert.equal(canStoreHandles(), true);
  delete globalThis.indexedDB;
});

test('putRecord / getRecord / removeRecord round-trip', async () => {
  await withFakeDb(async () => {
    assert.equal(await putRecord('k', { handle: { name: 'a.md' } }), true);
    assert.deepEqual(await getRecord('k'), { handle: { name: 'a.md' } });
    assert.equal(await removeRecord('k'), true);
    assert.equal(await getRecord('k'), null);
  });
});

test('directory handle survives a save and load', async () => {
  await withFakeDb(async () => {
    const handle = { name: 'Notes', kind: 'directory' };
    assert.equal(await saveDirectoryHandle(handle), true);
    assert.equal(await loadDirectoryHandle(), handle);
  });
});

test('saving a null directory handle clears the record', async () => {
  await withFakeDb(async () => {
    await saveDirectoryHandle({ name: 'Notes' });
    assert.equal(await saveDirectoryHandle(null), true);
    assert.equal(await loadDirectoryHandle(), null);
  });
});

test('file record keeps handle, name and relative path', async () => {
  await withFakeDb(async () => {
    const handle = { name: 'a.md', kind: 'file' };
    await saveFileRecord({ handle, name: 'a.md', relativePath: 'docs' });
    assert.deepEqual(await loadFileRecord(), {
      handle,
      name: 'a.md',
      relativePath: 'docs',
    });
  });
});

test('file record falls back to the handle name and null path', async () => {
  await withFakeDb(async () => {
    const handle = { name: 'b.md' };
    await saveFileRecord({ handle });
    assert.deepEqual(await loadFileRecord(), {
      handle,
      name: 'b.md',
      relativePath: null,
    });
  });
});

test('a record without a handle is dropped', async () => {
  await withFakeDb(async () => {
    await saveFileRecord({ handle: { name: 'c.md' } });
    assert.equal(await saveFileRecord({ name: 'c.md' }), true);
    assert.equal(await loadFileRecord(), null);
    assert.equal(await saveFileRecord(null), true);
    assert.equal(await loadFileRecord(), null);
  });
});

test('clearAllRecords removes both keys', async () => {
  await withFakeDb(async () => {
    await saveDirectoryHandle({ name: 'Notes' });
    await saveFileRecord({ handle: { name: 'a.md' } });
    assert.equal(await clearAllRecords(), true);
    assert.equal(await loadDirectoryHandle(), null);
    assert.equal(await loadFileRecord(), null);
  });
});

test('missing IndexedDB degrades quietly instead of throwing', async () => {
  delete globalThis.indexedDB;
  assert.equal(await putRecord('k', 1), false);
  assert.equal(await getRecord('k'), null);
  assert.equal(await removeRecord('k'), false);
  assert.equal(await saveDirectoryHandle({ name: 'x' }), false);
  assert.equal(await loadDirectoryHandle(), null);
  assert.equal(await loadFileRecord(), null);
});

test('open errors are swallowed by the safe wrappers', async () => {
  globalThis.indexedDB = brokenIndexedDb();
  try {
    assert.equal(await putRecord('k', 1), false);
    assert.equal(await getRecord('k'), null);
    assert.equal(await loadDirectoryHandle(), null);
  } finally {
    delete globalThis.indexedDB;
  }
});