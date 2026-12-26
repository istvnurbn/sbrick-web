// What the keys, the fingers and a controller ask the controls of a profile for. On one control, they all add up.
import { type Brick, bricks, drive } from './brick';
import { keepLog, note, record } from './log';
import { called, type Control, namesOf, type Profile, type Sequence, type Slider, type Step, type Way } from './profile';
import { lowest, saved } from './store';

// A controller with the standard layout, in the browser's own order. Sticks have two names per axis: below zero, then above.
const BUTTONS = [
  'Bottom face button', 'Right face button', 'Left face button', 'Top face button',
  'Left bumper', 'Right bumper', 'Left trigger', 'Right trigger', 'Select', 'Start',
  'Left stick click', 'Right stick click', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'Home',
];
const STICKS = [
  'Left stick left', 'Left stick right', 'Left stick up', 'Left stick down',
  'Right stick left', 'Right stick right', 'Right stick up', 'Right stick down',
];
export const INPUTS = [...BUTTONS, ...STICKS];
// Keys that cannot be assigned: Space is always Stop, the others work the page, and a Mac does not report Caps Lock being let go
export const unfit = (code: string) => !code || ['Space', 'Escape', 'Tab', 'Enter', 'NumpadEnter', 'CapsLock'].includes(code) || /^(Control|Alt|Meta)/.test(code);
// While driving, these would press or move whatever has the focus.
const FOCUS_KEYS = ['Space', 'Enter', 'NumpadEnter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'];

export let open: Profile | undefined; // a copy of the profile on the driving screen, nothing on every other screen
const held = new Set<string>(); // the keys held right now
const fingers = new Map<number, () => void>(); // every finger and mouse on a control, and how that control is let go
const spots = new Map<Control, { x: number; y: number }>(); // where a finger holds a control, each way from -1 to 1
const kept = new Map<Control, number>(); // what is switched on, where a slider that stays has been left, and when a running sequence was started
const steppedAt = new Map<Control, number>();
let onPad: Record<string, number> = {}; // everything on the controller by name, each from 0 to 1
let using: string | undefined; // the controller that is read
let away = false; // another window has the focus
let ignored = false; // so the controller moves nothing, until the user is back and has let go of everything on it
export let stopped = false;
let lastUnknown = '';
export let controller = '';
export const waitsForFocus = () => away && using !== undefined;

interface Mover { control: Control; index: number } // a joystick pad moves two port names, a sequence any number
const asked = new Map<Control, number[]>(); // what each control has asked for last
const movers = new Map<string, Mover>(); // and which one has moved each port name last, because that one counts
const powers = new Map<string, number>();

const limit = (v: number) => Math.max(-1, Math.min(1, v));
const settle = (v: number) => Math.abs(v) < 0.1 ? 0 : limit(v); // triggers and the middle of a pad are never exactly 0
const stick = (v: number) => v < 0.25 ? 0 : v; // a worn stick can rest well off the middle, and would keep Stop on for good

const controls = () => open?.layouts.desktop.controls ?? [];

// How far the keys and buttons for one way are pressed: 0 is not at all, 1 is one of them fully
const padLevel = (control: Control, way: Way) => (control.pad[way] ?? []).reduce((sum, name) => sum + (name === saved.controller.stop ? 0 : onPad[name] ?? 0), 0);
const level = (control: Control, way: Way) => (control.keys[way] ?? []).filter(code => held.has(code)).length + padLevel(control, way);
const push = (control: Control, plus: Way, minus: Way) => settle(level(control, plus) - level(control, minus));

// Where a control stands, each way from -1 to 1. The screen shows it like this, too.
export function position(control: Control) {
  const { x, y } = spots.get(control) ?? { x: 0, y: 0 };
  if (stopped) return { x: 0, y: 0 };
  if (control.type === 'sequence') return { x: 0, y: Number(kept.has(control)) };
  if (control.type === 'button') return { x: 0, y: Number(control.mode === 'switch' ? kept.has(control) : level(control, 'press') + y >= 0.5) };
  if (control.type === 'joystick') return { x: settle(x + push(control, 'right', 'left')), y: settle(y + push(control, 'up', 'down')) };
  return { x: 0, y: control.springs ? Math.max(bottom(control), limit(y + push(control, 'up', 'down'))) : kept.get(control) ?? 0 };
}
const bottom = (control: Slider) => lowest(control.drives, open?.bricks ?? []);

