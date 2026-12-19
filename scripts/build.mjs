import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const runtime = await readFile(path.join(root, 'src/runtime.js'), 'utf8');
const js = code => ({ type: 'BuiltinCommonInstructions::JsCode', inlineCode: code.split('\n'), parameterObjects: '', useStrict: true, eventsSheetExpanded: false });
const arg = name => 'eventsFunctionContext.getArgument(' + JSON.stringify(name) + ')';
const parameter = (name, description, type = 'string') => ({ name, description, type });
function fn(name, functionType, fullName, code, parameters = [], async = false) {
  return { name, functionType, fullName, description: fullName + '.', sentence: fullName + parameters.map((_, i) => ' _PARAM' + (i + 1) + '_').join(''), parameters, objectGroups: [], events: [js(code)], ...(async ? { async: true } : {}) };
}
const api = 'gdjs.__ezoicGameSDK';
const functions = [
  fn('onFirstSceneLoaded', 'Action', 'Set up Ezoic Game SDK', runtime),
  fn('LoadSDK', 'Action', 'Load Ezoic Game SDK from URL with mode', runtime + '\n' + api + '.init(runtimeScene, eventsFunctionContext, ' + arg('Mode') + ', ' + arg('URL') + ');', [parameter('URL', 'HTTPS URL of the shared Ezoic Game SDK'), parameter('Mode', 'Explicit live or test mode')], true),
  fn('Init', 'Action', 'Initialize Ezoic Game SDK with mode', runtime + '\n' + api + '.init(runtimeScene, eventsFunctionContext, ' + arg('Mode') + ');', [parameter('Mode', 'Explicit mode: live or test. Test ads never earn money.')], true),
];
for (const [name, method, title, params, options] of [
  ['CommercialBreak', 'commercialBreak', 'Show a commercial break', [parameter('Position', 'preroll or midgame')], '{ position: ' + arg('Position') + ' }'],
  ['RewardedBreak', 'rewardedBreak', 'Show an opted-in rewarded break', [parameter('RewardName', 'Name of the reward the player chose')], '{ rewardName: ' + arg('RewardName') + ' }'],
  ['ShowBanner', 'showBanner', 'Show a banner', [parameter('Anchor', 'Banner anchor: top or bottom')], '{ anchor: ' + arg('Anchor') + ' }'],
  ['HideBanner', 'hideBanner', 'Hide the banner', [], '{}'],
  ['GameplayStart', 'gameplayStart', 'Signal gameplay start', [], '{}'],
  ['GameplayStop', 'gameplayStop', 'Signal gameplay stop', [], '{}'],
]) functions.push(fn(name, 'Action', title, runtime + '\n' + api + '.call(runtimeScene, eventsFunctionContext, "' + method + '", ' + options + ');', params, true));
for (const [name, title, expr] of [
  ['IsReady', 'Ezoic Game SDK is ready', api + '.ready(runtimeScene)'],
  ['IsBusy', 'An Ezoic request is pending', api + '.busy(runtimeScene)'],
  ['IsBreakActive', 'An Ezoic break is active', api + '.active(runtimeScene)'],
  ['RewardGranted', 'The last result confirms a reward', api + '.result(runtimeScene)?.success === true && ' + api + '.result(runtimeScene)?.rewarded === true'],
  ['WasSuccessful', 'The last request succeeded', api + '.result(runtimeScene)?.success === true'],
]) functions.push(fn(name, 'Condition', title, 'eventsFunctionContext.returnValue = !!(' + api + ' && (' + expr + '));'));
for (const [name, title, expr] of [
  ['LastError', 'Last Ezoic error', api + '.error(runtimeScene)'],
  ['LastResult', 'Last Ezoic result as JSON', 'JSON.stringify(' + api + '.result(runtimeScene))'],
  ['Mode', 'Current Ezoic mode', api + '.mode(runtimeScene)'],
  ['Environment', 'Current Ezoic environment', api + '.environment(runtimeScene)'],
]) functions.push(fn(name, 'StringExpression', title, 'eventsFunctionContext.returnValue = ' + api + ' ? ' + expr + ' : "";'));
const extension = {
  name: 'EzoicGameSDK', fullName: 'Ezoic Game SDK', version: '1.0.0', author: 'Ezoic', authorIds: [],
  category: 'Ads', description: 'First-party adapter for the shared Ezoic Game SDK. Explicit live/test mode; confirmed rewards; scene-owned pause and sound restoration.',
  shortDescription: 'Ezoic ads, rewarded breaks, banners and gameplay signals.',
  tags: ['ads', 'ezoic', 'rewarded', 'games'], helpPath: 'https://github.com/ezoic/ezoic-gdevelop-sdk',
  iconUrl: 'https://resources.gdevelop-app.com/assets/Icons/cash.svg',
  dependencies: [], eventsFunctions: functions, eventsBasedBehaviors: [], eventsBasedObjects: [],
  globalVariables: [], sceneVariables: [],
  eventsFunctionsFolderStructure: { folderName: '__ROOT', children: functions.map(f => ({ functionName: f.name })) },
};
await writeFile(path.join(root, 'EzoicGameSDK.json'), JSON.stringify(extension, null, 2) + '\n');
// Native extension calls include hidden scene and parent-context slots.
const nativeParameters = (value, parameters) => value.startsWith('EzoicGameSDK::') ? ['', ...parameters, ''] : parameters;
const condition = (value, parameters = [], inverted = false) => ({ type: { value, ...(inverted ? { inverted: true } : {}) }, parameters: nativeParameters(value, parameters) });
const action = (value, parameters = []) => ({ type: { value }, parameters: nativeParameters(value, parameters) });
const standard = (conditions, actions, events = []) => ({ type: 'BuiltinCommonInstructions::Standard', conditions, actions, events });
const notBusy = () => condition('EzoicGameSDK::IsBusy', [], true);
const request = name => condition('VarScene', [name, '=', '1']);
const textObject = (name, text, size) => ({
  name, type: 'TextObject::Text', variables: [], effects: [], behaviors: [], bold: false, italic: false, underlined: false, smoothed: true,
  string: text, font: '', textAlignment: 'left', characterSize: size, color: { r: 255, g: 255, b: 255 },
  content: { text, font: '', textAlignment: 'left', verticalTextAlignment: 'top', characterSize: size, color: '255;255;255', bold: false, italic: false, underlined: false, smoothed: true, isOutlineEnabled: false, isShadowEnabled: false },
});
const definitions = [
  ['Title', 'Ezoic target game', 32, 28, 20],
  ['Help', 'Tap the moving star to score.\nTap Reward or press R to choose a rewarded ad.\nTap Break or press B for a commercial break.\nTest mode: no real ads or revenue.', 20, 28, 72],
  ['Target', '★', 60, 300, 270],
  ['Reward', '[ Reward: +10 points ]', 24, 28, 440],
  ['Break', '[ Break ]', 24, 400, 440],
  ['Status', 'Loading SDK…', 18, 28, 510],
];
const tick = `const api = gdjs.__ezoicGameSDK;
const vars = runtimeScene.getVariables();
vars.get("RequestReward").setNumber(0);
vars.get("RequestBreak").setNumber(0);
const active = api && api.active(runtimeScene);
const busy = api && api.busy(runtimeScene);
const x = gdjs.evtTools.input.getMouseX(runtimeScene, "", 0);
const y = gdjs.evtTools.input.getMouseY(runtimeScene, "", 0);
const clicked = gdjs.evtTools.input.isMouseButtonReleased(runtimeScene, "Left");
const over = name => runtimeScene.getObjects(name).some(o => x >= o.getX() && x <= o.getX() + o.getWidth() && y >= o.getY() && y <= o.getY() + o.getHeight());
if (!active) {
  const target = runtimeScene.getObjects("Target")[0];
  const elapsed = runtimeScene.getTimeManager().getElapsedTime() / 1000;
  target.setX(28 + ((target.getX() - 28 + elapsed * 160) % 670));
  if (clicked && over("Target")) vars.get("Score").add(1);
}
if (!busy) {
  if ((clicked && over("Reward")) || gdjs.evtTools.input.wasKeyReleased(runtimeScene, "r")) vars.get("RequestReward").setNumber(1);
  else if ((clicked && over("Break")) || gdjs.evtTools.input.wasKeyReleased(runtimeScene, "b")) vars.get("RequestBreak").setNumber(1);
}
const error = api ? api.error(runtimeScene) : "SDK not loaded";
const result = api ? api.result(runtimeScene) : null;
runtimeScene.getObjects("Status")[0].setString("Score: " + vars.get("Score").getAsNumber() +
  " | " + (active ? "Ad break active" : busy ? "Request pending" : "Play") +
  "\\n" + (error || (result ? JSON.stringify(result) : "Choose an ad when ready.")));
`;
const game = {
  firstLayout: 'Game', gdVersion: { build: 288, major: 5, minor: 6, revision: 0 },
  properties: {
    name: 'Ezoic target game', description: 'Tap a moving target and opt in to test rewarded ads.', author: 'Ezoic', version: '1.0.0', packageName: 'com.ezoic.gdevelop.sample',
    windowWidth: 800, windowHeight: 600, maxFPS: 60, minFPS: 20, verticalSync: true, scaleMode: 'linear', adaptGameResolutionAtRuntime: true,
    orientation: 'landscape', folderProject: false, pixelsRounding: false, useDeprecatedZeroAsDefaultStringVariable: false,
    antialiasingMode: 'MSAA', antialisingEnabledOnMobile: false, sizeOnStartupMode: '', projectUuid: 'f8b4e492-3625-465a-a424-62056740b113',
    currentPlatform: 'GDevelop JS platform', platforms: [{ name: 'GDevelop JS platform' }], extensionProperties: [], platformSpecificAssets: {},
    loadingScreen: { showGDevelopSplash: false, showProgressBar: true, backgroundColor: 0 },
  },
  resources: { resources: [], resourceFolders: [] }, objects: [], objectsGroups: [], variables: [],
  objectsFolderStructure: { folderName: '__ROOT', children: [] },
  layouts: [{
    name: 'Game', mangledName: 'Game', title: 'Ezoic target game', r: 24, v: 30, b: 48, standardSortMethod: true,
    stopSoundsOnStartup: true, disableInputWhenNotFocused: true, objectsGroups: [], behaviorsSharedData: [],
    variables: ['Score', 'RequestReward', 'RequestBreak'].map(name => ({ name, type: 'number', value: 0 })),
    objects: definitions.map(([name, text, size]) => textObject(name, text, size)),
    instances: definitions.map(([name, , , x, y], i) => ({ name, x, y, angle: 0, zOrder: i, layer: '', customSize: false, width: 0, height: 0, numberProperties: [], stringProperties: [], initialVariables: [] })),
    objectsFolderStructure: { folderName: '__ROOT', children: definitions.map(([objectName]) => ({ objectName })) },
    layers: [{ name: '', visibility: true, isLightingLayer: false, effects: [], cameras: [{ defaultSize: true, defaultViewport: true, width: 0, height: 0, viewportLeft: 0, viewportTop: 0, viewportRight: 1, viewportBottom: 1 }] }],
    events: [
      standard([condition('SceneJustBegins', [''])], [action('EzoicGameSDK::LoadSDK', ['"https://www.ezojs.com/ezoic/gamesdk.js"', '"test"'])]),
      js(tick),
      standard([notBusy(), request('RequestReward')], [action('EzoicGameSDK::RewardedBreak', ['"10 points"'])], [
        standard([condition('EzoicGameSDK::RewardGranted')], [action('ModVarScene', ['Score', '+', '10'])]),
      ]),
      standard([notBusy(), request('RequestBreak')], [action('EzoicGameSDK::CommercialBreak', ['"midgame"'])]),
    ],
  }],
  layoutsFolderStructure: { folderName: '__ROOT', children: [{ layoutName: 'Game' }] },
  eventsFunctionsExtensions: [extension], externalEvents: [], externalLayouts: [],
  externalEventsFolderStructure: { folderName: '__ROOT', children: [] }, externalLayoutsFolderStructure: { folderName: '__ROOT', children: [] },
};
await mkdir(path.join(root, 'examples'), { recursive: true });
await writeFile(path.join(root, 'examples/game.json'), JSON.stringify(game, null, 2) + '\n');
console.log('Built EzoicGameSDK.json and examples/game.json');
