// The Settings screen: one card for each brick that this browser knows, with its ports, the port tester and its name.
import '@m3e/icons/outlined/bluetooth';
import '@m3e/icons/outlined/download';
import '@m3e/icons/outlined/stop_circle';
import '@m3e/web/autocomplete';
import '@m3e/web/button';
import '@m3e/web/card';
import '@m3e/web/form-field';
import '@m3e/web/icon';
import '@m3e/web/option';
import '@m3e/web/select';
import '@m3e/web/slider';
import '@m3e/web/switch';
import { html, nothing, svg } from 'lit';
import { live } from 'lit/directives/live.js';
import { type Brick, bricks, bytesOf, connect, connecting, LONGEST_NAME } from './brick';
import { controller, leave, press, stop, stopped, takeInput, test } from './controls';
import { EXAMPLES } from './examples';
import { saveLog } from './log';
import { models, type PortType } from './models';
import { and, called } from './profile';
import { find, forget, inUse, knownNames, type Port, resetPorts, type SavedBrick, saved, setControllerStop, setPort, tidy, trouble } from './store';

// A change that gives a port the name of another port on the same brick. It waits until the user links them or takes another name.
const waiting = new Map<string, Port>();
const drafts = new Map<string, string>(); // brick names as they are being typed
let forgetting = ''; // the ID of the brick that the user is asked about
let resetting = ''; // the same, about its ports
let choosing = false; // waits for the controller's new Stop button
let wanted = ''; // that button, if a profile uses it already

// Building one port takes about 50 ms, and a connected brick hangs up if the page is busy for too long. So only one is added at a time.
let built = 0, turn = 0;
export const enterSettings = () => { built = 0; choosing = false; wanted = resetting = ''; };

const field = (id: string, port: string) => `name-${id}-${port}`;
const shown = (brick: SavedBrick, port: string) => waiting.get(field(brick.id, port)) ?? brick.ports[port];
const twins = (brick: SavedBrick, port: string, name: string) => Object.keys(brick.ports)
  .filter(other => other !== port && name && brick.ports[other].type !== 'unused' && brick.ports[other].name === name);

function edit(id: string, port: string, change: Partial<Port>, link = false) {
  const brick = find(id)!;
  const before = brick.ports[port];
  const next = { ...shown(brick, port), ...change };
  const linked = link || before.type !== 'unused' && before.name === next.name;
  if (next.type !== 'unused' && !linked && twins(brick, port, next.name).length) return void waiting.set(field(id, port), next);
  waiting.delete(field(id, port));
  if (JSON.stringify(next) !== JSON.stringify(before)) setPort(id, port, next);
}

function rename(input: HTMLInputElement, id: string, port: string) {
  input.value = tidy(input.value, knownNames(find(id)!.ports[port]));
  edit(id, port, { name: input.value });
}

function forgetBrick(id: string) {
  const index = bricks.findIndex(brick => brick.id === id);
  if (index >= 0) bricks.splice(index, 1);
  forgetting = '';
  drafts.delete(id);
  for (const port in find(id)!.ports) waiting.delete(field(id, port));
  forget(id);
}

function free(brick: SavedBrick, ports = Object.keys(brick.ports)) {
  for (const port of ports) waiting.delete(field(brick.id, port));
  resetPorts(brick, Object.fromEntries(ports.map(port => [port, brick.ports[port]])));
}

const letters = (ports: string[]) => `port${ports.length > 1 ? 's' : ''} ${ports.join(' and ')}`;

const vitals = (brick: Brick) => html`
  <dl>
    <div><dt>Battery</dt><dd>${brick.battery || '–'}</dd></div>
    <div><dt>Brick temperature</dt><dd>${brick.temperature || '–'}</dd></div>
  </dl>`;

// Chrome sends no click for a second finger, so Stop does not wait for the click of a finger.
export const stopButton = () => html`
  <m3e-button id="stop" slot="trailing" size="medium" variant="filled" @pointerdown=${stop} @click=${stop}>
    <m3e-icon slot="icon" name="stop_circle"></m3e-icon>Stop
  </m3e-button>`;

