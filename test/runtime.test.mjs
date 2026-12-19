import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const extension = JSON.parse(await readFile(new URL('../EzoicGameSDK.json', import.meta.url)));
const scripts = new Map(extension.eventsFunctions.map(f => [f.name, new vm.Script(f.events[0].inlineCode.join('\n'), { filename: f.name })]));
const flush = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

function fixture({ fallback = false, scale = 0.35, volume = 23, missing = false } = {}) {
  const unloads = [];
  const calls = [];
  const reasons = new Set(['player-muted']);
  let currentVolume = volume, muted = 0, unmuted = 0, scaleWrites = 0;
  const sound = { getGlobalVolume: () => currentVolume, setGlobalVolume: value => { currentVolume = value; } };
  if (!fallback) Object.assign(sound, {
    muteEverything(reason) { reasons.add(reason); muted++; },
    unmuteEverything(reason) { reasons.delete(reason); unmuted++; },
  });
  const game = {};
  function makeScene(initialScale = scale) {
    let currentScale = initialScale;
    const time = { getTimeScale: () => currentScale, setTimeScale: value => { currentScale = value; scaleWrites++; } };
    return { getGame: () => game, getTimeManager: () => time, getSoundManager: () => sound };
  }
  const scene = makeScene();
  const sdk = {
    mode: 'live', ready: false, destroy() {},
    async init(options) {
      calls.push(['init', options]); this.ready = true; this.mode = options.mode;
      return { mode: options.mode, simulated: options.mode === 'test', environment: options.mode === 'test' ? 'local' : 'ezoic' };
    },
  };
  for (const method of ['commercialBreak', 'rewardedBreak', 'showBanner', 'hideBanner', 'gameplayStart', 'gameplayStop']) {
    sdk[method] = options => { calls.push([method, options]); return Promise.resolve({ success: true, rewarded: false }); };
  }
  const scriptsLoaded = [];
  const timers = new Map();
  let timerID = 0;
  const context = vm.createContext({
    EzGameSDK: missing ? undefined : sdk, URL,
    gdjs: { registerRuntimeSceneUnloadedCallback: callback => unloads.push(callback) },
    document: { createElement: () => ({ remove() { this.removed = true; } }), head: { appendChild: script => scriptsLoaded.push(script) } },
    setTimeout: callback => { const id = ++timerID; timers.set(id, callback); return id; },
    clearTimeout: id => timers.delete(id),
  });
  function invoke(name, args = {}, target = scene) {
    let count = 0;
    const done = deferred();
    const result = { get count() { return count; }, done: done.promise };
    context.runtimeScene = target;
    context.eventsFunctionContext = { getArgument: name => args[name], task: { resolve() { count++; done.resolve(); } } };
    scripts.get(name).runInContext(context);
    return result;
  }
  function query(name, target = scene) {
    context.runtimeScene = target;
    context.eventsFunctionContext = {};
    scripts.get(name).runInContext(context);
    return context.eventsFunctionContext.returnValue;
  }
  invoke('onFirstSceneLoaded');
  return { scene, sdk, sound, context, calls, reasons, makeScene, invoke, query, scriptsLoaded, timers,
    unload: target => unloads.forEach(callback => callback(target || scene)),
    get volume() { return currentVolume; }, get muted() { return muted; }, get unmuted() { return unmuted; },
    get scaleWrites() { return scaleWrites; }, get unloadCount() { return unloads.length; },
  };
}
async function ready(f, mode = 'test') {
  const task = f.invoke('Init', { Mode: mode }); await task.done; assert.equal(task.count, 1); assert.equal(f.query('IsReady'), true);
}

test('native sample arguments reach loader and rewarded actions', async () => {
  const project = JSON.parse(await readFile(new URL('../examples/game.json', import.meta.url)));
  const f = fixture();
  const invokeNative = action => {
    const name = action.type.value.split('::')[1];
    const fn = extension.eventsFunctions.find(fn => fn.name === name);
    const args = Object.fromEntries(fn.parameters.map((p, i) => [p.name, JSON.parse(action.parameters[i + 1] || 'null')]));
    return f.invoke(name, args);
  };
  const init = invokeNative(project.layouts[0].events[0].actions[0]); await init.done;
  assert.equal(f.query('IsReady'), true); assert.equal(f.query('Mode'), 'test');
  let requestedReward;
  f.sdk.rewardedBreak = options => { requestedReward = options.rewardName; return { success: true, rewarded: true }; };
  const reward = invokeNative(project.layouts[0].events[2].actions[0]); await reward.done;
  assert.equal(requestedReward, '10 points'); assert.equal(f.query('RewardGranted'), true);
});

