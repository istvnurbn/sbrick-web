// The profile editor. It works on a copy, so what is being driven stays as it is until Save.
import '@m3e/icons/outlined/close';
import '@m3e/icons/outlined/joystick';
import '@m3e/icons/outlined/playlist_play';
import '@m3e/icons/outlined/radio_button_checked';
import '@m3e/icons/outlined/tune';
import '@m3e/web/button';
import '@m3e/web/checkbox';
import '@m3e/web/form-field';
import '@m3e/web/icon';
import '@m3e/web/icon-button';
import '@m3e/web/switch';
import { html, nothing } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { type InputKind, keyName, takeInput, unfit } from './controls';
import { area, face, size } from './faces';
import { ICONS } from './icons';
import { and, type Box, type BrickRef, called, completeControl, completeProfile, type Control, type Field, fields, fits, inAddress, type Kind, KINDS, LIMITS, nameIn, namesOf,
  nearest, newStep, type Profile, regrid, room, type Sequence, sizes, type Way, ways } from './profile';
import { nameInput } from './settings';
import { find, freeName, knownNames, lowest, nameTaken, ownProfile, portNames, saved, saveProfile, sharedNames, tidy, trouble } from './store';

interface Draft { profile: Profile; before: string; opened: string } // before is the name it was saved under, opened is what was in it then
const drafts = new Map<string, Draft>(); // by address. They last until the page is closed.
let draft: Draft | undefined; // the one on the screen

// What the user is in the middle of. All of it ends when another control is chosen.
let selected: Control | undefined;
let picking = false; // the list of icons is open
let step = 0; // the step of a sequence that is open
type Row = Way | 'stick'; // one way, or all ways of a control at once
let waiting: { row: Row; note: string } | undefined; // for a key, or for something on the controller
let taken: { row: Row; kind: InputKind; inputs: Partial<Record<Way, string>>; by: Control[] } | undefined; // these move something else already
let linking: { field?: Field; name: string } | undefined; // another control moves that port already. Without a field, it is for a step.
let adding: { brick: BrickRef; shared: string[] } | undefined; // that brick has port names another brick of the profile has, too
let discarding = false;
let note = '';
let typing = false; // the text of a field only counts once the field is left

function choose(control?: Control) {
  if (control !== selected) step = 0;
  selected = control;
  picking = discarding = typing = false;
  waiting = taken = linking = adding = undefined;
  note = '';
  takeInput();
}

const changed = ({ profile, opened }: Draft) => JSON.stringify(profile) !== opened; // not what is saved: another tab may have changed that

export function edit(address?: string) { // opens the editor, or leaves it
  choose();
  for (const [address, draft] of drafts) if (!changed(draft)) drafts.delete(address);
  const profile = address && ownProfile(address);
  if (profile && !drafts.has(address)) drafts.set(address, { before: profile.name, profile: structuredClone(profile), opened: JSON.stringify(profile) });
  draft = drafts.get(address ?? '');
  return !!draft;
}

export const unsaved = (name: string) => [...drafts.values()].some(draft => draft.before === name && changed(draft));
export function forgetDraft(name: string) {
  for (const [address, draft] of drafts) if (draft.before === name) drafts.delete(address);
}

export function create(from?: Profile) { // a new profile starts with the shape of the screen
  const known = saved.bricks.length === 1 ? saved.bricks.map(({ id, model, name }) => ({ id, model, name })) : [];
  const rows = Math.min(16, Math.max(6, Math.round(16 * screen.height / screen.width)));
  const profile = completeProfile({ ...structuredClone(from ?? { layouts: { desktop: { rows } } }), name: freeName(from?.name ?? 'New profile'), bricks: known });
  saveProfile(profile); // so that it is in the list from the start
  location.hash = `#/edit/${inAddress(profile)}`;
}

function save() {
  const { profile, before } = draft!;
  // A quick tap comes before the redraw: its press has only just made the name count that is still in the field
  if (nameError(draft!)) return;
  const asked = linking?.name ?? adding?.brick.name; // the page shows it as if the answer were yes, but it is not in the profile yet
  if (asked) return void (note = `First answer the question about ${asked}.`);
  saveProfile(profile, before);
  forgetDraft(before);
  location.replace(`#/edit/${inAddress(profile)}`);
  edit(inAddress(profile)); // the address may be the same as before
}

