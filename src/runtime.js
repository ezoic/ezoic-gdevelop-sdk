// Embedded verbatim in the extension lifecycle and Init action.
(function installEzoic(gdjs) {
  if (gdjs.__ezoicGameSDK) return;
  const games = new WeakMap();
  let serial = 0;
  let loading = null;
  function load(url) {
    if (globalThis.EzGameSDK) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise((resolve, reject) => {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:") throw new Error("invalidSDKURL");
      const script = document.createElement("script");
      let finished = false;
      const finish = error => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        script.onload = script.onerror = null;
        if (error) { script.remove(); reject(error); }
        else resolve();
      };
      const timer = setTimeout(() => finish(new Error("sdkLoadTimeout")), 15000);
      script.async = true;
      script.src = parsed.href;
      script.onload = () => finish(globalThis.EzGameSDK ? null : new Error("sdkMissing"));
      script.onerror = () => finish(new Error("sdkLoadFailed"));
      try { document.head.appendChild(script); } catch (error) { finish(error); }
    }).finally(() => { loading = null; });
    return loading;
  }
  const failure = (error) => ({ success: false, rewarded: false, error });
  const message = (error) => error && error.message ? error.message : String(error);
  function game(scene) {
    const owner = scene.getGame();
    if (!games.has(owner)) games.set(owner, { ready: false, mode: "", environment: "", sdk: null, pendingInit: false, active: null, scenes: new WeakMap() });
    return games.get(owner);
  }
  function state(scene) {
    const owner = game(scene);
    if (!owner.scenes.has(scene)) owner.scenes.set(scene, { result: null, error: "", operations: new Set(), dead: false });
    return owner.scenes.get(scene);
  }
  // Kept in one place so the core diagnostic contract can evolve independently.
  function compatible(sdk) {
    return sdk && typeof sdk.init === "function" && typeof sdk.destroy === "function" && typeof sdk.mode === "string";
  }
  function validInit(result, mode) {
    return result && result.mode === mode && result.simulated === (mode === "test") &&
      ((mode === "test" && result.environment === "local") ||
       (mode === "live" && (result.environment === "ezoic" || result.environment === "unavailable")));
  }
  function restore(op) {
    const errors = [];
    if (op.timeSaved) {
      op.timeSaved = false;
      try { op.time.setTimeScale(op.scale); } catch (error) { errors.push(message(error)); }
    }
    if (op.soundSaved) {
      op.soundSaved = false;
      try {
        if (op.reasonMute) op.sound.unmuteEverything(op.reason);
        else op.sound.setGlobalVolume(op.volume);
      } catch (error) { errors.push(message(error)); }
    }
    return errors.join("; ");
  }
  function pause(op) {
    if (!op.alive || op.settled || op.finished || op.started) return;
    op.started = true;
    try {
      op.time = op.scene.getTimeManager();
      op.scale = op.time.getTimeScale();
      op.timeSaved = true;
      op.time.setTimeScale(0);
      op.sound = op.scene.getSoundManager();
      op.reasonMute = typeof op.sound.muteEverything === "function" && typeof op.sound.unmuteEverything === "function";
      if (!op.reasonMute) op.volume = op.sound.getGlobalVolume();
      op.soundSaved = true;
      if (op.reasonMute) op.sound.muteEverything(op.reason);
      else op.sound.setGlobalVolume(0);
    } catch (error) { op.startError = message(error); }
  }
  function publish(s, result) {
    s.result = result;
    s.error = result && typeof result.error === "string" ? result.error : "";
  }
  function normalize(value, rewarded) {
    if (!value || typeof value !== "object" || typeof value.success !== "boolean")
      return failure("invalidResult");
    if (rewarded && value.success === true && typeof value.rewarded !== "boolean") return failure("invalidResult");
    return { ...value, rewarded: rewarded && value.success === true && value.rewarded === true };
  }
  function operation(scene, context, work) {
    const s = state(scene);
    const op = { scene, alive: !s.dead, started: false, settled: false, reason: "EzoicGameSDK:" + (++serial) };
    op.resolve = () => {
      if (op.settled) return;
      op.settled = true;
      op.alive = false;
      s.operations.delete(op);
      context.task.resolve();
    };
    s.operations.add(op);
    Promise.resolve().then(() => {
      if (!op.alive) return failure("sceneUnloaded");
      return work(op, s, game(scene));
    }).then(result => {
      if (op.alive) publish(s, result);
    }, error => {
      if (op.alive) publish(s, failure(message(error)));
    }).finally(op.resolve);
  }
  function init(scene, context, mode, url) {
    operation(scene, context, async (op, s, owner) => {
      if (mode !== "live" && mode !== "test") return failure("invalidMode");
      if (owner.pendingInit || owner.active) return failure("busy");
      if (owner.ready) {
        if (owner.sdk.ready !== true) return failure("notReady");
        return owner.mode === mode ? { success: true, mode, environment: owner.environment } : failure("modeLocked");
      }
      owner.pendingInit = true;
      try {
        if (url) await load(url);
        if (!op.alive) return failure("sceneUnloaded");
        const sdk = globalThis.EzGameSDK;
        if (!compatible(sdk)) return failure("incompatibleSDK");
        const result = await sdk.init({ mode });
        if (!op.alive) return failure("sceneUnloaded");
        if (sdk.ready !== true || !validInit(result, mode)) return failure(result && result.error || "incompatibleSDK");
        owner.sdk = sdk;
        owner.mode = mode;
        owner.environment = result.environment;
        owner.ready = result.environment !== "unavailable";
        if (!owner.ready) return { ...result, ...failure(result.error || "noParent") };
        return { ...result, success: true };
      } finally { owner.pendingInit = false; }
    });
  }
  function call(scene, context, method, options) {
    operation(scene, context, async (op, s, owner) => {
      const isBreak = method === "commercialBreak" || method === "rewardedBreak";
      if (owner.active) return failure("busy");
      if (!owner.ready || !owner.sdk || owner.sdk.ready !== true) return failure("notReady");
      if (typeof owner.sdk[method] !== "function") return failure("unsupportedMethod");
      if (isBreak) owner.active = op;
      // Clear a previous reward before entering another request.
      publish(s, null);
      try {
        const result = await owner.sdk[method](isBreak ? { ...options, onStart: () => pause(op) } : options);
        if (op.startError) return failure(op.startError);
        return normalize(result, method === "rewardedBreak");
      } finally {
        op.finished = true;
        const error = restore(op);
        if (owner.active === op) owner.active = null;
        if (error) throw new Error(error);
      }
    });
  }
  function unload(scene) {
    const owner = games.get(scene.getGame());
    if (!owner) return;
    const s = owner.scenes.get(scene);
    if (!s) return;
    s.dead = true;
    for (const op of [...s.operations]) {
      op.alive = false;
      const error = restore(op);
      publish(s, failure(error || "sceneUnloaded"));
      op.resolve();
    }
  }
  gdjs.registerRuntimeSceneUnloadedCallback(unload);
  gdjs.__ezoicGameSDK = {
    init, call,
    ready: scene => game(scene).ready && game(scene).sdk.ready === true,
    busy: scene => game(scene).pendingInit || !!game(scene).active || state(scene).operations.size > 0,
    active: scene => !!game(scene).active,
    result: scene => state(scene).result,
    error: scene => state(scene).error,
    mode: scene => game(scene).mode,
    environment: scene => game(scene).environment,
  };
})(gdjs);
