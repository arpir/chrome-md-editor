import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CLAIMS_KEY,
  CLAIM_TTL_MS,
  CLAIM_HEARTBEAT_MS,
  claimFile,
  releaseFile,
  claimOwner,
  isClaimedByOther,
  pruneClaims,
} from '../src/file-claims.js';

function makeStore(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

const readRaw = (store) => JSON.parse(store.getItem(CLAIMS_KEY) || '{}');

test('heartbeat window is safely inside the TTL', () => {
  assert.ok(CLAIM_HEARTBEAT_MS < CLAIM_TTL_MS / 2);
});

test('a claimed file blocks other tabs but not its owner', () => {
  const store = makeStore();
  claimFile('Notes::a.md', 'tab-A', { store });

  assert.equal(isClaimedByOther('Notes::a.md', 'tab-A', { store }), false);
  assert.equal(isClaimedByOther('Notes::a.md', 'tab-B', { store }), true);
  assert.equal(isClaimedByOther('Notes::b.md', 'tab-B', { store }), false);
});

test('claims expire so a crashed tab stops blocking', () => {
  const store = makeStore();
  claimFile('Notes::a.md', 'tab-A', { store, now: 1_000 });

  assert.equal(claimOwner('Notes::a.md', { store, now: 1_000 + CLAIM_TTL_MS - 1 }), 'tab-A');
  assert.equal(claimOwner('Notes::a.md', { store, now: 1_000 + CLAIM_TTL_MS + 1 }), null);
  assert.equal(isClaimedByOther('Notes::a.md', 'tab-B', { store, now: 1_000 + CLAIM_TTL_MS + 1 }), false);
});

test('re-claiming refreshes the timestamp (heartbeat)', () => {
  const store = makeStore();
  claimFile('Notes::a.md', 'tab-A', { store, now: 1_000 });
  claimFile('Notes::a.md', 'tab-A', { store, now: 4_000 });
  assert.equal(readRaw(store)['Notes::a.md'].at, 4_000);
  assert.equal(claimOwner('Notes::a.md', { store, now: 6_500 }), 'tab-A');
});

test('only the owner can release a claim', () => {
  const store = makeStore();
  claimFile('Notes::a.md', 'tab-A', { store });

  assert.equal(releaseFile('Notes::a.md', 'tab-B', { store }), false);
  assert.equal(claimOwner('Notes::a.md', { store }), 'tab-A');

  assert.equal(releaseFile('Notes::a.md', 'tab-A', { store }), true);
  assert.equal(claimOwner('Notes::a.md', { store }), null);
});

test('pruneClaims drops expired records and keeps live ones', () => {
  const store = makeStore();
  claimFile('Notes::a.md', 'tab-A', { store, now: 1_000 });
  claimFile('Notes::b.md', 'tab-B', { store, now: 9_000 });

  const left = pruneClaims({ store, now: 10_000 });
  assert.deepEqual(Object.keys(left), ['Notes::b.md']);
  assert.deepEqual(Object.keys(readRaw(store)), ['Notes::b.md']);
});

test('corrupt storage is treated as empty instead of throwing', () => {
  const store = makeStore({ [CLAIMS_KEY]: '{ not json' });
  assert.equal(claimOwner('Notes::a.md', { store }), null);
  assert.equal(isClaimedByOther('Notes::a.md', 'tab-B', { store }), false);
  assert.equal(claimFile('Notes::a.md', 'tab-A', { store }), true);
  assert.equal(claimOwner('Notes::a.md', { store }), 'tab-A');
});

test('missing store or args degrades quietly', () => {
  assert.equal(claimFile('k', 'a', { store: null }), false);
  assert.equal(releaseFile('k', 'a', { store: null }), false);
  assert.equal(claimOwner('k', { store: null }), null);
  assert.equal(isClaimedByOther('k', 'a', { store: null }), false);
  assert.deepEqual(pruneClaims({ store: null }), {});

  const store = makeStore();
  assert.equal(claimFile('', 'tab-A', { store }), false);
  assert.equal(claimFile('k', '', { store }), false);
});

test('write failures (quota / private mode) never throw', () => {
  const store = {
    getItem: () => null,
    setItem: () => { throw new Error('QuotaExceededError'); },
    removeItem: () => {},
  };
  assert.equal(claimFile('k', 'tab-A', { store }), false);
  assert.equal(releaseFile('k', 'tab-A', { store }), false); // 写入失败静默返回 false
});