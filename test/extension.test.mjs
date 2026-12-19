import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
const project = JSON.parse(await readFile(new URL('../examples/game.json', import.meta.url)));
const tickCode = project.layouts[0].events.find(event => event.type === 'BuiltinCommonInstructions::JsCode').inlineCode.join('\n');
const tick = new vm.Script('(function () {\n' + tickCode + '\n})()');
function sample() {
  const values = new Map();
  const variables = { get(name) {
    if (!values.has(name)) {
      let n = 0;
      values.set(name, { setNumber(value) { n = value; }, getAsNumber: () => n, add(value) { n += value; } });
    }
    return values.get(name);
  } };
  const objects = Object.fromEntries(project.layouts[0].instances.map(instance => {
    let x = instance.x, text = '';
    return [instance.name, {
      getX: () => x, setX(value) { x = value; }, getY: () => instance.y, getWidth: () => instance.name === 'Reward' ? 280 : 60,
      getHeight: () => 60, setString(value) { text = value; }, get text() { return text; },
    }];
  }));
  const input = { x: 0, y: 0, click: false, key: '' };
  let active = false, busy = false;
  const scene = { getVariables: () => variables, getObjects: name => [objects[name]], getTimeManager: () => ({ getElapsedTime: () => 1000 }) };
  const context = vm.createContext({ runtimeScene: scene, gdjs: {
    __ezoicGameSDK: { active: () => active, busy: () => busy, error: () => '', result: () => null },
    evtTools: { input: {
      getMouseX: () => input.x, getMouseY: () => input.y, isMouseButtonReleased: () => input.click, wasKeyReleased: (_, key) => input.key === key,
    } },
  } });
  return { objects, input, variables, tick: () => tick.runInContext(context), setActive(value) { active = value; }, setBusy(value) { busy = value; } };
}
test('native sample moves target and scores a player hit', () => {
  const s = sample(); s.input.x = 470; s.input.y = 280; s.input.click = true; s.tick();
  assert.equal(s.objects.Target.getX(), 460);
  assert.equal(s.variables.get('Score').getAsNumber(), 1);
  assert.match(s.objects.Status.text, /Score: 1/);
});
test('native sample gates movement and scoring during active breaks', () => {
  const s = sample(); s.setActive(true); s.setBusy(true); s.input.x = 310; s.input.y = 280; s.input.click = true; s.tick();
  assert.equal(s.objects.Target.getX(), 300); assert.equal(s.variables.get('Score').getAsNumber(), 0);
  assert.match(s.objects.Status.text, /Ad break active/);
});
test('native sample reward request requires opt-in and rejects busy input', () => {
  const s = sample(); s.tick(); assert.equal(s.variables.get('RequestReward').getAsNumber(), 0);
  s.input.x = 40; s.input.y = 450; s.input.click = true; s.tick();
  assert.equal(s.variables.get('RequestReward').getAsNumber(), 1); assert.equal(s.variables.get('Score').getAsNumber(), 0);
  s.setBusy(true); s.tick(); assert.equal(s.variables.get('RequestReward').getAsNumber(), 0);
});