function discard() {
  forgetDraft(draft!.before);
  dispatchEvent(new Event('hashchange')); // opens it as it is saved, or the list if another tab has deleted it
}

const layout = () => draft!.profile.layouts.desktop;

// ---- Dragging: a new control from the palette, or one on the grid by its middle or its corner ----

interface Drag { pointer: number; control: Control; corner: boolean; dx: number; dy: number; x: number; y: number; fresh: boolean; moved: boolean;
  over?: Box; place?: Box } // where it is shown, and where it will land
let drag: Drag | undefined;

function cell({ clientX, clientY }: PointerEvent) { // where the pointer is on the grid, in cells
  const { left, top, width, height } = document.getElementById('grid')!.getBoundingClientRect();
  return { x: (clientX - left) / width * layout().columns, y: (clientY - top) / height * layout().rows };
}

function grab(event: PointerEvent, control: Control, how: { corner?: boolean; fresh?: boolean } = {}) {
  if (event.button) return;
  event.stopPropagation(); // the corner lies on the control
  (event.currentTarget as Element).setPointerCapture(event.pointerId);
  const { x, y } = cell(event);
  const { corner = false, fresh = false } = how;
  drag = { pointer: event.pointerId, control, corner, fresh, moved: false, x: event.clientX, y: event.clientY, dx: fresh ? control.w / 2 : x - control.x, dy: fresh ? control.h / 2 : y - control.y };
  if (!fresh && selected !== control) choose(control);
}

function pull(event: PointerEvent) {
  if (drag?.pointer !== event.pointerId) return;
  const { control, corner, dx, dy, fresh } = drag, { columns, rows } = layout(), { x, y } = cell(event);
  drag.moved ||= Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 8;
  if (!drag.moved) return;
  const between = (least: number, v: number, most: number) => Math.max(least, Math.min(most, Math.round(v)));
  const [w, h] = sizes(layout(), control).smallest;
  const box: Box = corner ? { x: control.x, y: control.y, w: between(w, x - control.x, columns - control.x), h: between(h, y - control.y, rows - control.y) }
    : { x: between(0, x - dx, columns - control.w), y: between(0, y - dy, rows - control.h), w: control.w, h: control.h };
  if (corner) return void (fits(layout(), box, control) && Object.assign(control, box)); // it cannot grow into another one
  const outside = fresh && (x < 0 || y < 0 || x > columns || y > rows);
  drag.over = outside ? undefined : box;
  drag.place = outside ? undefined : nearest(layout(), box, control) ?? (fresh ? nearest(layout(), { ...box, w, h }) : undefined);
}

function drop(event: PointerEvent) {
  if (drag?.pointer !== event.pointerId) return;
  const { control, fresh, over, place } = drag;
  drag.over = drag.place = undefined;
  if (place && event.type === 'pointerup') {
    Object.assign(control, place);
    if (fresh) layout().controls.push(control);
    if (fresh) choose(control);
  } else if (over && !place) note = noRoom(control);
  if (!drag.moved) drag = undefined; // else the click that follows still has to know
  else setTimeout(() => { drag = undefined; });
}

function fresh(kind: Kind) {
  const control = completeControl({ type: kind });
  [control.w, control.h] = sizes(layout(), control).usual;
  return control;
}

const noRoom = (control: Control) => `There is no room for another ${called(control).toLowerCase()}.`;

function add(kind: Kind) { // a click on the palette, or Enter
  if (drag?.moved) return;
  const control = fresh(kind);
  const place = room(layout(), [control.w, control.h]) ?? room(layout(), sizes(layout(), control).smallest);
  choose(place && control);
  if (!place) return void (note = noRoom(control));
  layout().controls.push(Object.assign(control, place));
}

function nudge(event: KeyboardEvent, control: Control) { // the arrow keys move a control, and with Shift they change its size
  const [x, y] = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[event.code] ?? [0, 0];
  if (event.code === 'Enter') choose(control);
  if (!x && !y) return;
  event.preventDefault(); // no scrolling
  choose(control);
  const { w, h } = control, [least, lowest] = sizes(layout(), control).smallest;
  const box: Box = event.shiftKey ? { x: control.x, y: control.y, w: Math.max(least, w + x), h: Math.max(lowest, h + y) } : { x: control.x + x, y: control.y + y, w, h };
  const { columns, rows } = layout();
  const inside = () => box.x >= 0 && box.y >= 0 && box.x + w <= columns && box.y + h <= rows;
  while (!event.shiftKey && inside() && !fits(layout(), box, control)) { box.x += x; box.y += y; } // over the others, to the next free place
  if (fits(layout(), box, control)) Object.assign(control, box);
}

