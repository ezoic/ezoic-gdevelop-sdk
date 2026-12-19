# Ezoic Game SDK for GDevelop

First-party MIT extension over the shared `globalThis.EzGameSDK`. The core SDK owns transport, ads, simulation, auctions, cooldown and ad completion. This extension owns GDevelop scene state and async task completion.

## Install and play

Import `EzoicGameSDK.json` through GDevelop's extension import. Open `examples/game.json` as a project to play the native target game. The project embeds the extension, uses native Text objects and events, and needs no art files. Tap the moving star to score. Tap Reward (or R) to opt in to an ad for ten points; tap Break (or B) for a commercial break.

The example calls **LoadSDK** with `https://www.ezojs.com/ezoic/gamesdk.js` and explicit **test** mode. Network access and a compatible core build are required for ads. Missing, blocked or incompatible core SDKs show errors while the target game remains playable. Test ads never generate revenue. The CDN release must be verified before publishing; this repo does not assert deployed core compatibility.

## Events

- **LoadSDK(URL, Mode)** loads the shared core from an HTTPS URL, then initializes it. Loading has a 15-second deadline. Existing globals are checked instead of replaced.
- **Init(Mode)** initializes an already loaded core. Mode must be exactly `live` or `test`. It cannot change after initialization. Live mode requires an Ezoic host bridge; absence fails closed.
- **CommercialBreak(Position)** accepts `preroll` or `midgame`.
- **RewardedBreak(RewardName)** must follow explicit player consent.
- **ShowBanner(Anchor)** (top or bottom), **HideBanner**, **GameplayStart**, **GameplayStop** forward to the core.
- **IsReady**, **IsBusy**, **IsBreakActive**, **WasSuccessful**, **RewardGranted** expose state.
- **LastError**, **LastResult**, **Mode**, **Environment** expose diagnostics.

Actions are asynchronous. Put the **RewardGranted** condition and reward action in the rewarded action's continuation, as the sample does. This is a last-result condition, not a one-frame trigger: do not grant a reward every frame while it remains true. Only a result with both `success === true` and `rewarded === true` grants a reward.

Gate gameplay and input with **IsBreakActive**. GDevelop still evaluates events when time scale is zero. Busy begins when a break is requested; the scene only pauses when the core calls `onStart`. No-fill never pauses. Overlapping breaks are rejected across scenes of the same game. Other requests are rejected during a break.

Pause saves the exact time scale. Current sound managers receive a unique mute reason, preserving other reasons and volumes. Older managers use saved global volume. Completion, rejection and scene unload restore the prior state; playback positions are not paused. Scene unload settles pending engine tasks and prevents late rewards or callbacks from changing scene state. An unloaded break still owns the game-wide busy lock until the core finishes. There is no wrapper ad timeout that could resume gameplay over a visible ad.

The compatibility guard requires a string-valued core mode and a destroy method before init, plus the exact requested mode and a boolean simulated flag in the returned diagnostics. Test requires local with simulated true; live accepts ezoic or unavailable with simulated false, with unavailable reported as not ready. The wrapper never destroys the shared singleton. CDN release alignment and actual editor import are separate release gates.

## Build and test

Node.js 22+, Python 3 (ZIP packaging only); no npm dependencies.

```sh
npm run build
npm test
npm run package
```

Generated files: `EzoicGameSDK.json`, `examples/game.json`.
Artifacts: `dist/ezoic-gdevelop-sdk.zip`, `dist/ezoic-gdevelop-example.zip`.

Tests execute the actual generated inline extension JavaScript with controlled scene/core boundaries. JSON and behavior tests do not establish editor import, preview, CDN rollout, or community listing acceptance. Those need independent release verification.