// A text field for a port name, with a list of the names that are known already
export const nameInput = (id: string, label: string, name: string, options: string[], change: (input: HTMLInputElement) => void, hint: string, disabled = false) => {
  const changed = () => change(document.getElementById(id) as HTMLInputElement);
  return html`
    <m3e-form-field hide-subscript="never">
      <label slot="label" for=${id}>${label}</label>
      <input id=${id} .value=${name} ?disabled=${disabled} @change=${changed}>
      <span slot="hint">${hint}</span>
    </m3e-form-field>
    <m3e-autocomplete for=${id} hide-no-data @change=${changed}>${options.map(name => html`<m3e-option>${name}</m3e-option>`)}</m3e-autocomplete>`;
};

export const connectButton = (inBar = false) => html`
  <m3e-button id="connect" slot=${inBar ? 'trailing' : nothing} size=${inBar ? 'small' : 'medium'} variant="filled" ?disabled=${connecting.busy || !navigator.bluetooth} @click=${() => connect()}>
    <m3e-icon slot="icon" name="bluetooth"></m3e-icon>${bricks.some(brick => brick.link) ? 'Connect another brick' : 'Connect'}
  </m3e-button>`;

const drawing = (brick: SavedBrick) => {
  const { width, height, ports } = models[brick.model].drawing;
  return html`
    <svg viewBox="-2 -2 ${width + 4} ${height + 4}" role="img" aria-label="The brick from above, with its ports ${Object.keys(ports).join(', ')}">
      ${Object.entries(ports).map(([port, [x, y, w, h]]) => svg`
        <g class=${brick.ports[port].type}>
          <rect x=${x} y=${y} width=${w} height=${h} rx="8"></rect>
          <circle cx=${x + w * 0.27} cy=${y + h * 0.27} r=${w * 0.15}></circle>
          <circle cx=${x + w * 0.73} cy=${y + h * 0.27} r=${w * 0.15}></circle>
          <text x=${x + w / 2} y=${y + h * 0.85}>${port}</text>
        </g>`)}
    </svg>`;
};

const tester = (brick: Brick | undefined, port: string, { type }: Port, lowest: number) => {
  const off = stopped || !brick?.link || type === 'unused';
  const percent = Math.round((brick?.tests.get(port) ?? 0) * 100);
  const letGo = () => { if (brick) test(brick, port, 0); };
  return html`
    <div class="tester">
      <m3e-slider min=${lowest * 100} max="100" ?centered=${lowest < 0} ?disabled=${off}
        @pointerdown=${{ capture: true, handleEvent: (event: PointerEvent) => press(event, letGo) }}
        @input=${(event: Event) => { if (brick) test(brick, port, Number((event.target as HTMLInputElement).value) / 100); }}
        @change=${letGo} @focusout=${() => leave(letGo)}>
        <m3e-slider-thumb aria-label="Test port ${port}" .value=${live(percent)}></m3e-slider-thumb>
      </m3e-slider>
      <output>${percent} %</output>
    </div>`;
};