// ---- Keys and the controller ----

const STICK = /^(Left|Right) stick (left|right|up|down)$/;

function wholeStick(control: Control, input: string): Partial<Record<Way, string>> { // a pad takes all of a stick, a slider only the axis that was used
  const [, side, way] = input.match(STICK)!, stick = (way: string) => `${side} stick ${way}`;
  if (control.type === 'joystick') return { up: stick('up'), down: stick('down'), left: stick('left'), right: stick('right') };
  return way === 'up' || way === 'down' ? { up: stick('up'), down: stick('down') } : { up: stick('right'), down: stick('left') };
}

function listen(control: Control, row: Row) {
  choose(control);
  waiting = { row, note: row === 'stick' ? 'Push a stick on the controller. Esc cancels.' : 'Press a key, or use a button, a trigger or a stick on the controller. Esc cancels.' };
  const refuse = (why: string) => { waiting!.note = why; };
  takeInput((input, kind) => {
    const { stop } = saved.controller;
    if (kind === 'keys' && input === 'Escape') return choose(control);
    if (row === 'stick' && !STICK.test(input)) return refuse('That is not a stick. Push one of the two sticks, or press Esc.');
    if (kind === 'keys' && input === 'Space') return refuse('Space is always Stop. Press another key.');
    if (kind === 'keys' && unfit(input)) {
      return refuse(`${keyName(input) || 'That key'} cannot be assigned. Press another one.`);
    }
    const inputs = row === 'stick' ? wholeStick(control, input) : { [row]: input }, all = Object.values(inputs);
    if (kind === 'pad' && all.includes(stop)) return refuse(`${stop} is Stop. Use something else, or choose another Stop button under Settings.`);
    choose(control);
    const by = layout().controls.filter(other => (Object.keys(other[kind]) as Way[])
      .some(way => other[kind][way]!.some(input => all.includes(input) && !(other === control && inputs[way] === input))));
    if (by.length) taken = { row, kind, inputs, by };
    else assign(control, kind, inputs);
  });
}

function assign(control: Control, kind: InputKind, inputs: Partial<Record<Way, string>>) { // takes them away from everything else
  taken = undefined;
  const here = (way: Way, input: string) => inputs[way] === input, all = Object.values(inputs);
  for (const other of layout().controls) for (const way of Object.keys(other[kind]) as Way[]) {
    other[kind][way] = other[kind][way]!.filter(input => other === control && here(way, input) || !all.includes(input));
  }
  for (const [way, input] of Object.entries(inputs) as [Way, string][]) {
    if (!control[kind][way]?.includes(input)) control[kind][way] = [...control[kind][way] ?? [], input];
  }
}

// ---- Port names ----

const others = (name: string, control: Control, field?: Field) => layout().controls.filter(other => name && (other !== control ? namesOf([other]).includes(name)
  : (Object.keys(fields(other)) as Field[]).some(key => key !== field && nameIn(other, key) === name)));

function setName(control: Control, field: Field, name: string, link = false) {
  linking = undefined;
  if (name === nameIn(control, field)) return;
  if (!link && others(name, control, field).length) linking = { field, name };
  else (control as Partial<Record<Field, string>>)[field] = name;
}

function unassign(control: Control, name: string, field?: Field) { // takes the port away from everything else
  for (const other of others(name, control, field)) {
    if (other.type === 'sequence') for (const { set } of other.steps) delete set[name];
    else for (const key of Object.keys(fields(other)) as Field[]) {
      if ((other !== control || key !== field) && nameIn(other, key) === name) (other as Partial<Record<Field, string>>)[key] = '';
    }
  }
}

function addPort(control: Sequence, name: string, link = false) { // to the step that is open, with the same power as the others there
  linking = undefined;
  if (!name) return;
  const { set } = control.steps[step];
  if (!link && !namesOf([control]).includes(name) && others(name, control).length) linking = { name };
  else set[name] ??= inReach(name, Object.values(set).at(-1) ?? 100);
}

const team = () => draft!.profile.bricks.length ? draft!.profile.bricks : saved.bricks; // a profile without a brick can get any of them
const least = (name: string) => lowest(name, team()) * 100;
const inReach = (name: string, power: number) => Math.max(least(name), power); // a light has nothing below zero


