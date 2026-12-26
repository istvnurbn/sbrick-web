// Files with bricks and profiles. Their form is in README.md.
// A file can come from anyone, so everything in it is checked before any of it is used.
import { INPUTS, unfit } from './controls';
import { saveFile } from './log';
import { type ModelName, models } from './models';
import { completeControl, completeProfile, type Control, fits, type Kind, KINDS, LIMITS, type Profile, type Way } from './profile';
import { completeBrick, type Content, everything, FORMAT, knownNames, type Port, type SavedBrick, tidy, VERSION } from './store';

const write = (name: string, content: Content) =>
  saveFile(`sbrick-${name}.json`, JSON.stringify({ format: FORMAT, version: VERSION, ...content }, null, 2), 'application/json');
export const exportProfile = (profile: Profile) => write(`profile-${profile.name}`, { bricks: [], profiles: [profile] });
export const exportAll = () => write(`everything-${new Date().toLocaleDateString('sv')}`, everything()); // sv: 2026-12-25

// ---- Checks. Each one returns the value, or says what is wrong with it and where. ----

type Check<T> = (value: unknown, where: string) => T;

function refuse(where: string, wanted: string, value: unknown): never {
  throw new Error(`${where} should be ${wanted}, but ${value === undefined ? 'is missing' : `is ${JSON.stringify(value).slice(0, 40)}`}.`);
}
const text: Check<string> = (value, where) => typeof value === 'string' ? value.toWellFormed().trim() : refuse(where, 'a text', value); // half a letter would break the address of a profile
const yesNo: Check<boolean> = (value, where) => typeof value === 'boolean' ? value : refuse(where, 'true or false', value);
const number = ([least, most]: number[], whole = false): Check<number> => (value, where) =>
  typeof value === 'number' && value >= least && value <= most && (!whole || Number.isInteger(value)) ? value : refuse(where, `a ${whole ? 'whole ' : ''}number from ${least} to ${most}`, value);
const that = (good: (text: string) => boolean, wanted: string): Check<string> => (value, where) => typeof value === 'string' && good(value) ? value : refuse(where, wanted, value);
const oneOf = <T extends string>(options: T[]) => that(text => (options as string[]).includes(text), options.length > 5 ? 'a name that this app knows' : options.join(' or ')) as Check<T>;
const list = <T>(item: Check<T>): Check<T[]> => (value, where) => Array.isArray(value) ? value.map((one, i) => item(one, `${where} ${i + 1}`)) : refuse(where, 'a list', value);

const entries = (value: unknown, where: string) => value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : refuse(where, 'a group in { }', value);
// Leaves out what this app does not know, and keeps the order, so that a profile can be compared with the saved one
const group = <T>(checks: { [K in keyof T]: Check<T[K]> }): Check<Partial<T>> => (value, where) => Object.fromEntries(entries(value, where)
  .filter(([key]) => Object.hasOwn(checks, key)).map(([key, one]) => [key, checks[key as keyof T](one, `${where} › ${key}`)])) as Partial<T>;

// ---- What a file is made of ----

let known: string[] = []; // port names. "drive" and "Drive" are the same one, also if one of them is in the file.
const portName: Check<string> = (value, where) => {
  const name = tidy(text(value, where), known);
  if (!known.includes(name)) known.push(name);
  return name;
};

const brickId = that(text => /^([0-9A-F]{2})+$/.test(text), 'the ID of a brick, such as 0D23FC198763');
const model = oneOf(Object.keys(models) as ModelName[]);
const ref = group({ id: brickId, model, name: text });

const brick: Check<SavedBrick> = (value, where) => {
  const { id, model = 'sbrick', name } = ref(value, where), { channels, types } = models[model];
  const port = group({ type: oneOf(Object.keys(types) as (keyof typeof types)[]), name: portName, reverse: yesNo });
  const { ports } = group({ ports: group(Object.fromEntries(channels.map(letter => [letter, port]))) })(value, where);
  return completeBrick({ id: brickId(id, `${where} › id`), model, name, ports: ports as Record<string, Partial<Port>> });
};