const portSetup = (brick: SavedBrick, port: string) => {
  const { types } = models[brick.model];
  const setup = shown(brick, port);
  const id = field(brick.id, port);
  const others = twins(brick, port, setup.name);
  const used = setup.type !== 'unused';
  return html`
    <fieldset data-port=${port}>
      <legend>Port ${port}</legend>
      <m3e-form-field>
        <label slot="label" for="type-${id}">Type</label>
        <m3e-select id="type-${id}" .value=${setup.type}
          @change=${(event: Event) => edit(brick.id, port, { type: (event.currentTarget as HTMLSelectElement).value as PortType })}>
          ${Object.entries(types).map(([type, { label }]) => html`<m3e-option value=${type}>${label}</m3e-option>`)}
        </m3e-select>
      </m3e-form-field>
      ${nameInput(id, 'Name', setup.name, knownNames(brick.ports[port]), input => rename(input, brick.id, port),
        !used || waiting.has(id) ? '' : !setup.name ? 'Without a name, only the tester can move it'
        : others.length ? `Moves together with ${letters(others)}` : '', !used)}
      ${waiting.has(id) ? html`
        <div class="question" role="alert">
          <p>${others.length ? `${setup.name} is already the name of ${letters(others)}. Link them, so that they always move together? Unassign sets ${letters(others)} to Not used.`
            : `Call this port ${setup.name}?`}</p>
          <m3e-button class="link" size="small" variant="filled" @click=${() => edit(brick.id, port, {}, true)}>
            ${others.length ? 'Link them' : 'Yes'}
          </m3e-button>
          ${others.length ? html`<m3e-button class="unassign" size="small" variant="outlined"
            @click=${() => { free(brick, others); edit(brick.id, port, {}, true); }}>Unassign ${letters(others)}</m3e-button>` : nothing}
          <m3e-button class="other" size="small" variant="text" @click=${() => {
            const { type, name } = brick.ports[port];
            edit(brick.id, port, { name: type === 'unused' ? '' : name });
            document.getElementById(id)!.focus();
          }}>Use another name</m3e-button>
        </div>` : nothing}
      <label class="reverse">
        <m3e-switch ?checked=${setup.reverse} ?disabled=${!used}
          @change=${(event: Event) => edit(brick.id, port, { reverse: (event.currentTarget as HTMLInputElement).checked })}></m3e-switch>
        Reverse
      </label>
      ${tester(bricks.find(({ id }) => id === brick.id), port, brick.ports[port], types[brick.ports[port].type].lowest)}
    </fieldset>`;
};

const nameSetup = (brick: Brick) => {
  const draft = drafts.get(brick.id) ?? brick.name;
  const name = draft.trim();
  const length = bytesOf(name).length;
  return html`
    <div class="row rename">
      <m3e-form-field ?error=${length > LONGEST_NAME}>
        <label slot="label" for="name-${brick.id}">Name in the brick</label>
        <input id="name-${brick.id}" .value=${draft} @input=${(event: Event) => drafts.set(brick.id, (event.target as HTMLInputElement).value)}>
        <span slot="hint">${length} of ${LONGEST_NAME} bytes. Letters like é take two.</span>
        <span slot="error">${length} bytes, but the brick only keeps ${LONGEST_NAME}. Letters like é take two.</span>
      </m3e-form-field>
      <m3e-button size="medium" variant="tonal" ?disabled=${!length || length > LONGEST_NAME || name === brick.name}
        @click=${() => { drafts.delete(brick.id); brick.rename(name); }}>Rename</m3e-button>
    </div>
    <p class="renaming" role="status">${brick.renaming}</p>`;
};

