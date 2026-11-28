// ==========================================
// 跨标签文件认领（single writer per file）
// 每点一次扩展图标 = 一个新的编辑器标签。若两个标签都绑定同一个文件句柄，
// 后写的会把先写的静默覆盖。这里用 localStorage（同源共享）记录「谁在写哪个文件」，
// 让第二个标签只读打开，不绑句柄、不自动写盘。
// ==========================================

export const CLAIMS_KEY = 'md-editor-file-claims';

/** 心跳超过这个间隔没刷新，就当作那个标签已经关了 */
export const CLAIM_TTL_MS = 6000;

/** 心跳刷新周期，必须明显小于 CLAIM_TTL_MS */
export const CLAIM_HEARTBEAT_MS = 2000;

function storeOrDefault(store) {
  return store ?? globalThis.localStorage ?? null;
}

function readClaims(store) {
  try {
    const parsed = JSON.parse(store.getItem(CLAIMS_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeClaims(store, claims) {
  try {
    store.setItem(CLAIMS_KEY, JSON.stringify(claims));
    return true;
  } catch {
    // 配额满 / 隐私模式：宁可放弃认领，也不阻断编辑
    return false;
  }
}

/** 声明「我这个标签正在写这个文件」，兼作心跳刷新 */
export function claimFile(key, instanceId, options = {}) {
  const store = storeOrDefault(options.store);
  const now = options.now ?? Date.now();
  if (!store || !key || !instanceId) return false;

  const claims = readClaims(store);
  claims[key] = { instanceId, at: now };
  return writeClaims(store, claims);
}

/** 释放认领；只有持有者能释放，避免误删别人的记录 */
export function releaseFile(key, instanceId, options = {}) {
  const store = storeOrDefault(options.store);
  const now = options.now ?? Date.now();
  if (!store || !key) return false;

  const claims = readClaims(store);
  const record = claims[key];
  if (record && (!instanceId || record.instanceId === instanceId)) delete claims[key];
  else if (record) return false; // 不是自己的，别动
  pruneExpired(claims, now);
  return writeClaims(store, claims);
}

/** 当前活着的持有者 instanceId；无人认领或已过期返回 null */
export function claimOwner(key, options = {}) {
  const store = storeOrDefault(options.store);
  const now = options.now ?? Date.now();
  if (!store || !key) return null;

  const record = readClaims(store)[key];
  if (!record || typeof record.at !== 'number') return null;
  if (now - record.at > CLAIM_TTL_MS) return null;
  return record.instanceId || null;
}

/** 该文件是否正被「别的标签」写着 */
export function isClaimedByOther(key, instanceId, options = {}) {
  const owner = claimOwner(key, options);
  return !!owner && owner !== instanceId;
}

function pruneExpired(claims, now) {
  for (const [key, record] of Object.entries(claims)) {
    if (!record || typeof record.at !== 'number' || now - record.at > CLAIM_TTL_MS) {
      delete claims[key];
    }
  }
}

/** 清掉所有过期记录，返回清理后的表 */
export function pruneClaims(options = {}) {
  const store = storeOrDefault(options.store);
  const now = options.now ?? Date.now();
  if (!store) return {};

  const claims = readClaims(store);
  pruneExpired(claims, now);
  writeClaims(store, claims);
  return claims;
}