// The driving screen: the profile's controls fill the window, under a slim bar.
import '@m3e/icons/outlined/bluetooth';
import '@m3e/web/app-bar';
import '@m3e/web/button';
import '@m3e/web/form-field';
import '@m3e/web/option';
import '@m3e/web/select';
import { html, nothing } from 'lit';
import { type Brick, bricks, connecting } from './brick';
import { open, show, waitsForFocus } from './controls';
import { area, face, size } from './faces';
import { models, type PortType } from './models';
import { and, type BrickRef, called, inAddress, namesOf, type Profile } from './profile';
import { connectButton, stopButton } from './settings';
import { find, portNames, setPort, setTeam, sharedNames } from './store';

const leftOut = new Set<string>(); // the bricks and port names that the user wants left out, until the screen is opened again
let answer = { name: '', port: '', type: '' as PortType | '' }; // to the question about a port, as far as it goes

export function enter(profile?: Profile) {
  leftOut.clear();
  show(profile);
}

const nameOf = ({ id, name }: BrickRef) => find(id)?.name ?? name;
const linked = (id: string) => bricks.find(brick => brick.id === id && brick.link);

function join(profile: Profile, brick: Brick, instead?: BrickRef) {
  profile.bricks = [...profile.bricks.filter(({ id }) => id !== instead?.id), { id: brick.id, model: 'sbrick', name: brick.name }];
  setTeam(profile.name, profile.bricks);
}

const aboutBrick = (profile: Profile, brick: Brick) => {
  const shared = sharedNames(brick, profile.bricks);
  return html`
    <div class="question" role="alert">
      <p>${brick.name} is connected, but this profile is for ${and(profile.bricks.map(nameOf))}. Use it, too?
        ${shared.length ? `Both bricks have ports called ${and(shared)}. If you add it, those move together.` : nothing}</p>
      <m3e-button class="add" size="small" variant="filled" @click=${() => join(profile, brick)}>Add it</m3e-button>
      ${profile.bricks.filter(({ id }) => !linked(id)).map(missing => html`
        <m3e-button class="instead" size="small" variant="outlined" @click=${() => join(profile, brick, missing)}>Use it instead of ${nameOf(missing)}</m3e-button>`)}
      <m3e-button class="no" size="small" variant="text" @click=${() => leftOut.add(brick.id)}>Leave it out</m3e-button>
    </div>`;
};

const aboutName = (profile: Profile, name: string) => {
  if (answer.name !== name) answer = { name, port: '', type: '' };
  const ports = profile.bricks.flatMap(({ id }) => { const brick = find(id); return brick ? Object.keys(brick.ports).map(letter => ({ brick, letter })) : []; });
  const chosen = ports.find(({ brick, letter }) => `${brick.id} ${letter}` === answer.port);
  const before = chosen?.brick.ports[chosen.letter];
  const type = before && before.type !== 'unused' ? before.type : answer.type;
  const pick = (event: Event) => (event.currentTarget as HTMLSelectElement).value;
  return html`
    <div class="question" id="missing" role="alert">
      <p>No port is called ${name} yet. Which one is it?</p>
      <div class="row">
        <m3e-form-field>
          <label slot="label" for="which">Port</label>
          <m3e-select id="which" .value=${answer.port} @change=${(event: Event) => { answer.port = pick(event); }}>
            ${ports.map(({ brick, letter }) => html`<m3e-option value="${brick.id} ${letter}">${
              profile.bricks.length > 1 ? `${brick.name}, port` : 'Port'} ${letter}: ${
              brick.ports[letter].type === 'unused' ? 'not used' : brick.ports[letter].name || models[brick.model].types[brick.ports[letter].type].label}</m3e-option>`)}
          </m3e-select>
        </m3e-form-field>
        ${before?.type === 'unused' ? html`
          <m3e-form-field>
            <label slot="label" for="what">What is on it</label>
            <m3e-select id="what" .value=${answer.type} @change=${(event: Event) => { answer.type = pick(event) as PortType; }}>
              ${Object.entries(models[chosen!.brick.model].types).filter(([type]) => type !== 'unused')
                .map(([type, { label }]) => html`<m3e-option value=${type}>${label}</m3e-option>`)}
            </m3e-select>
          </m3e-form-field>` : nothing}
      </div>
      ${before?.type !== 'unused' && before?.name ? html`<p>It is called ${before.name} now. The new name counts in every profile.</p>` : nothing}
      <m3e-button class="yes" size="small" variant="filled" ?disabled=${!type}
        @click=${() => setPort(chosen!.brick.id, chosen!.letter, { ...before!, name, type: type as PortType })}>Use this port</m3e-button>
      <m3e-button class="no" size="small" variant="text" @click=${() => leftOut.add(name)}>Leave it out</m3e-button>
    </div>`;
};

