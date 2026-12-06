// PoB2 host lifecycle: a host killed after a timeout must not fail the next host's requests.
// Run: npm run test:worker
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { PobWorker } = require('../main/src/pob/pob-worker.cjs');
const { resolveSystemLuaCandidates, validatePobPath } = require('../main/src/pob/pob-discovery.cjs');
const { LuaHost } = require('../main/src/pob/lua-host.cjs');

let checked = 0;
let errors = 0;
const test = async (name, fn) => {
  checked++;
  try {
    await fn();
  } catch (err) {
    errors++;
    console.error(`FALHOU: ${name}\n  ${err.message}`);
  }
};

/** Worker whose hosts are fake: `answers(n)` says whether host number n replies to requests. */
function fakeWorker(answers, crashAfterMs = 0) {
  let spawned = 0;
  class FakeWorker extends PobWorker {
    _spawnHostProcess() {
      const n = ++spawned;
      const child = new EventEmitter();
      child.send = (msg) => {
        if (answers(n)) setTimeout(() => child.emit('message', { id: msg.id, ok: true, data: {} }), 20);
        if (crashAfterMs) setTimeout(() => child.emit('exit', 1, null), crashAfterMs);
      };
      child.kill = () => setTimeout(() => child.emit('exit', null, 'SIGTERM'), 5);
      return child;
    }
  }
  return new FakeWorker(os.tmpdir());
}

const stopIdle = (w) => w.idleTimer && clearTimeout(w.idleTimer);

await test('the late exit of a killed host does not fail the next request', async () => {
  const w = fakeWorker((n) => n > 1);
  const first = w.request('ping', {}, 50);
  const second = w.request('ping', {}, 1000);
  assert.equal((await first).ok, false);
  assert.equal((await second).ok, true);
  stopIdle(w);
});

await test('a host that really crashes still fails its request', async () => {
  const w = fakeWorker(() => false, 10);
  const res = await w.request('ping', {}, 1000);
  assert.equal(res.ok, false);
  assert.equal(res.code, 'WORKER_UNHEALTHY');
  stopIdle(w);
});

await test('resolveSystemLuaCandidates returns platform LuaJIT candidates and respects POB2_LUA_LIB', async () => {
  assert.deepEqual(resolveSystemLuaCandidates({}, 'linux'), ['libluajit-5.1.so.2', 'libluajit-5.1.so']);
  assert.deepEqual(resolveSystemLuaCandidates({}, 'darwin'), ['libluajit-5.1.dylib']);
  assert.deepEqual(resolveSystemLuaCandidates({ POB2_LUA_LIB: '/custom/libluajit.so' }, 'linux'), [
    '/custom/libluajit.so',
    'libluajit-5.1.so.2',
    'libluajit-5.1.so',
  ]);
  assert.deepEqual(resolveSystemLuaCandidates({ POB2_LUA_LIB: 'libluajit-5.1.so.2' }, 'linux'), [
    'libluajit-5.1.so.2',
    'libluajit-5.1.so',
  ]);
});

await test('validatePobPath only requires lua51.dll on Windows', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-pob-val-'));
  try {
    for (const rel of ['Launch.lua', 'Modules/Main.lua', 'Modules/Build.lua', 'Data/ModItem.lua', 'lua/xml.lua']) {
      const full = path.join(tmpDir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, '-- stub\n');
    }
    const res = validatePobPath(tmpDir);
    if (process.platform === 'win32') {
      assert.equal(res.valid, false);
      assert.ok(res.details?.missing?.includes('lua51.dll'));
    } else {
      assert.equal(res.valid, true);
      assert.ok(res.luaLib);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

if (process.env.POB2_PATH) {
  await test('LuaHost boots and answers ping with configured POB2_PATH', async () => {
    const host = new LuaHost(process.env.POB2_PATH);
    try {
      host.boot();
      const res = host.dispatchBridge('ping', {});
      assert.equal(res.pong, true);
      assert.equal(res.healthy, true);
    } finally {
      host.close();
    }
  });
}

console.log(errors ? `\n${errors} de ${checked} testes falharam.` : `motor do PoB2: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
