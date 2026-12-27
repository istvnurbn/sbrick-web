// The list of profiles: the user's own, and the examples that come with the app. Files go in and out here as well.
import '@m3e/icons/outlined/add';
import '@m3e/icons/outlined/download';
import '@m3e/icons/outlined/upload';
import '@m3e/web/button';
import '@m3e/web/card';
import '@m3e/web/form-field';
import '@m3e/web/icon';
import '@m3e/web/option';
import '@m3e/web/select';
import { html, nothing } from 'lit';
import { connecting } from './brick';
import { create, forgetDraft, unsaved } from './editor';
import { EXAMPLES } from './examples';
import { exportAll, exportProfile, read } from './files';
import { record } from './log';
import { and, type BrickRef, inAddress, type Profile } from './profile';
import { bringIn, clashes, type Content, deleteProfile, find, list, portsOf, resetPorts, saved, sharedNames, trouble } from './store';

let deleting = ''; // the name of the profile that the user is asked about
let resetting = ''; // the same, about its ports
let importing: { file: string; content: Content; instead: Map<string, string> } | undefined; // instead: which brick takes the place of one that is not known here, by ID
let news = ''; // what has become of the last file
export const enterProfiles = () => { importing = undefined; news = resetting = ''; };

const count = (things: unknown[], one: string) => `${things.length || 'No'} ${one}${things.length === 1 ? '' : 's'}`;
const short = ({ id, name }: BrickRef) => `${find(id)?.name ?? name} (${id.slice(-4)})`;

async function open(input: HTMLInputElement) {
  const file = input.files![0];
  input.value = ''; // so that the same file can be chosen again
  enterProfiles();
  try {
    if (file.size > 5e6) throw new Error('It is too big. The browser could not keep it.');
    importing = { file: file.name, content: read(await file.text()), instead: new Map() };
  } catch (error) {
    record(news = `${file.name} was not imported, and nothing has changed. ${(error as Error).message}`);
  }
}

// The bricks of a profile from the file, after the answers so far
const team = ({ bricks }: Profile) => [...new Map(bricks.map(brick => {
  const { id, model, name } = find(importing!.instead.get(brick.id) ?? '') ?? brick;
  return [id, { id, model, name }];
})).values()];

function bring(replace: boolean) {
  const { file, content } = importing!;
  if (replace) clashes(content).profiles.forEach(forgetDraft);
  record(`importing ${file}: ${replace ? 'Replace' : 'Add'}`);
  const now = bringIn({ ...content, profiles: content.profiles.map(profile => ({ ...profile, bricks: team(profile) })) }, replace);
  enterProfiles();
  news = now.length ? `${file} is imported. New here: ${and(now)}.` : `${file}: all of it was here already.`;
}

const aboutFile = ({ file, content, instead }: NonNullable<typeof importing>) => {
  const { bricks, profiles, controller } = content, clash = clashes(content);
  const strangers = [...new Map(profiles.flatMap(({ bricks }) => bricks).map(brick => [brick.id, brick])).values()]
    .filter(({ id }) => !find(id) && !bricks.some(brick => brick.id === id));
  const different = [...clash.profiles, ...clash.bricks.map(brick => `the ports of ${short(brick)}`), ...clash.stop ? [`the controller's Stop button (${saved.controller.stop})`] : []];
  const lost = clash.profiles.filter(unsaved);
  return html`
    <div class="question" id="importing" role="alert">
      <p>In <b>${file}</b>:</p>
      <ul>
        ${profiles.length ? html`<li>${count(profiles, 'profile')}: ${and(profiles.map(({ name }) => name))}</li>` : nothing}
        ${bricks.length ? html`<li>The ports of ${count(bricks, 'brick')}: ${and(bricks.map(short))}</li>` : nothing}
        ${controller ? html`<li>Stop on the controller: ${controller.stop}</li>` : nothing}
      </ul>
      ${strangers.map(brick => {
        const users = profiles.filter(({ bricks }) => bricks.some(({ id }) => id === brick.id)), names = and(users.map(({ name }) => name));
        const chosen = find(instead.get(brick.id) ?? '');
        const shared = chosen ? [...new Set(users.flatMap(profile => sharedNames(chosen, team(profile).filter(({ id }) => id !== chosen.id))))] : [];
        return !saved.bricks.length ? html`<p>This browser does not know ${short(brick)}, the brick of ${names}. When you drive, the app asks about the brick you connect.</p>` : html`
          <p>This browser does not know ${short(brick)}, the brick of ${names}. Which one should take its place?</p>
          <m3e-form-field>
            <label slot="label" for="instead-${brick.id}">Instead of ${short(brick)}</label>
            <m3e-select id="instead-${brick.id}" .value=${chosen?.id ?? 'later'} @change=${(event: Event) => instead.set(brick.id, (event.currentTarget as HTMLSelectElement).value)}>
              <m3e-option value="later">Ask me when I drive</m3e-option>
              ${saved.bricks.map(brick => html`<m3e-option value=${brick.id}>${short(brick)}</m3e-option>`)}
            </m3e-select>
          </m3e-form-field>
          ${shared.length ? html`<p>Another brick of this profile has ports called ${and(shared)}, too. They will move together.</p>` : nothing}`;
      })}
      ${different.length ? html`
        <p>What you have is different: ${and(different)}.</p>
        <p><b>Add</b> keeps what you have. ${clash.profiles.length ? 'A profile from the file with the same name gets a number.' : nothing}</p>
        <p><b>Replace</b> takes them from the file, and keeps everything else. ${lost.length ? `Your changes to ${and(lost)} that are not saved yet get lost.` : nothing}</p>` : nothing}
      <m3e-button class="add" size="small" variant="filled" @click=${() => bring(false)}>Add</m3e-button>
      ${different.length ? html`<m3e-button class="replace" size="small" variant="outlined" @click=${() => bring(true)}>Replace</m3e-button>` : nothing}
      <m3e-button class="no" size="small" variant="text" @click=${enterProfiles}>Cancel</m3e-button>
    </div>`;
};