const question = (profile: Profile) => { // one at a time, and only once there is a brick
  const brick = bricks.find(({ id, link }) => link && !leftOut.has(id) && !profile.bricks.some(brick => brick.id === id));
  if (brick && !profile.bricks.length) join(profile, brick); // the first one needs no question
  else if (brick) return aboutBrick(profile, brick);
  if (!profile.bricks.some(({ id }) => linked(id))) return nothing;
  const known = portNames(profile.bricks);
  const name = namesOf(profile.layouts.desktop.controls).find(name => !known.includes(name) && !leftOut.has(name));
  return name ? aboutName(profile, name) : nothing;
};

const aboutNameless = (profile: Profile) => { // controls that move nothing, because nobody has said what
  const nameless = profile.layouts.desktop.controls.filter(control => !namesOf([control]).length).map(called);
  return !nameless.length || leftOut.has('') ? nothing : html`
    <div class="question" id="nameless" role="status">
      <p>${and(nameless)} ${nameless.length > 1 ? 'have no port name yet, so they move' : 'has no port name yet, so it moves'} nothing.</p>
      <m3e-button class="yes" size="small" variant="filled" href="#/edit/${inAddress(profile)}">Edit the profile</m3e-button>
      <m3e-button class="no" size="small" variant="text" @click=${() => leftOut.add('')}>Leave it like this</m3e-button>
    </div>`;
};

const vitals = (ref: BrickRef) => {
  const brick = linked(ref.id);
  return html`<span class="vitals" slot="trailing"><b>${nameOf(ref)}</b> ${brick ? `${brick.battery || '–'} · ${brick.temperature || '–'}` : 'not connected'}</span>`;
};

export const driveScreen = () => {
  const profile = open!, { controls } = profile.layouts.desktop;
  const troubles = [connecting.message, waitsForFocus() ? 'The controller waits until you click this page.' : '', ...bricks.filter(({ id, trouble }) => trouble && profile.bricks.some(ref => ref.id === id))
    .map(({ name, trouble }) => `${name}: ${trouble}`)].filter(Boolean);
  const asked = question(profile);
  return html`
    <m3e-app-bar>
      <span slot="title">${profile.name}</span>
      ${profile.bricks.map(vitals)}
      ${profile.bricks.length && profile.bricks.every(({ id }) => linked(id)) ? nothing : connectButton(true)}
      ${stopButton()}
      <m3e-button id="close" slot="trailing" size="small" variant="text" href="#/profiles">Close</m3e-button>
    </m3e-app-bar>
    <main class="driving">
      <div class="notices">
        <p id="status" role="status">${troubles.join(' ')}</p>
        ${asked}
        ${aboutNameless(profile)}
      </div>
      <div class="grid" .style=${size(profile.layouts.desktop)}>
        ${controls.map(control => html`<div class="cell ${control.type}" .style=${area(control)}>${face(control, profile.bricks)}</div>`)}
        ${controls.length ? nothing : html`<p class="empty">This profile has no controls yet. <a href="#/edit/${inAddress(profile)}">Edit it</a></p>`}
      </div>
    </main>`;
};
