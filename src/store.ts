// What the browser remembers between visits. It has the same form as a file with everything in it, see README.md.
import { EXAMPLES } from './examples';
import { lasting, record, storage } from './log';
import { type ModelName, models, type PortType } from './models';
import { type BrickRef, completeProfile, inAddress, namesOf, type Profile } from './profile';

export interface Port { type: PortType; name: string; reverse: boolean }
export interface SavedBrick { id: string; model: ModelName; name: string; ports: Record<string, Port> }
const UNUSED: Port = { type: 'unused', name: '', reverse: false };
export const FORMAT = 'sbrick-web', VERSION = 1;
interface Saved { format: string; version: number; controller: { stop: string }; bricks: SavedBrick[]; profiles: Profile[] }

export let trouble = lasting ? '' : 'This browser saves nothing for this page, so the setup is lost when you close it.';
export let saved = load();

function load(): Saved {
  const text = storage.sbrickWeb ?? '{}';
  const all = ({ controller, bricks = [], profiles = [] }: Partial<Saved>): Saved => ({ format: FORMAT, version: VERSION,
    controller: { stop: 'Right face button', ...controller }, bricks: bricks.map(completeBrick), profiles: profiles.map(completeProfile) });
  try {
    return all(JSON.parse(text));
  } catch (error) {
    record(`the saved setup could not be read: ${(error as Error).message}. It was: ${text}`); // so that it can still be rescued
    return all({});
  }
}

type Incomplete = Partial<Omit<SavedBrick, 'ports'>> & { ports?: Record<string, Partial<Port>> };

export function completeBrick({ id = '', model = 'sbrick', name = 'SBrick', ports = {} }: Incomplete): SavedBrick { // missing fields get the standard value
  const port = (port: string) => [port, { ...UNUSED, ...ports[port] }];
  return { id, model, name, ports: Object.fromEntries(models[model].channels.toSorted().map(port)) };
}

// Another tab has saved something. Without this, a name it has just taken would still look free here.
addEventListener('storage', ({ key }) => { if (key === 'sbrickWeb') saved = everything(); });

function change(edit: (saved: Saved) => void) {
  saved = everything();
  edit(saved);
  try {
    storage.sbrickWeb = JSON.stringify(saved);
    if (lasting) trouble = '';
  } catch (error) {
    record(trouble = `Your changes could not be saved: ${(error as Error).message}`);
  }
}

export const everything = () => trouble ? saved : load(); // another tab may have saved something since. In trouble, only this one has it all.

export const find = (id: string) => saved.bricks.find(brick => brick.id === id);

export function remember(id: string, name: string) {
  change(({ bricks }) => {
    const known = bricks.find(brick => brick.id === id);
    if (known) known.name = name;
    else bricks.push(completeBrick({ id, name }));
  });
}

export function forget(id: string) {
  const { name, ports } = find(id)!;
  record(`forgot ${name} (${id.slice(-4)}). It had ${list(ports)}`); // so that it can still be rescued
  change(saved => { saved.bricks = saved.bricks.filter(brick => brick.id !== id); });
}

export function setPort(id: string, port: string, next: Port) {
  const before = find(id)!;
  change(({ bricks }) => { // another tab may have forgotten the brick, and then it comes back
    const known = bricks.find(brick => brick.id === id) ?? bricks[bricks.push(before) - 1];
    known.ports[port] = next;
  });
  record(`${describe(port, next)} (${id.slice(-4)})`);
}

export function resetPorts({ id, name }: SavedBrick, ports: Record<string, Port>) {
  record(`reset the ports of ${name} (${id.slice(-4)}). They were ${list(ports)}`); // so that they can still be rescued
  change(({ bricks }) => {
    const known = bricks.find(brick => brick.id === id); // another tab may have forgotten the brick, and then there is nothing to reset
    if (known) for (const port in ports) known.ports[port] = { ...UNUSED };
  });
}

export function setControllerStop(input: string) {
  change(saved => { saved.controller = { stop: input }; });
  record(`Stop on the controller is now: ${input}`);
}

export const list = (ports: Record<string, Port>) => Object.entries(ports).map(([port, setup]) => describe(port, setup)).join('; ');
const describe = (port: string, { type, name, reverse }: Port) =>
  `port ${port}: ${type}${type === 'unused' ? '' : ` "${name}"${reverse ? ', reversed' : ''}`}`;

// ---- Ports by name ----

const SUGGESTIONS = ['Drive', 'Steering', 'Left track', 'Right track', 'Headlights', 'Winch'];

const namedPorts = (ids: string[]) => saved.bricks.filter(({ id }) => ids.includes(id)).flatMap(brick =>
  Object.values(brick.ports).filter(({ type, name }) => type !== 'unused' && name).map(port => ({ ...port, model: brick.model })));

export const portNames = (team: { id: string }[]) => namedPorts(team.map(({ id }) => id)).map(({ name }) => name);
// The ports that a profile moves, by brick. Without a brick of its own, it can get any of them.
export const portsOf = ({ bricks, layouts }: Profile) => {
  const names = namesOf(layouts.desktop.controls);
  return saved.bricks.filter(({ id }) => !bricks.length || bricks.some(brick => brick.id === id))
    .map(brick => ({ brick, ports: Object.fromEntries(Object.entries(brick.ports).filter(([, { type, name }]) => type !== 'unused' && names.includes(name))) }))
    .filter(({ ports }) => Object.keys(ports).length);
};
export const sharedNames = (brick: { id: string }, team: BrickRef[]) => // these would move together
  [...new Set(portNames([brick]))].filter(name => portNames(team).includes(name));