function setBrick(brick: BrickRef, on: boolean, link = false) {
  const { profile } = draft!;
  adding = undefined;
  const rest = profile.bricks.filter(({ id }) => id !== brick.id);
  const shared = sharedNames(brick, rest);
  if (on && !link && shared.length) adding = { brick, shared };
  else profile.bricks = on ? [...rest, brick] : rest;
}

// ---- The screen ----

const textInput = (id: string, label: string, value: string, change: (input: HTMLInputElement) => void, error = '') => html`
  <m3e-form-field ?error=${!!error}>
    <label slot="label" for=${id}>${label}</label>
    <input id=${id} .value=${value} @change=${(event: Event) => change(event.target as HTMLInputElement)}>
    <span slot="error">${error}</span>
  </m3e-form-field>`;

const numberInput = (id: string, label: string, value: number | undefined, [least, most]: number[], change: (value: number) => void, step = 1) => html`
  <m3e-form-field hide-subscript="always">
    <label slot="label" for=${id}>${label}</label>
    <input id=${id} type="number" min=${least} max=${most} step=${step} .value=${String(value ?? '')} @change=${({ target }: Event) => {
      const input = target as HTMLInputElement, typed = Number((Math.round(Number(input.value) / step) * step).toFixed(1));
      if (input.value) change(Math.max(least, Math.min(most, typed)));
      input.value = String(value ?? ''); // the page puts the new number there, if it was taken
    }}>
  </m3e-form-field>`;

const toggle = (id: string, label: string, on: boolean, change: (on: boolean) => void) => html`
  <label class="reverse">
    <m3e-switch id=${id} ?checked=${on} @change=${(event: Event) => change((event.currentTarget as HTMLInputElement).checked)}></m3e-switch>${label}
  </label>`;

const aboutLink = (question: string, control: Control, name: string, link: () => void, field?: Field) => html`
  <div class="question" role="alert">
    <p>${question}</p>
    <m3e-button class="link" size="small" variant="filled" @click=${link}>Link them</m3e-button>
    <m3e-button class="unassign" size="small" variant="outlined" @click=${() => { unassign(control, name, field); link(); }}>Unassign it there</m3e-button>
    <m3e-button class="other" size="small" variant="text" @click=${() => { linking = undefined; document.getElementById(`field-${field}`)?.focus(); }}>${field ? 'Use another name' : 'Leave it out'}</m3e-button>
  </div>`;

const nameSetup = (control: Control, field: Field, label: string) => {
  const asked = linking?.field === field ? linking : undefined;
  const name = asked?.name ?? nameIn(control, field), { bricks } = draft!.profile;
  const same = [...new Set(others(name, control, field).map(called))];
  const id = `field-${field}`;
  const options = [...new Set([...portNames(bricks), ...knownNames()])];
  return html`
    ${nameInput(id, label, name, options,
      input => { input.value = tidy(input.value, options); setName(control, field, input.value); },
      !name ? 'Without a name, it moves nothing' : asked ? '' : same.length ? `Linked with ${and(same)}`
      : bricks.length && !portNames(bricks).includes(name) ? 'No port has this name yet' : '')}
    ${asked ? aboutLink(`${name} is moved by ${and(same)} already. Link them? Then the one moved last counts.`, control, name, () => setName(control, field, name, true), field) : nothing}`;
};

const inputSetup = (control: Control, row: Row, label: string) => {
  const here = waiting?.row === row, all = taken ? Object.values(taken.inputs) : [];
  const shown = (kind: InputKind, input: string) => kind === 'keys' ? keyName(input) : input === saved.controller.stop ? `${input} (is Stop)` : input;
  return html`
    <div class="input" data-way=${row}>
      <span>${label}</span>
      <div class="row">
        ${row === 'stick' ? nothing : (['keys', 'pad'] as const).flatMap(kind => (control[kind][row] ?? []).map(input => html`
          <m3e-button class="assigned" size="extra-small" variant="tonal" aria-label="Remove ${shown(kind, input)}"
            @click=${() => { control[kind][row] = control[kind][row]!.filter(other => other !== input); }}>
            ${shown(kind, input)}<m3e-icon slot="trailing-icon" name="close"></m3e-icon>
          </m3e-button>`))}
        <m3e-button class="assign" size="extra-small" variant="outlined" @click=${() => here ? choose(control) : listen(control, row)}>${here ? 'Cancel' : row === 'stick' ? 'Assign a stick' : 'Assign'}</m3e-button>
      </div>
      ${here ? html`<p role="status">${waiting!.note}</p>` : nothing}
      ${taken?.row === row ? html`
        <div class="question" role="alert">
          <p>${row === 'stick' ? all[0].replace(/ \w+$/, '') : shown(taken.kind, all[0])} moves ${
            and([...new Set(taken.by.map(other => other === control ? 'this control another way' : called(other)))])} already. Use it here instead?</p>
          <m3e-button class="yes" size="small" variant="filled" @click=${() => assign(control, taken!.kind, taken!.inputs)}>Use it here</m3e-button>
          <m3e-button class="no" size="small" variant="text" @click=${() => { taken = undefined; }}>Leave it there</m3e-button>
        </div>` : nothing}
    </div>`;
};