const card = (known: SavedBrick) => {
  const brick = bricks.find(({ id }) => id === known.id);
  return html`
    <m3e-card class="brick" variant="outlined" data-id=${known.id}>
      <h2 slot="header">${known.name}</h2>
      <div slot="content">
        <p role="status">${brick?.status ?? 'Not connected.'}</p>
        ${brick ? vitals(brick) : nothing}
        <dl><div><dt>Brick ID</dt><dd>${known.id}</dd></div></dl>
        ${brick?.link ? nameSetup(brick) : nothing}
        <h3>Ports</h3>
        <p>Ports with the same name move together. The slider tests a port: it goes back when you let go.</p>
        ${drawing(known)}
        <div class="ports">${Object.keys(models[known.model].drawing.ports).map(port => turn++ < built ? portSetup(known, port) : nothing)}</div>
        ${resetting === known.id ? html`
          <div class="question" role="alert">
            <p>Reset all ports of ${known.name}? They become Not used, without a name. When you drive, the app asks again which port is which.</p>
            <m3e-button class="yes" size="small" variant="filled" @click=${() => { resetting = ''; free(known); }}>Reset them</m3e-button>
            <m3e-button class="no" size="small" variant="text" @click=${() => { resetting = ''; }}>Keep them</m3e-button>
          </div>` : nothing}
        ${!brick?.link && forgetting === known.id ? html`
          <div class="question" role="alert">
            <p>Forget ${known.name}? This deletes its port setup from this browser. The brick itself does not change.</p>
            <m3e-button class="yes" size="small" variant="filled" @click=${() => forgetBrick(known.id)}>Forget it</m3e-button>
            <m3e-button class="no" size="small" variant="text" @click=${() => { forgetting = ''; }}>Keep it</m3e-button>
          </div>` : nothing}
      </div>
      <div class="row" slot="actions">
        ${brick?.link ? html`
          <m3e-button class="disconnect" size="medium" @click=${() => brick.disconnect()}>Disconnect</m3e-button>`
          : forgetting === known.id ? nothing : html`
          <m3e-button class="forget" size="medium" @click=${() => { forgetting = known.id; resetting = ''; }}>Forget this brick</m3e-button>`}
        ${resetting === known.id ? nothing : html`
          <m3e-button class="reset" size="medium" ?disabled=${!inUse(known)} @click=${() => { resetting = known.id; forgetting = ''; }}>Reset ports</m3e-button>`}
      </div>
    </m3e-card>`;
};

const users = (input: string) => [...saved.profiles, ...EXAMPLES].flatMap(({ name, layouts }) => layouts.desktop.controls
  .filter(({ pad }) => Object.values(pad).some(inputs => inputs.includes(input))).map(control => `${called(control)} in ${name}`));

function chooseStop(on: boolean) {
  choosing = on;
  wanted = '';
  takeInput(!on ? undefined : (input, kind) => {
    if (kind === 'keys' && input !== 'Escape') return;
    chooseStop(false);
    if (kind === 'keys' || input === saved.controller.stop) return;
    if (users(input).length) wanted = input;
    else setControllerStop(input);
  });
}

const controllerSetup = () => html`
  <h2>Controller</h2>
  <p id="controller">${controller}</p>
  <div class="row">
    <span id="padStop">Stop: <b>${saved.controller.stop}</b></span>
    <m3e-button id="chooseStop" size="small" variant="tonal" @click=${() => chooseStop(!choosing)}>${choosing ? 'Cancel' : 'Choose another button'}</m3e-button>
  </div>
  ${choosing ? html`<p id="choosing" role="status">Press the button on the controller that should be Stop. Esc cancels.</p>` : nothing}
  ${wanted ? html`
    <div class="question" role="alert">
      <p>${wanted} moves ${and(users(wanted))} already. Make it Stop? Then it only stops.</p>
      <m3e-button class="yes" size="small" variant="filled" @click=${() => { setControllerStop(wanted); wanted = ''; }}>Make it Stop</m3e-button>
      <m3e-button class="no" size="small" variant="text" @click=${() => { wanted = ''; }}>Keep ${saved.controller.stop}</m3e-button>
    </div>` : nothing}`;

export const settings = () => {
  built = Math.min(built, turn) + 1;
  turn = 0;
  return html`
  <h1>Settings</h1>
  <div class="row">
    ${connectButton()}
    <m3e-button id="byName" size="medium" variant="text" ?disabled=${connecting.busy || !navigator.bluetooth} @click=${() => connect(true)}>
      Not in the list? Search by name
    </m3e-button>
  </div>
  <p id="status" role="status">${connecting.message}</p>
  ${trouble ? html`<p id="trouble" role="alert">${trouble}</p>` : nothing}
  <div class="cards">${saved.bricks.map(card)}</div>
  ${controllerSetup()}
  <h2>Log</h2>
  <p>Everything sent to a brick is logged in this browser.</p>
  <m3e-button id="saveLog" size="medium" variant="tonal" @click=${saveLog}>
    <m3e-icon slot="icon" name="download"></m3e-icon>Save log
  </m3e-button>`;
};
