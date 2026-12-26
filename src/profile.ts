// What a profile is made of, and the rules of its grid. The form of a saved one is in README.md.
import type { ModelName } from './models';

export type Way = 'press' | 'up' | 'down' | 'left' | 'right';
export type Field = 'drives' | 'upDown' | 'leftRight' | 'leftTrack' | 'rightTrack'; // each holds a port name
type Inputs = Partial<Record<Way, string[]>>;
export interface Box { x: number; y: number; w: number; h: number } // in cells
interface Common extends Box { label: string; icon: string; keys: Inputs; pad: Inputs }
export interface Button extends Common { type: 'button'; drives: string; mode: 'hold' | 'switch'; power: number }
export interface Slider extends Common { type: 'slider'; drives: string; upright: boolean; springs: boolean; top: number }
export interface Joystick extends Common { type: 'joystick'; tracks: boolean; upDown: string; leftRight: string; leftTrack: string; rightTrack: string }
export interface Step { set: Record<string, number>; seconds: number } // power in % by port name. What it does not name is at zero.
export interface Sequence extends Common { type: 'sequence'; repeat: boolean; steps: Step[] }
export type Control = Button | Slider | Joystick | Sequence;
export type Kind = Control['type'];

export interface BrickRef { id: string; model: ModelName; name: string }
export interface Layout { columns: number; rows: number; controls: Control[] }
export interface Profile { name: string; bricks: BrickRef[]; layouts: { desktop: Layout } }

// Sizes are for a grid of 16 by 9. The smallest ones leave room for a finger.
export const KINDS = {
  button: { label: 'Button', icon: 'radio_button_checked', size: [2, 2], smallest: [1, 1],
    standard: { icon: 'lightbulb', drives: '', mode: 'hold', power: 100 } },
  slider: { label: 'Slider', icon: 'tune', size: [2, 6], smallest: [1, 3],
    standard: { icon: 'swap_vert', drives: '', upright: true, springs: true, top: 100 } },
  joystick: { label: 'Joystick pad', icon: 'joystick', size: [5, 5], smallest: [3, 3],
    standard: { icon: 'open_with', tracks: false, upDown: '', leftRight: '', leftTrack: '', rightTrack: '' } },
  sequence: { label: 'Sequence button', icon: 'playlist_play', size: [2, 2], smallest: [1, 1],
    standard: { icon: 'play_arrow', repeat: false } },
} as const;

type Incomplete = { [K in Kind]: { type: K } & Partial<Omit<Extract<Control, { type: K }>, 'type'>> }[Kind];
interface IncompleteProfile { name?: string; bricks?: BrickRef[]; layouts?: { desktop?: Partial<Omit<Layout, 'controls'>> & { controls?: Incomplete[] } } }

export const newStep = (): Step => ({ set: {}, seconds: 1 });

export const completeControl = ({ type, ...given }: Incomplete) => ({
  type, label: '', x: 0, y: 0, w: 2, h: 2, ...KINDS[type].standard, ...given, keys: { ...given.keys }, pad: { ...given.pad },
  ...type === 'sequence' && { steps: ((given as Partial<Sequence>).steps ?? [newStep()]).map(step => ({ ...newStep(), ...step })) },
}) as Control;

export function completeProfile({ name = 'Profile', bricks = [], layouts }: IncompleteProfile): Profile { // missing fields get the standard value
  const { columns = 16, rows = 9, controls = [] } = layouts?.desktop ?? {};
  return { name, bricks, layouts: { desktop: { columns, rows, controls: controls.map(completeControl) } } };
}

export const inAddress = ({ name }: Profile) => encodeURIComponent(name);
export const and = (words: string[]) => new Intl.ListFormat('en').format(words); // A, B, and C
export const called = ({ label, type }: Control) => label || KINDS[type].label;