const stepSetup = (control: Sequence) => {
  const { bricks } = draft!.profile, { set, seconds } = control.steps[step], asked = linking && !linking.field ? linking.name : '';
  const options = [...new Set([...portNames(bricks), ...knownNames()])], powers = Object.values(set);
  const names = [...new Set([...portNames(team()), ...namesOf(layout().controls)])];
  return html`
    <fieldset>
      <legend>Step ${step + 1}</legend>
      ${names.map((name, i) => html`
        <div class="port" data-name=${name}>
          <label class="reverse">
            <m3e-checkbox ?checked=${name in set || name === asked} @change=${(event: Event) => {
              if ((event.currentTarget as HTMLInputElement).checked) addPort(control, name);
              else { linking = undefined; delete set[name]; }
            }}></m3e-checkbox>${name}
          </label>
          ${name in set ? numberInput(`power-${i}`, 'Power in %', set[name], [least(name), 100], power => { set[name] = power; }) : nothing}
          ${name === asked ? aboutLink(`${name} is moved by ${and([...new Set(others(name, control).map(called))])} already. Link them? Then moving one of them stops the sequence.`, control, name, () => addPort(control, name, true)) : nothing}
        </div>`)}
      ${powers.length > 1 ? numberInput('allPowers', 'Power for all of them in %', powers.every(power => power === powers[0]) ? powers[0] : undefined, LIMITS.power,
        power => { for (const name in set) set[name] = inReach(name, power); }) : nothing}
      ${nameInput('stepPort', 'Another port name', '', options, input => {
        addPort(control, tidy(input.value, options));
        input.value = '';
      }, '')}
      ${numberInput('seconds', 'For how many seconds', seconds, LIMITS.seconds, seconds => { control.steps[step].seconds = seconds; }, 0.1)}
      <m3e-button id="removeStep" size="small" variant="text" @click=${() => { linking = undefined; control.steps.splice(step, 1); step = Math.max(0, step - 1); }}>Remove this step</m3e-button>
    </fieldset>`;
};

// Only one step is open at a time: all of them at once would keep the page busy for too long, and a connected brick would hang up.
const sequenceSetup = (control: Sequence) => {
  const { bricks } = draft!.profile, names = namesOf([control]);
  const same = [...new Set(names.flatMap(name => others(name, control)).map(called))];
  const missing = bricks.length ? names.filter(name => !portNames(bricks).includes(name)) : [];
  return html`
    ${toggle('repeat', 'Starts again at the end, until it is stopped', control.repeat, on => { control.repeat = on; })}
    <h3>Steps</h3>
    <p>A step sets the ticked ports to a power for a time. The others are at zero.</p>
    ${control.steps.map(({ set, seconds }, i) => html`
      <button class="step" type="button" aria-expanded=${i === step} @click=${() => { linking = undefined; step = i; }}>
        ${i + 1}. ${Object.entries(set).map(([name, power]) => `${name} ${power} %`).join(', ') || 'Nothing moves'}, ${seconds} s
      </button>
      ${i === step ? stepSetup(control) : nothing}`)}
    <m3e-button id="addStep" size="small" variant="outlined" @click=${() => { linking = undefined; step = control.steps.push(newStep()) - 1; }}>Add a step</m3e-button>
    ${same.length ? html`<p>Linked with ${and(same)}. Moving one of them stops the sequence.</p>` : nothing}
    ${missing.length ? html`<p>No port is called ${and(missing)} yet.</p>` : nothing}`;
};