test('explicit test and live initialization diagnostics', async () => {
  for (const mode of ['test', 'live']) {
    const f = fixture(); await ready(f, mode);
    assert.equal(f.query('Mode'), mode);
    assert.equal(f.query('Environment'), mode === 'test' ? 'local' : 'ezoic');
    assert.equal(f.calls[0][1].mode, mode);
    const task = f.invoke('Init', { Mode: mode === 'test' ? 'live' : 'test' }); await task.done;
    assert.equal(f.query('LastError'), 'modeLocked'); assert.equal(f.calls.length, 1);
  }
});
test('missing and old SDKs fail closed without invoking init', async () => {
  for (const sdk of [undefined, { init() { throw new Error('must not call'); } }]) {
    const f = fixture(); f.context.EzGameSDK = sdk;
    const task = f.invoke('Init', { Mode: 'live' }); await task.done;
    assert.equal(task.count, 1); assert.equal(f.query('IsReady'), false); assert.equal(f.query('LastError'), 'incompatibleSDK');
  }
});
test('invalid mode and unavailable live initialization settle once', async () => {
  const f = fixture();
  let task = f.invoke('Init', { Mode: 'automatic' }); await task.done;
  assert.equal(f.query('LastError'), 'invalidMode'); assert.equal(f.calls.length, 0);
  f.sdk.init = async () => ({ mode: 'live', environment: 'unavailable', simulated: false, error: 'noParent' });
  task = f.invoke('Init', { Mode: 'live' }); await task.done;
  assert.equal(f.query('LastError'), 'noParent'); assert.equal(f.query('IsReady'), false); assert.equal(task.count, 1);
});
test('init throw settles task and clears busy', async () => {
  const f = fixture(); f.sdk.init = () => { throw new Error('init failed'); };
  const task = f.invoke('Init', { Mode: 'test' }); await task.done;
  assert.equal(task.count, 1); assert.equal(f.query('LastError'), 'init failed'); assert.equal(f.query('IsBusy'), false);
});
test('pause starts on core signal and restores exact scale and owned mute', async () => {
  const f = fixture(); await ready(f);
  const pending = deferred(); let start;
  f.sdk.rewardedBreak = options => { start = options.onStart; return pending.promise; };
  const task = f.invoke('RewardedBreak', { RewardName: 'coins' }); await flush();
  assert.equal(f.query('IsBreakActive'), true); assert.equal(f.scene.getTimeManager().getTimeScale(), 0.35); assert.equal(f.muted, 0);
  start(); start();
  assert.equal(f.scene.getTimeManager().getTimeScale(), 0); assert.equal(f.muted, 1); assert.equal(f.reasons.size, 2);
  pending.resolve({ success: true, rewarded: true }); await task.done;
  assert.equal(f.scene.getTimeManager().getTimeScale(), 0.35); assert.deepEqual([...f.reasons], ['player-muted']);
  assert.equal(f.volume, 23); assert.equal(f.unmuted, 1); assert.equal(f.query('RewardGranted'), true); assert.equal(task.count, 1);
  assert.equal(f.query('IsBreakActive'), false);
});
test('old engine fallback restores zero scale and exact low volume', async () => {
  const f = fixture({ fallback: true, scale: 0, volume: 17 }); await ready(f);
  const pending = deferred();
  f.sdk.commercialBreak = options => { options.onStart(); return pending.promise; };
  const task = f.invoke('CommercialBreak'); await flush(); assert.equal(f.volume, 0);
  pending.resolve({ success: false, error: 'noFill' }); await task.done;
  assert.equal(f.volume, 17); assert.equal(f.scene.getTimeManager().getTimeScale(), 0); assert.equal(f.query('LastError'), 'noFill');
});
test('no-fill and late start never pause or mute', async () => {
  const f = fixture(); await ready(f); let start;
  f.sdk.commercialBreak = options => { start = options.onStart; return { success: false, error: 'noFill' }; };
  const task = f.invoke('CommercialBreak'); await task.done;
  start(); await flush();
  assert.equal(f.scaleWrites, 0); assert.equal(f.muted, 0); assert.equal(task.count, 1);
});
test('rejected visible break restores state and suppresses reward', async () => {
  const f = fixture(); await ready(f);
  f.sdk.rewardedBreak = options => { options.onStart(); return Promise.reject(new Error('transport failed')); };
  const task = f.invoke('RewardedBreak'); await task.done;
  assert.equal(f.scene.getTimeManager().getTimeScale(), 0.35); assert.equal(f.unmuted, 1);
  assert.equal(f.query('RewardGranted'), false); assert.equal(f.query('LastError'), 'transport failed'); assert.equal(task.count, 1);
});
for (const [name, result, error] of [
  ['early close', { success: true, rewarded: false }, ''],
  ['failed reward', { success: false, rewarded: true, error: 'failed' }, 'failed'],
  ['missing reward', { success: true }, 'invalidResult'],
  ['truthy reward', { success: true, rewarded: 'yes' }, 'invalidResult'],
  ['truthy success', { success: 1, rewarded: true }, 'invalidResult'],
  ['null', null, 'invalidResult'],
]) test(name + ' never grants a reward', async () => {
  const f = fixture(); await ready(f); f.sdk.rewardedBreak = () => result;
  const task = f.invoke('RewardedBreak'); await task.done;
  assert.equal(f.query('RewardGranted'), false); assert.equal(f.query('LastError'), error); assert.equal(task.count, 1);
});
test('overlapping breaks reject across scenes without resnapshotting', async () => {
  const f = fixture(); await ready(f);
  const pending = deferred(); let calls = 0;
  f.sdk.rewardedBreak = options => { calls++; options.onStart(); return pending.promise; };
  const first = f.invoke('RewardedBreak'); await flush();
  const other = f.makeScene(0.6); const second = f.invoke('RewardedBreak', {}, other); await second.done;
  assert.equal(calls, 1); assert.equal(f.query('LastError', other), 'busy'); assert.equal(f.muted, 1);
  pending.resolve({ success: true, rewarded: true }); await first.done;
  assert.equal(f.scene.getTimeManager().getTimeScale(), 0.35); assert.equal(other.getTimeManager().getTimeScale(), 0.6);
});
test('scene unload restores immediately, settles once, and invalidates late rewards', async () => {
  const f = fixture(); await ready(f); const pending = deferred(); let start;
  f.sdk.rewardedBreak = options => { start = options.onStart; start(); return pending.promise; };
  const task = f.invoke('RewardedBreak'); await flush(); f.unload(); await task.done;
  assert.equal(f.scene.getTimeManager().getTimeScale(), 0.35); assert.equal(f.unmuted, 1);
  const replacement = f.makeScene(0.8);
  const blocked = f.invoke('CommercialBreak', {}, replacement); await blocked.done;
  assert.equal(f.query('LastError', replacement), 'busy');
  start(); pending.resolve({ success: true, rewarded: true }); await flush();
  assert.equal(task.count, 1); assert.equal(f.query('RewardGranted'), false); assert.equal(f.query('RewardGranted', replacement), false);
  assert.equal(f.query('LastError'), 'sceneUnloaded'); assert.equal(f.query('LastError', replacement), 'busy');
  assert.equal(f.query('IsBreakActive'), false); assert.equal(f.muted, 1);
});
test('unload before core start prevents later pause', async () => {
  const f = fixture(); await ready(f); const pending = deferred(); let start;
  f.sdk.commercialBreak = options => { start = options.onStart; return pending.promise; };
  const task = f.invoke('CommercialBreak'); await flush(); f.unload(); await task.done; start();
  pending.resolve({ success: true }); await flush();
  assert.equal(f.scaleWrites, 0); assert.equal(f.muted, 0); assert.equal(task.count, 1);
});
test('pause failure still restores partial state and waits for core completion', async () => {
  const f = fixture(); await ready(f); const pending = deferred();
  f.sound.muteEverything = () => { throw new Error('mute failed'); };
  f.sdk.rewardedBreak = options => { options.onStart(); return pending.promise; };
  const task = f.invoke('RewardedBreak'); await flush();
  assert.equal(task.count, 0); assert.equal(f.query('IsBreakActive'), true);
  pending.resolve({ success: true, rewarded: true }); await task.done;
  assert.equal(f.scene.getTimeManager().getTimeScale(), 0.35); assert.equal(f.query('LastError'), 'mute failed'); assert.equal(f.query('RewardGranted'), false);
});
test('core without retirement capability is rejected before init', async () => {
  const f = fixture(); delete f.sdk.destroy;
  await f.invoke('Init', { Mode: 'test' }).done;
  assert.equal(f.query('IsReady'), false); assert.equal(f.calls.length, 0);
  assert.equal(f.query('RewardGranted'), false);
});
test('missing or false simulation diagnostics cannot enable test ads', async () => {
  for (const simulated of [undefined, false]) {
    const f = fixture();
    f.sdk.init = async () => ({ mode: 'test', environment: 'local', simulated });
    await f.invoke('Init', { Mode: 'test' }).done;
    assert.equal(f.query('IsReady'), false);
    await f.invoke('RewardedBreak').done;
    assert.equal(f.query('RewardGranted'), false); assert.equal(f.calls.length, 0);
  }
});
test('banner and gameplay actions delegate without pausing', async () => {
  const f = fixture(); await ready(f);
  for (const name of ['ShowBanner', 'HideBanner', 'GameplayStart', 'GameplayStop']) {
    const task = f.invoke(name, { Anchor: 'top' }); await task.done;
    assert.equal(task.count, 1); assert.equal(f.query('WasSuccessful'), true);
  }
  assert.deepEqual(f.calls.slice(1).map(c => c[0]), ['showBanner', 'hideBanner', 'gameplayStart', 'gameplayStop']);
  assert.equal(f.calls[1][1].anchor, 'top'); assert.equal(f.scaleWrites, 0);
});
test('actions before init settle and report notReady', async () => {
  const f = fixture(); const task = f.invoke('RewardedBreak'); await task.done;
  assert.equal(task.count, 1); assert.equal(f.query('LastError'), 'notReady');
});
test('repeated lifecycle setup registers only one unload callback', () => {
  const f = fixture(); f.invoke('onFirstSceneLoaded'); assert.equal(f.unloadCount, 1);
});
test('bounded loader reports timeout and clears callbacks', async () => {
  const f = fixture({ missing: true });
  const task = f.invoke('LoadSDK', { URL: 'https://www.ezojs.com/ezoic/gamesdk.js', Mode: 'test' }); await flush();
  assert.equal(f.scriptsLoaded.length, 1); const script = f.scriptsLoaded[0];
  [...f.timers.values()][0](); await task.done;
  assert.equal(f.query('LastError'), 'sdkLoadTimeout'); assert.equal(f.query('IsBusy'), false);
  assert.equal(script.removed, true); assert.equal(script.onload, null); assert.equal(task.count, 1);
});
test('loader initializes the loaded shared core', async () => {
  const f = fixture({ missing: true });
  const task = f.invoke('LoadSDK', { URL: 'https://www.ezojs.com/ezoic/gamesdk.js', Mode: 'test' }); await flush();
  f.context.EzGameSDK = f.sdk; f.scriptsLoaded[0].onload(); await task.done;
  assert.equal(f.query('IsReady'), true); assert.equal(f.timers.size, 0); assert.equal(task.count, 1);
});
test('loader rejects insecure URL and network failure', async () => {
  const f = fixture({ missing: true });
  let task = f.invoke('LoadSDK', { URL: 'http://example.com/sdk.js', Mode: 'test' }); await task.done;
  assert.equal(f.query('LastError'), 'invalidSDKURL'); assert.equal(f.scriptsLoaded.length, 0);
  task = f.invoke('LoadSDK', { URL: 'https://example.com/sdk.js', Mode: 'test' }); await flush();
  f.scriptsLoaded[0].onerror(); await task.done;
  assert.equal(f.query('LastError'), 'sdkLoadFailed'); assert.equal(f.timers.size, 0); assert.equal(task.count, 1);
});