// Everything a key can be assigned to, and every port name a control moves, both with what the editor calls them
export const ways = (control: Control): Partial<Record<Way, string>> => control.type === 'button' || control.type === 'sequence' ? { press: 'Press' }
  : control.type === 'joystick' ? { up: 'Up', down: 'Down', left: 'Left', right: 'Right' }
  : control.upright ? { up: 'Up', down: 'Down' } : { down: 'Left', up: 'Right' };
export const fields = (control: Control): Partial<Record<Field, string>> => control.type === 'sequence' ? {} // its port names are in its steps
  : control.type !== 'joystick' ? { drives: 'Moves the port called' }
  : control.tracks ? { leftTrack: 'Left track', rightTrack: 'Right track' } : { upDown: 'Up and down', leftRight: 'Left and right' };
export const nameIn = (control: Control, field: Field) => (control as Partial<Record<Field, string>>)[field] ?? '';
export const namesOf = (controls: Control[]) => [...new Set(controls.flatMap(control => control.type === 'sequence'
  ? control.steps.flatMap(({ set }) => Object.keys(set))
  : (Object.keys(fields(control)) as Field[]).map(field => nameIn(control, field)).filter(Boolean)))];

// The lowest and the highest number that makes sense, for the editor and for files
export const LIMITS = { columns: [4, 64], rows: [3, 40], power: [-100, 100], top: [1, 100], seconds: [0.1, 600] };

// ---- The grid ----

const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const fits = ({ columns, rows, controls }: Layout, box: Box, except?: Control) =>
  box.x >= 0 && box.y >= 0 && box.x + box.w <= columns && box.y + box.h <= rows
  && !controls.some(other => other !== except && overlap(box, other));

const flat = (control: Control) => control.type === 'slider' && !control.upright;
export function sizes({ columns, rows }: Omit<Layout, 'controls'>, control: Control) { // [width, height] in cells of this grid
  const scale = (size: readonly number[], round: (cells: number) => number) => {
    const [w, h] = flat(control) ? size.toReversed() : size;
    return [Math.max(1, round(w * columns / 16)), Math.max(1, round(h * rows / 9))];
  };
  const smallest = scale(KINDS[control.type].smallest, Math.ceil);
  return { smallest, usual: scale(KINDS[control.type].size, Math.round).map((cells, i) => Math.max(cells, smallest[i])) };
}

export function room(layout: Layout, [w, h]: number[], except?: Control): Box | undefined { // the first free place, row by row
  for (let y = 0; y + h <= layout.rows; y++) {
    for (let x = 0; x + w <= layout.columns; x++) if (fits(layout, { x, y, w, h }, except)) return { x, y, w, h };
  }
}

export function nearest(layout: Layout, box: Box, except?: Control): Box | undefined { // the free place of that size that is closest
  const { w, h } = box;
  let best: Box | undefined, shortest = Infinity;
  for (let y = 0; y + h <= layout.rows; y++) for (let x = 0; x + w <= layout.columns; x++) {
    const far = Math.hypot(x - box.x, y - box.y);
    if (far < shortest && fits(layout, { x, y, w, h }, except)) [best, shortest] = [{ x, y, w, h }, far];
  }
  return best;
}

// The same picture on another number of cells. Every edge moves in step, so nothing can start to overlap.
// Returns nothing if a control would get too small.
export function regrid({ columns, rows, controls }: Layout, next: { columns: number; rows: number }): Layout | undefined {
  const across = (cells: number) => Math.round(cells * next.columns / columns), down = (cells: number) => Math.round(cells * next.rows / rows);
  const moved = controls.map(control => {
    const x = across(control.x), y = down(control.y);
    return { ...control, x, y, w: across(control.x + control.w) - x, h: down(control.y + control.h) - y };
  });
  const tooSmall = moved.some(control => sizes(next, control).smallest.some((cells, i) => [control.w, control.h][i] < cells));
  return tooSmall ? undefined : { ...next, controls: moved };
}