function turn(control: Control, upright: boolean) { // a slider that lies down needs another place
  if (control.type !== 'slider') return;
  const next = { ...control, upright }, place = { ...next, w: control.h, h: control.w };
  const box = fits(layout(), place, control) ? place : room(layout(), [control.h, control.w], control) ?? room(layout(), sizes(layout(), next).smallest, control);
  note = box ? '' : 'There is no room to turn it.';
  if (box) Object.assign(control, { upright, x: box.x, y: box.y, w: box.w, h: box.h });
}

const controlPanel = (control: Control) => html`
  <h2>${KINDS[control.type].label}</h2>
  ${textInput('label', 'Label', control.label, input => { control.label = input.value.trim(); })}
  <div class="row icon">
    <m3e-icon name=${control.icon}></m3e-icon>
    <m3e-button id="pick" size="small" variant="tonal" aria-expanded=${picking} @click=${() => { picking = !picking; }}>${picking ? 'Keep this icon' : 'Change the icon'}</m3e-button>
  </div>
  ${picking ? html`<div class="icons">${ICONS.map(icon => html`
    <m3e-icon-button aria-label=${icon.replaceAll('_', ' ')} title=${icon.replaceAll('_', ' ')} variant=${icon === control.icon ? 'filled' : 'standard'}
      @click=${() => { control.icon = icon; picking = false; }}><m3e-icon name=${icon}></m3e-icon></m3e-icon-button>`)}</div>` : nothing}
  ${control.type === 'joystick' ? toggle('tracks', 'Steers with two tracks', control.tracks, on => { linking = undefined; control.tracks = on; }) : nothing}
  ${(Object.entries(fields(control)) as [Field, string][]).map(([field, label]) => nameSetup(control, field, label))}
  ${control.type === 'sequence' ? sequenceSetup(control) : nothing}
  ${control.type === 'button' ? html`
    ${toggle('mode', 'Stays on until the next press', control.mode === 'switch', on => { control.mode = on ? 'switch' : 'hold'; })}
    ${numberInput('power', 'Power in % (below 0 is backwards)', control.power, LIMITS.power, power => { control.power = power; })}` : nothing}
  ${control.type === 'slider' ? html`
    ${toggle('upright', 'Upright', control.upright, on => turn(control, on))}
    ${toggle('springs', 'Goes back to zero when let go', control.springs, on => { control.springs = on; })}
    ${numberInput('top', 'Top power in %', control.top, LIMITS.top, top => { control.top = top; })}` : nothing}
  <h3>Keys and controller</h3>
  ${(Object.entries(ways(control)) as [Way, string][]).map(([way, label]) => inputSetup(control, way, label))}
  ${control.type === 'joystick' ? inputSetup(control, 'stick', 'All ways') : control.type === 'slider' ? inputSetup(control, 'stick', 'Both ways') : nothing}
  <m3e-button id="remove" size="small" variant="outlined" @click=${() => { layout().controls.splice(layout().controls.indexOf(control), 1); choose(); }}>Remove this control</m3e-button>`;

const cells = (label: 'columns' | 'rows') => {
  const { columns, rows, controls } = layout();
  return numberInput(label, label === 'columns' ? 'Cells across' : 'Cells down', layout()[label], LIMITS[label], value => {
    const next = regrid({ columns, rows, controls }, { columns, rows, [label]: value });
    note = next ? '' : 'With so few cells, a control would get too small.';
    if (next) draft!.profile.layouts.desktop = next;
  });
};

const nameError = ({ profile: { name }, before }: Draft) => !name ? 'A profile needs a name' : nameTaken(name, before) ? 'Another profile has this name' : '';