const inputs = (...ways: Way[]) => {
  const all = (input: Check<string>) => group(Object.fromEntries(ways.map(way => [way, list(input)])));
  return { keys: all(that(code => !unfit(code), 'a key that can be assigned')), pad: all(oneOf(INPUTS)) };
};
const common = { label: text, icon: that(name => /^\w+$/.test(name), 'the name of an icon'),
  x: number([0, LIMITS.columns[1]], true), y: number([0, LIMITS.rows[1]], true), w: number([1, LIMITS.columns[1]], true), h: number([1, LIMITS.rows[1]], true) };
const step = group({
  set: (value, where) => Object.fromEntries(entries(value, where).map(([name, power]) =>
    [portName(that(name => !!name.trim(), 'a port name')(name, where), where), number(LIMITS.power)(power, `${where} › ${name}`)])),
  seconds: number(LIMITS.seconds),
});
const CONTROLS: Record<Kind, Check<object>> = {
  button: group({ ...common, ...inputs('press'), drives: portName, mode: oneOf(['hold', 'switch']), power: number(LIMITS.power) }),
  slider: group({ ...common, ...inputs('up', 'down'), drives: portName, upright: yesNo, springs: yesNo, top: number(LIMITS.top) }),
  joystick: group({ ...common, ...inputs('up', 'down', 'left', 'right'), tracks: yesNo, upDown: portName, leftRight: portName, leftTrack: portName, rightTrack: portName }),
  sequence: group({ ...common, ...inputs('press'), repeat: yesNo, steps: list(step) }),
};
const control: Check<Control> = (value, where) => {
  const type = oneOf(Object.keys(KINDS) as Kind[])(group({ type: value => value })(value, where).type, `${where} › type`);
  return completeControl({ type, ...CONTROLS[type](value, where) });
};

const profile: Check<Profile> = (value, where) => {
  const { bricks = [], ...given } = group({
    name: that(name => !!name.trim(), 'a name'), bricks: list(ref),
    layouts: group({ desktop: group({ columns: number(LIMITS.columns, true), rows: number(LIMITS.rows, true), controls: list(control) }) }),
  })(value, where);
  const complete = completeProfile({ ...given, name: text(given.name ?? 'Profile', where),
    bricks: bricks.map(({ id, model = 'sbrick', name = 'SBrick' }, i) => ({ id: brickId(id, `${where} › bricks ${i + 1} › id`), model, name })) });
  const { controls, ...grid } = complete.layouts.desktop;
  const bad = controls.findIndex((control, i) => !fits({ ...grid, controls: controls.slice(0, i) }, control));
  if (bad >= 0) throw new Error(`${where} › layouts › desktop › controls ${bad + 1} lies outside of the grid, or on another control.`);
  return complete;
};

export function read(file: string): Content { // or throws an error that says why not
  let content;
  try {
    content = JSON.parse(file);
  } catch {
    throw new Error('It is not a JSON file, or a part of it is missing.');
  }
  if (content?.format !== FORMAT) throw new Error('It is not a file from this app.');
  if (content.version > VERSION) throw new Error(`It is from a newer version of this app: its format has the number ${content.version}, and this app only knows ${VERSION}.`);
  number([VERSION, VERSION], true)(content.version, 'version');
  known = knownNames();
  const { controller, bricks = [], profiles = [] } = group({ controller: group({ stop: oneOf(INPUTS) }), bricks: list(brick), profiles: list(profile) })(content, 'file');
  if (!bricks.length && !profiles.length) throw new Error('There are no bricks and no profiles in it.');
  for (const names of [bricks.map(({ id }) => id), profiles.map(({ name }) => name.toLowerCase())]) {
    const twice = names.find((name, i) => names.indexOf(name) < i);
    if (twice) throw new Error(`${twice} is in it twice.`);
  }
  return { ...controller?.stop && { controller: { stop: controller.stop } }, bricks, profiles };
}