const card = (profile: Profile, own: boolean) => {
  const used = portsOf(profile);
  return html`
  <m3e-card class="profile" variant="outlined" data-name=${profile.name}>
    <h2 slot="header">${profile.name}</h2>
    <div slot="content">
      <p>${count(profile.layouts.desktop.controls, 'control')}${own ? ` · ${profile.bricks.map(({ id, name }) => find(id)?.name ?? name).join(', ') || 'no brick yet'}` : nothing}</p>
      ${own && unsaved(profile.name) ? html`<p>It has changes that are not saved yet. Drive and Export leave them out.</p>` : nothing}
      ${resetting === profile.name && used.length ? html`
        <div class="question" role="alert">
          <p>Reset these ports?</p>
          <ul>${used.map(({ brick, ports }) => html`<li>${short(brick)}: ${list(ports)}</li>`)}</ul>
          <p>They become Not used, for all profiles. When you drive, the app asks again which port is which. The controls and their keys stay.</p>
          <m3e-button class="yes" size="small" variant="filled" @click=${() => { resetting = ''; for (const { brick, ports } of used) resetPorts(brick, ports); }}>Reset them</m3e-button>
          <m3e-button class="no" size="small" variant="text" @click=${() => { resetting = ''; }}>Keep them</m3e-button>
        </div>` : nothing}
      ${deleting === profile.name ? html`
        <div class="question" role="alert">
          <p>Delete ${profile.name}? The port setup of your bricks stays.</p>
          <m3e-button class="yes" size="small" variant="filled" @click=${() => { deleting = ''; forgetDraft(profile.name); deleteProfile(profile.name); }}>Delete it</m3e-button>
          <m3e-button class="no" size="small" variant="text" @click=${() => { deleting = ''; }}>Keep it</m3e-button>
        </div>` : nothing}
    </div>
    <div class="row" slot="actions">
      <m3e-button class="drive" size="medium" variant="filled" href="#/drive/${inAddress(profile)}">Drive</m3e-button>
      ${own ? html`<m3e-button class="edit" size="medium" variant="tonal" href="#/edit/${inAddress(profile)}">Edit</m3e-button>
        <m3e-button class="export" size="medium" variant="text" @click=${() => exportProfile(profile)}>Export</m3e-button>` : nothing}
      ${own ? nothing : html`<m3e-button class="copy" size="medium" variant="tonal" @click=${() => create(profile)}>Copy</m3e-button>`}
      ${resetting === profile.name && used.length ? nothing : html`
        <m3e-button class="reset" size="medium" variant="text" ?disabled=${!used.length} @click=${() => { resetting = profile.name; deleting = ''; }}>Reset ports</m3e-button>`}
      ${own && deleting !== profile.name ? html`
        <m3e-button class="delete" size="medium" variant="text" @click=${() => { deleting = profile.name; resetting = ''; }}>Delete</m3e-button>` : nothing}
    </div>
  </m3e-card>`;
};

export const profilesScreen = () => html`
  <h1>Profiles</h1>
  <p id="status" role="status">${connecting.message}</p>
  ${trouble ? html`<p id="trouble" role="alert">${trouble}</p>` : nothing}
  <div class="row">
    <m3e-button id="new" size="medium" variant="filled" @click=${() => create()}>
      <m3e-icon slot="icon" name="add"></m3e-icon>New profile
    </m3e-button>
    <m3e-button id="import" size="medium" variant="tonal" @click=${() => document.getElementById('file')!.click()}>
      <m3e-icon slot="icon" name="upload"></m3e-icon>Import a file
    </m3e-button>
    <input id="file" type="file" accept=".json" hidden @change=${(event: Event) => open(event.target as HTMLInputElement)}>
    <m3e-button id="export" size="medium" variant="tonal" ?disabled=${!saved.profiles.length && !saved.bricks.length} @click=${exportAll}>
      <m3e-icon slot="icon" name="download"></m3e-icon>Export everything
    </m3e-button>
  </div>
  <p id="news" role="status">${news}</p>
  ${importing ? aboutFile(importing) : nothing}
  <div class="cards own">${saved.profiles.map(profile => card(profile, true))}</div>
  <h2>Examples</h2>
  <p>You can drive these as they are. To change one, copy it.</p>
  <div class="cards">${EXAMPLES.map(profile => card(profile, false))}</div>`;
