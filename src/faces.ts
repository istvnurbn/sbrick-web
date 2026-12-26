// What the controls of a profile look like. The driving screen and the editor show the same ones, but in the editor they do nothing.
import '@m3e/web/icon';
import '@m3e/web/slider';
import { html, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { keyName, move, position, slide, stopped, touch } from './controls';
import { type Box, type BrickRef, type Button, called, type Control, type Joystick, type Layout, type Sequence, type Slider, type Way } from './profile';
import { lowest } from './store';

const REACH = 0.4; // how far from the middle of a joystick pad is full power, as a share of its size

// Set as properties, because the page's own policy blocks style attributes
export const size = ({ columns, rows }: Layout) => `--columns: ${columns}; --rows: ${rows}`;
export const area = ({ x, y, w, h }: Box) => `grid-area: ${y + 1} / ${x + 1} / span ${h} / span ${w}`;

const keys = (control: Control, way: Way) => html`<kbd class=${way}>${(control.keys[way] ?? []).map(keyName).join(' ')}</kbd>`;
const label = (control: Control, on = false) => html`
  <span class="label"><m3e-icon name=${control.icon} ?filled=${on}></m3e-icon><span>${called(control)}</span></span>`;

const button = (control: Button | Sequence) => {
  const on = position(control).y > 0;
  return html`
    <button class="face ${on ? 'on' : ''}" type="button" tabindex="-1" aria-pressed=${on} @pointerdown=${(event: PointerEvent) => touch(event, control, { x: 0, y: 1 })}>
      ${label(control, on)}${keys(control, 'press')}
    </button>`;
};

const slider = (control: Slider, team: BrickRef[]) => {
  const { y } = position(control), least = lowest(control.drives, team);
  return html`
    <div class="face ${control.upright ? 'upright' : 'flat'}">
      ${label(control)}
      <div class="track">
        ${keys(control, 'down')}
        <m3e-slider size="medium" step="5" min=${least * 100} max="100" orientation=${control.upright ? 'vertical' : 'horizontal'}
          ?centered=${least < 0} ?disabled=${stopped}
          @pointerdown=${{ capture: true, handleEvent: (event: PointerEvent) => touch(event, control, position(control)) }}
          @input=${(event: Event) => slide(control, Number((event.target as HTMLInputElement).value) / 100)}>
          <m3e-slider-thumb aria-label=${called(control)} .value=${live(Math.round(y * 100))}></m3e-slider-thumb>
        </m3e-slider>
        ${keys(control, 'up')}
      </div>
    </div>`;
};

const joystick = (control: Joystick) => {
  const { x, y } = position(control);
  const spot = ({ currentTarget, clientX, clientY }: PointerEvent) => {
    const { left, top, width, height } = (currentTarget as Element).getBoundingClientRect();
    const share = (v: number) => Math.max(-1, Math.min(1, v / REACH));
    return { x: share((clientX - left) / width - 0.5), y: share(0.5 - (clientY - top) / height) };
  };
  return html`
    <div class="face">
      ${label(control)}
      <div class="room">
        <div class="pad" role="img" aria-label="${called(control)}. Drag to move it."
          @pointerdown=${(event: PointerEvent) => {
            if (!event.button) (event.currentTarget as Element).setPointerCapture(event.pointerId);
            touch(event, control, spot(event));
          }}
          @pointermove=${(event: PointerEvent) => {
            if ((event.currentTarget as Element).hasPointerCapture(event.pointerId)) move(event, control, spot(event));
          }}>
          ${(['up', 'down', 'left', 'right'] as const).map(way => keys(control, way))}
          <i class="knob" .style=${`left: ${Math.round(50 + x * REACH * 100)}%; top: ${Math.round(50 - y * REACH * 100)}%`}></i>
        </div>
      </div>
    </div>`;
};

export const face = (control: Control, team: BrickRef[]): TemplateResult =>
  control.type === 'slider' ? slider(control, team) : control.type === 'joystick' ? joystick(control) : button(control);