const profilePanel = (now: Draft) => {
  const { bricks } = now.profile;
  const known = [...saved.bricks.map(({ id, model, name }) => ({ id, model, name })), ...bricks.filter(({ id }) => !find(id))];
  return html`
    <h2>Profile</h2>
    ${textInput('profileName', 'Name', now.profile.name, input => { now.profile.name = input.value.trim(); }, nameError(now))}
    <h3>Bricks</h3>
    ${known.length ? known.map(brick => toggle(`brick-${brick.id}`, `${brick.name} (${brick.id.slice(-4)})`,
      bricks.some(({ id }) => id === brick.id) || adding?.brick.id === brick.id, on => setBrick(brick, on))) : html`<p>Connect a brick under Settings first, or drive this profile: it takes the first brick.</p>`}
    ${adding ? html`
      <div class="question" role="alert">
        <p>${adding.brick.name} and another brick both have ports called ${and(adding.shared)}. Link them, so that they move together? Or rename them under Settings first.</p>
        <m3e-button class="link" size="small" variant="filled" @click=${() => setBrick(adding!.brick, true, true)}>Link them</m3e-button>
        <m3e-button class="no" size="small" variant="text" @click=${() => { adding = undefined; }}>Leave it out</m3e-button>
      </div>` : nothing}
    <h3>Grid</h3>
    <div class="pair">${cells('columns')}${cells('rows')}</div>
    <p>More cells let you place controls more finely.</p>`;
};

export const editorScreen = () => {
  const now = draft!, { bricks } = now.profile, dirty = typing || changed(now);
  return html`
    <h1>Edit ${now.profile.name || 'profile'}</h1>
    <div class="row">
      <m3e-button id="save" size="medium" variant="filled" ?disabled=${!dirty || !!nameError(now)} @click=${save}>Save</m3e-button>
      <m3e-button id="drive" size="medium" variant="tonal" href="#/drive/${encodeURIComponent(now.before)}">${dirty ? 'Drive as last saved' : 'Drive'}</m3e-button>
      <m3e-button id="discard" size="medium" variant="text" ?disabled=${!dirty || discarding} @click=${() => { choose(); discarding = true; }}>Discard changes</m3e-button>
      <div class="palettes">${(Object.entries(KINDS) as [Kind, typeof KINDS[Kind]][]).map(([kind, { label, icon }]) => html`
        <m3e-button class="palette" data-kind=${kind} size="medium" variant="outlined"
          @pointerdown=${(event: PointerEvent) => grab(event, fresh(kind), { fresh: true })} @pointermove=${pull} @pointerup=${drop} @pointercancel=${drop}
          @click=${() => add(kind)}><m3e-icon slot="icon" name=${icon}></m3e-icon>${label}</m3e-button>`)}</div>
    </div>
    ${discarding ? html`
      <div class="question" id="discarding" role="alert">
        <p>Throw away all changes since the last Save?</p>
        <m3e-button class="yes" size="small" variant="filled" @click=${discard}>Throw them away</m3e-button>
        <m3e-button class="no" size="small" variant="text" @click=${() => { discarding = false; }}>Keep them</m3e-button>
      </div>` : nothing}
    ${trouble ? html`<p id="trouble" role="alert">${trouble}</p>` : nothing}
    <p id="note" role="status">${note || (layout().controls.length ? 'Drag a control to move it, or its corner to change its size.' : 'Drag a control from above onto the grid.')}</p>
    <div class="workbench">
      <div id="grid" class="grid editing" .style=${`${size(layout())}; aspect-ratio: ${innerWidth} / ${innerHeight - 64}`}
        @pointerdown=${(event: Event) => { if (event.target === event.currentTarget) choose(); }}>
        ${drag?.place ? html`<div class="landing" .style=${area(drag.place)}></div>` : nothing}
        ${drag?.fresh && drag.over ? html`<div class="cell ${drag.control.type} dragged" .style=${area(drag.over)} inert>${face(drag.control, bricks)}</div>` : nothing}
        ${layout().controls.map(control => html`
          <div class="cell ${control.type} ${control === selected ? 'selected' : ''} ${control === drag?.control && drag.over ? 'dragged' : ''}" .style=${area(control === drag?.control && drag.over || control)} tabindex="0" role="group"
            aria-label="${called(control)}. Arrow keys move it, with Shift they change its size."
            @pointerdown=${(event: PointerEvent) => grab(event, control)} @pointermove=${pull} @pointerup=${drop} @pointercancel=${drop}
            @keydown=${(event: KeyboardEvent) => nudge(event, control)}>
            <div class="still" inert>${face(control, bricks)}</div>
            <div class="corner" @pointerdown=${(event: PointerEvent) => grab(event, control, { corner: true })} @pointermove=${pull} @pointerup=${drop} @pointercancel=${drop}></div>
          </div>`)}
      </div>
      <aside @input=${({ target }: Event) => { typing = target instanceof HTMLInputElement; }} @focusout=${() => { typing = false; }}>${keyed(selected, selected ? controlPanel(selected) : profilePanel(now))}</aside>
    </div>`;
};