function stepNow({ steps, repeat }: Sequence, since: number): Step | undefined { // nothing once the sequence is over
  let at = (performance.now() - since) / 1000;
  if (repeat) at %= steps.reduce((sum, { seconds }) => sum + seconds, 0);
  return steps.find(({ seconds }) => (at -= seconds) < 0) ?? (repeat ? steps.at(-1) : undefined); // the last one, if rounding is all that is missing
}

function asks(control: Control): [string, number][] { // every port name that a control moves, and how far
  const { x, y } = position(control);
  if (control.type === 'button') return [[control.drives, y * control.power / 100]];
  if (control.type === 'slider') return [[control.drives, y * control.top / 100]];
  if (control.type === 'joystick') return control.tracks ? [[control.leftTrack, limit(y + x)], [control.rightTrack, limit(y - x)]] : [[control.upDown, y], [control.leftRight, x]];
  const set = y ? stepNow(control, kept.get(control)!)?.set : undefined;
  return namesOf([control]).map(name => [name, (set?.[name] ?? 0) / 100]);
}

// If several controls have the same port name, the one moved last counts, and letting go of it gives zero.
function pass(control: Control, index: number, name: string, power: number) {
  const before = asked.get(control) ?? [];
  if (!name || power === (before[index] ?? 0)) return;
  asked.set(control, Object.assign([...before], { [index]: power }));
  const mover = movers.get(name);
  if (mover?.control !== control || mover.index !== index) {
    if (!power) return; // only letting go, and another one has taken over since
    take(control, index, name);
  }
  powers.set(name, power);
}

function take(control: Control, index: number, name: string) { // the one that had it goes back to zero, and if that is a sequence, all of it stops
  const before = movers.get(name)?.control;
  if (before && before !== control && kept.delete(before)) record(`${called(before)}: off, because ${called(control)} moves ${name} now`);
  movers.set(name, { control, index });
  powers.set(name, 0);
}

export function show(profile?: Profile) { // changing the screen is a Stop, whatever is on it
  open = profile && structuredClone(profile);
  spots.clear();
  stop();
}

export function stop() {
  record('stop');
  stopped = true;
  for (const brick of bricks) brick.halt();
  update();
}

function endTests() {
  for (const brick of bricks) brick.tests.clear();
}

const padHeld = () => settle(onPad[saved.controller.stop] ?? 0) || controls().some(control => (Object.keys(control.pad) as Way[]).some(way => settle(padLevel(control, way))));

function update() { // runs at every change, so that no press is too short to count
  if (stopped) {
    endTests();
    for (const state of [kept, asked, movers, powers]) state.clear(); // what was switched on as well: there may be a motor on that port
  }
  if (!held.size && !fingers.size && !padHeld()) stopped = false; // Stop holds until every control is let go
  for (const [control, since] of kept) if (control.type === 'sequence' && !stepNow(control, since)) {
    kept.delete(control);
    record(`${called(control)}: over`);
  }
  for (const control of controls()) asks(control).forEach(([name, power], index) => pass(control, index, name, power));
  drive(powers, open?.bricks.map(({ id }) => id) ?? []);
}

// ---- One control at a time ----

function toggle(control: Control) { // a press on a button that stays on, or on one that starts a sequence
  if (stopped || control.type !== 'sequence' && !(control.type === 'button' && control.mode === 'switch')) return;
  if (!kept.delete(control)) {
    kept.set(control, performance.now());
    if (control.type === 'sequence') namesOf([control]).forEach((name, index) => take(control, index, name)); // all its ports, also the ones that move later
  }
  record(`${called(control)}: ${kept.has(control) ? 'on' : 'off'}`);
}

function step(control: Slider, direction: number) { // keys move a slider that stays by 10 %, and on and on while they are held
  const next = Math.round((kept.get(control) ?? 0) * 10 + direction) / 10;
  kept.set(control, Math.max(bottom(control), Math.min(1, next)));
  steppedAt.set(control, performance.now());
}