// How far down a name goes: a light stops at zero, everything else also turns the other way
export const lowest = (name: string, team: BrickRef[]) => {
  const ports = namedPorts(team.map(({ id }) => id)).filter(port => port.name === name);
  return ports.length ? Math.min(...ports.map(({ type, model }) => models[model].types[type].lowest)) : -1;
};

export const knownNames = (except?: Port) => [...new Set([...SUGGESTIONS,
  ...saved.bricks.flatMap(({ ports }) => Object.values(ports)).filter(port => port !== except && port.type !== 'unused' && port.name).map(({ name }) => name),
  ...saved.profiles.flatMap(({ layouts }) => namesOf(layouts.desktop.controls))])];

// "drive" and "Drive" are the same name, or the port would silently stay still
export const tidy = (typed: string, known: string[]) => known.find(name => name.toLowerCase() === typed.trim().toLowerCase()) ?? typed.trim();

// ---- What comes in from a file ----

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const inUse = ({ ports }: SavedBrick) => Object.values(ports).some(({ type }) => type !== 'unused');
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export type Content = Pick<Saved, 'bricks' | 'profiles'> & Partial<Pick<Saved, 'controller'>>;

// What the file and the browser both have, but not alike. A brick with nothing on its ports is as good as new, and so is a browser with only such bricks.
export const clashes = ({ controller, bricks, profiles }: Content) => ({
  profiles: saved.profiles.filter(mine => profiles.some(theirs => sameName(mine.name, theirs.name) && !same(mine, theirs))).map(({ name }) => name),
  bricks: saved.bricks.filter(mine => inUse(mine) && bricks.some(theirs => mine.id === theirs.id && !same(mine.ports, theirs.ports))),
  stop: !!controller && controller.stop !== saved.controller.stop && (saved.profiles.length > 0 || saved.bricks.some(inUse)),
});

export function bringIn(content: Content, replace: boolean): string[] { // returns what is new or different now
  const news: string[] = [];
  change(saved => {
    const clash = clashes(content), { controller } = content;
    for (const theirs of content.bricks) {
      const mine = saved.bricks.find(({ id }) => id === theirs.id);
      if (mine && (same(mine.ports, theirs.ports) || !replace && inUse(mine))) continue;
      if (mine) record(`replaced the ports of ${mine.name} (${mine.id.slice(-4)}). They were ${list(mine.ports)}`); // so that they can still be rescued
      if (mine) mine.ports = theirs.ports; // the name comes from the brick itself
      else saved.bricks.push(theirs);
      news.push(`the ports of ${(mine ?? theirs).name}`);
      record(`${list(theirs.ports)} (${theirs.id.slice(-4)})`);
    }
    for (const theirs of content.profiles) {
      const index = saved.profiles.findIndex(({ name }) => sameName(name, theirs.name)), mine = saved.profiles[index];
      if (same(mine, theirs)) continue;
      if (mine && replace) record(`replaced the profile "${mine.name}". It was: ${JSON.stringify(mine)}`);
      const next = mine && replace ? theirs : { ...theirs, name: freeName(theirs.name) };
      saved.profiles.splice(mine && replace ? index : saved.profiles.length, 1, next);
      news.push(next.name);
      record(`saved the profile "${next.name}": ${JSON.stringify(next)}`);
    }
    if (controller && controller.stop !== saved.controller.stop && (replace || !clash.stop)) {
      saved.controller = controller;
      news.push(`Stop on the controller (${controller.stop})`);
      record(`Stop on the controller is now: ${controller.stop}`);
    }
  });
  return news;
}

// ---- Profiles. The app knows them by name, so no two may have the same one. ----

export const ownProfile = (address: string) => saved.profiles.find(profile => inAddress(profile) === address);
export const findProfile = (address: string) => ownProfile(address) ?? EXAMPLES.find(profile => inAddress(profile) === address);
export const nameTaken = (name: string, except?: string) => [...saved.profiles, ...EXAMPLES]
  .some(profile => profile.name !== except && profile.name.toLowerCase() === name.toLowerCase());
export function freeName(name: string) {
  for (let i = 1; ; i++) if (!nameTaken(i === 1 ? name : `${name} ${i}`)) return i === 1 ? name : `${name} ${i}`;
}

export function saveProfile(profile: Profile, before = profile.name) { // before is the name it was saved under
  change(({ profiles }) => {
    const index = profiles.findIndex(({ name }) => name === before);
    profiles.splice(index < 0 ? profiles.length : index, 1, structuredClone(profile));
  });
  record(`saved the profile "${profile.name}": ${JSON.stringify(profile)}`);
}

export function deleteProfile(name: string) {
  record(`deleted the profile "${name}". It was: ${JSON.stringify(saved.profiles.find(profile => profile.name === name))}`); // so that it can still be rescued
  change(saved => { saved.profiles = saved.profiles.filter(profile => profile.name !== name); });
}

export function setTeam(name: string, bricks: BrickRef[]) { // does nothing for the examples, which are not saved
  if (!saved.profiles.some(profile => profile.name === name)) return;
  change(({ profiles }) => { for (const profile of profiles) if (profile.name === name) profile.bricks = bricks; });
  record(`the profile "${name}" is now for ${bricks.map(({ name, id }) => `${name} (${id.slice(-4)})`).join(' and ')}`);
}
