import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const worker = await readFile(new URL('../sw.js', import.meta.url), 'utf8');

test('worker confines cache reads, writes, and cleanup to its own app', async () => {
  const scope = 'https://boredpolymath.github.io/SpreadSignal/';
  const prefix = 'spreadsignal:' + scope + ':';
  const siblingCache = 'another-app:offline';
  const siblingUrl = 'https://boredpolymath.github.io/DebtShark/';
  const oldOwnCache = prefix + 'old';
  const caches = new Map([[oldOwnCache, new Map()], [siblingCache, new Map([
    [scope + 'index.html', new Response('FOREIGN CACHE')],
  ])]]);
  const canonical = input => new URL(typeof input === 'string' ? input : input.url, scope).href;
  const listeners = new Map();
  let online = false;
  let active = false;

  vm.runInNewContext(worker, {
    self: {
      registration: { scope },
      clients: { claim: async () => { active = true; } },
      skipWaiting: async () => {},
      addEventListener: (event, listener) => listeners.set(event, listener),
    },
    URL,
    Request: class ScopedRequest extends Request {
      constructor(input, options) { super(new URL(input, scope), options); }
    },
    Response,
    fetch: async () => {
      if (!online) throw Error('Offline');
      return new Response('NETWORK');
    },
    caches: {
      async keys() { return [...caches.keys()]; },
      async delete(name) { return caches.delete(name); },
      async open(name) {
        assert(name.startsWith(prefix), 'Opened a cache outside the app scope');
        if (!caches.has(name)) caches.set(name, new Map());
        const cache = caches.get(name);
        return {
          async addAll(files) { for (const file of files) cache.set(canonical(file), new Response('APP SHELL')); },
          async match(file) { return cache.get(canonical(file))?.clone(); },
          async put(file, response) { cache.set(canonical(file), response); },
        };
      },
      match() { assert.fail('Worker searched all caches on the origin'); },
    },
  });

  for (const name of ['install', 'activate']) {
    let task;
    listeners.get(name)({ waitUntil: promise => { task = promise; } });
    await task;
  }
  assert(active);
  assert(caches.has(siblingCache), 'Worker deleted a sibling app cache');
  assert(!caches.has(oldOwnCache), 'Worker kept an obsolete cache for this scope');

  function request(url, mode = 'navigate') {
    let response;
    listeners.get('fetch')({
      request: { method: 'GET', url, mode },
      respondWith: promise => { response = promise; },
    });
    return response;
  }

  assert.equal(request(siblingUrl), undefined);
  assert.equal(request('https://example.test/'), undefined);
  assert.equal(await (await request(scope + 'index.html')).text(), 'APP SHELL');
  assert.equal(await (await request(scope + 'data/cdc-wastewater.json', 'same-origin')).text(), 'APP SHELL');
  const cache = [...caches.entries()].find(([key]) => key.startsWith(prefix))[1];
  cache.clear();
  assert.equal((await request(scope + 'index.html')).type, 'error', 'Worker served content from a sibling cache');
  online = true;
  assert.equal(await (await request(scope + 'index.html')).text(), 'NETWORK');
  assert(cache.has(scope + 'index.html'));
});