export type InputKind = 'keys' | 'pad';
function begin(input: string, kind: InputKind) { // a key or a button on the controller has just gone down
  if (stopped) return;
  for (const control of controls()) {
    const way = (Object.keys(control[kind]) as Way[]).find(way => control[kind][way]?.includes(input));
    if (way) toggle(control);
    if (way && control.type === 'slider' && !control.springs) step(control, way === 'up' ? 1 : -1);
  }
}

export function touch(event: PointerEvent, control: Control, spot: { x: number; y: number }) {
  if (event.button) return;
  record(`${called(control)} pressed`);
  press(event, () => {
    record(`${called(control)} let go`);
    spots.delete(control);
    update();
  });
  spots.set(control, spot);
  toggle(control);
  update();
}

export function move({ pointerId }: PointerEvent, control: Control, spot: { x: number; y: number }) {
  if (!fingers.has(pointerId)) return; // the window has lost the focus since it was pressed
  spots.set(control, spot);
  update();
}

export function slide(control: Slider, power: number) {
  if (!spots.has(control)) return; // no finger is on it, or not any more
  if (control.springs) spots.set(control, { x: 0, y: power });
  else kept.set(control, power);
  update();
}

// The port tester. A slider counts only while a finger, the mouse or a key is on it, and goes back to zero after that.
// M3E's slider alone would run on when the system takes a finger away, or when the left mouse button is let go before the right one.
export function test(brick: Brick, port: string, power: number) {
  brick.tests.set(port, stopped || !fingers.size && !held.size ? 0 : power);
  update();
}
export function press(event: PointerEvent, letGo: () => void) { fingers.set(event.pointerId, letGo); }
export function leave(letGo: () => void) { if (!fingers.size) letGo(); } // the focus moves on while an arrow key is held

function lift({ pointerId }: PointerEvent) {
  const letGo = fingers.get(pointerId);
  fingers.delete(pointerId);
  letGo?.();
}
addEventListener('pointerup', lift, { capture: true });
addEventListener('pointercancel', lift, { capture: true });

let taker: ((input: string, kind: InputKind) => void) | undefined; // gets what is pressed next, while a screen is waiting for it
export function takeInput(take?: typeof taker) { taker = take; }

function onKey(event: KeyboardEvent) {
  const down = event.type === 'keydown';
  if (!down && held.delete(event.code)) event.preventDefault(); // comes first, or letting go with Ctrl down is missed
  if (down && taker) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) taker(event.code, 'keys');
    if (event.code !== 'Space') return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) {
    // Leaves browser shortcuts alone. macOS also never reports a key let go while Cmd is down.
    if (!held.has('Space')) held.clear();
    endTests();
    return update();
  }
  const path = event.composedPath() as Element[];
  if (event.code === 'Space' && path[0] instanceof HTMLInputElement) return; // a space in a name
  const asking = path.some(({ classList }) => classList?.contains('question'));
  if (event.code !== 'Space' && (!open || asking)) { // Space is Stop on every screen, the other keys work the page there
    if (!down || !FOCUS_KEYS.includes(event.code) || !path.some(({ localName }) => localName === 'm3e-slider')) return;
    if (!event.repeat) held.add(event.code);
    if (stopped || !held.has(event.code)) { // M3E's slider would take a key that is still held for a new press
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    return;
  }
  const used = event.code === 'Space' || controls().some(({ keys }) => Object.values(keys).some(codes => codes.includes(event.code)));
  if (used || FOCUS_KEYS.includes(event.code) && bricks.some(brick => brick.link)) {
    event.preventDefault(); // no scrolling
    event.stopImmediatePropagation(); // and no button or slider that has the focus gets it
  }
  if (!used || event.repeat) return; // only a fresh press counts, so a key held since before cannot set the model off
  record(`${event.type} ${event.code}`);
  if (down) held.add(event.code);
  if (down && event.code === 'Space') stop();
  else if (down) begin(event.code, 'keys');
  update();
}
for (const type of ['focus', 'keydown', 'pointerdown']) addEventListener(type, () => { // any of them shows that the user is back. Comes first, because onKey keeps keys to itself.
  if (away) record('window has the focus again');
  away = false;
}, { capture: true });
addEventListener('keydown', onKey, { capture: true });
addEventListener('keyup', onKey, { capture: true });
addEventListener('blur', () => { // a full Stop, because from another window Space cannot stop what stays on
  record('window lost focus');
  away = true;
  held.clear();
  fingers.clear(); // from here on, only a fresh press counts
  spots.clear();
  stop();
});
// Both would swallow the release of a held key, and the model would drive on.
for (const type of ['contextmenu', 'dragstart']) addEventListener(type, event => event.preventDefault());

