// ==========================================
// IndexedDB 句柄保管
// FileSystemHandle 只能用结构化克隆存进 IndexedDB（chrome.storage 存不了）。
// 存了句柄，Chrome 122+ 才会在下次访问时给出「每次访问都允许」的持久权限提示，
// 命中持久授权后重启浏览器也不再弹「允许此网站修改文件？」。
// ==========================================

export const DB_NAME = 'md-editor-handles';
export const DB_VERSION = 1;
export const HANDLE_STORE = 'handles';
export const DIRECTORY_KEY = 'directory';
export const FILE_KEY = 'file';

function idbFactory() {
  const db = globalThis.indexedDB;
  return db && typeof db.open === 'function' ? db : null;
}

/** 当前环境是否支持句柄保管 */
export function canStoreHandles() {
  return idbFactory() !== null;
}

function openDb(factory) {
  return new Promise((resolve, reject) => {
    const request = factory.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const idb = request.result;
      if (!idb.objectStoreNames.contains(HANDLE_STORE)) {
        idb.createObjectStore(HANDLE_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('IndexedDB 被其他标签页占用'));
  });
}

async function run(mode, requestFn) {
  const factory = idbFactory();
  if (!factory) throw new Error('IndexedDB 不可用');

  const idb = await openDb(factory);
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(HANDLE_STORE, mode);
    const store = tx.objectStore(HANDLE_STORE);
    const request = requestFn(store);

    let value;
    if (request) {
      request.onsuccess = () => {
        value = request.result;
      };
      request.onerror = () => reject(request.error);
    }
    tx.oncomplete = () => resolve(value);
    tx.onabort = () => reject(tx.error || new Error('事务中止'));
    tx.onerror = () => reject(tx.error);
  });
}

/** 原语：写入 / 读取 / 删除，失败时返回安全默认值，不抛异常 */
export async function putRecord(key, value) {
  try {
    await run('readwrite', (store) => store.put(value, key));
    return true;
  } catch {
    return false;
  }
}

export async function getRecord(key) {
  try {
    return (await run('readonly', (store) => store.get(key))) ?? null;
  } catch {
    return null;
  }
}

export async function removeRecord(key) {
  try {
    await run('readwrite', (store) => store.delete(key));
    return true;
  } catch {
    return false;
  }
}

/** 传 null 即清除已存的文件夹句柄 */
export function saveDirectoryHandle(handle) {
  return handle ? putRecord(DIRECTORY_KEY, handle) : removeRecord(DIRECTORY_KEY);
}

export function loadDirectoryHandle() {
  return getRecord(DIRECTORY_KEY);
}

/**
 * 记录上次编辑的文件：{ handle, name, relativePath }
 * 传 null 即清除。
 */
export function saveFileRecord(record) {
  return record?.handle
    ? putRecord(FILE_KEY, {
        handle: record.handle,
        name: record.name || record.handle.name || 'untitled.md',
        relativePath: record.relativePath || null,
      })
    : removeRecord(FILE_KEY);
}

export function loadFileRecord() {
  return getRecord(FILE_KEY);
}

/** 换文件夹或卸载场景：清掉全部记录 */
export async function clearAllRecords() {
  await Promise.all([removeRecord(DIRECTORY_KEY), removeRecord(FILE_KEY)]);
  return true;
}