document.addEventListener('visibilitychange', () => { // also fires when the tab closes
  record(`tab ${document.hidden ? 'hidden' : 'visible'}`);
  if (document.hidden) stop(); // or what is switched on would come back by itself later
  if (document.hidden) keepLog(); // not on the way back: the tab it takes over from is storing its own lines right then
  for (const brick of bricks) brick.hurry();
});

addEventListener('gamepadconnected', ({ gamepad }) => record(`controller connected: ${gamepad.id}, `
  + `layout "${gamepad.mapping}", ${gamepad.axes.length} axes, ${gamepad.buttons.length} buttons`));

const readPad = (pad: Gamepad) => Object.fromEntries([
  ...BUTTONS.map((name, i) => [name, pad.buttons[i]?.value ?? 0]),
  ...STICKS.map((name, i) => [name, stick((pad.axes[i >> 1] ?? 0) * (i % 2 ? 1 : -1))]),
]);

export function readController() { // a controller sends no events, so this has to look again and again
  const pads = (navigator.getGamepads?.() ?? []).filter(pad => pad !== null);
  // Only the standard layout is safe: in others, a trigger at rest can read as full throttle.
  const gamepad = pads.find(pad => pad.mapping === 'standard');
  const before = onPad, read: Record<string, number> = gamepad ? readPad(gamepad) : {};
  ignored = away || ignored && Object.values(read).some(v => settle(v));
  onPad = ignored ? {} : read;
  const now = gamepad && `${gamepad.index} ${gamepad.id}`;
  if (using !== undefined && now !== using) { // a full Stop, because its Stop button is gone, too
    record('the controller is gone');
    stop();
  }
  using = now;
  const pressed = Object.keys(onPad).filter(name => onPad[name] >= 0.5 && !(before[name] >= 0.5)).sort((a, b) => onPad[b] - onPad[a]);
  for (const name of pressed) if (name === saved.controller.stop) stop(); else begin(name, 'pad');
  if (pressed.length) taker?.(pressed[0], 'pad');

  for (const control of controls()) {
    const direction = control.type === 'slider' && !control.springs && !stopped ? push(control, 'up', 'down') : 0;
    if (Math.abs(direction) >= 0.5 && performance.now() - (steppedAt.get(control) ?? 0) > 200) step(control as Slider, Math.sign(direction));
  }

  const name = (pad: Gamepad) => pad.id.split(' (')[0];
  controller = gamepad ? name(gamepad)
    : pads.length ? `${name(pads[0])} is ignored: the browser does not know its button layout`
    : 'None yet. Press any button on it.';
  note('controller', controller);

  // Logs which numbers move on a controller the browser does not know. That is enough to support it later.
  const unknown = pads.filter(pad => pad.mapping !== 'standard').map(pad => `axes ${pad.axes.map(a => Math.round(a * 2) / 2)}; `
    + `pressed ${pad.buttons.flatMap((b, i) => b.value ? i : [])}`).join(' / ');
  if (unknown && unknown !== lastUnknown) record(`unknown controller: ${unknown}`);
  lastUnknown = unknown;

  update();
}

let layout: KeyboardLayoutMap | undefined; // what is printed on each key, where the browser can tell: KeyY is Z on a Hungarian keyboard
const ARROWS: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
export const keyName = (code: string) => ARROWS[code] ?? layout?.get(code)?.toUpperCase() ?? code.replace(/^(Key|Digit)/, '');
navigator.keyboard?.getLayoutMap().then(map => { layout = map; });
