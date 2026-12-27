// The profiles that come with the app. They can be driven as they are, or copied and changed.
import { completeProfile } from './profile';

export const EXAMPLES = [
  completeProfile({ name: 'LEGO Technic 9398', layouts: { desktop: { controls: [
    { type: 'joystick', label: 'Drive', icon: 'directions_car', x: 1, y: 2, w: 6, h: 6, upDown: 'Drive', leftRight: 'Steering',
      keys: { up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'] },
      pad: { up: ['Right trigger', 'D-pad up'], down: ['Left trigger', 'D-pad down'],
        left: ['Left stick left', 'D-pad left'], right: ['Left stick right', 'D-pad right'] } },
    { type: 'button', label: 'Light', icon: 'lightbulb', x: 11, y: 4, w: 2, h: 2, drives: 'Headlights', mode: 'switch',
      keys: { press: ['KeyL'] }, pad: { press: ['Top face button'] } },
  ] } } }),
  completeProfile({ name: 'Tracked vehicle', layouts: { desktop: { controls: [ // such as a tank or a bulldozer, with a motor for each track
    { type: 'joystick', label: 'Tracks', icon: 'front_loader', x: 1, y: 2, w: 6, h: 6, tracks: true, leftTrack: 'Left track', rightTrack: 'Right track',
      keys: { up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'] },
      pad: { up: ['Right trigger', 'D-pad up'], down: ['Left trigger', 'D-pad down'],
        left: ['Left stick left', 'D-pad left'], right: ['Left stick right', 'D-pad right'] } },
    { type: 'button', label: 'Light', icon: 'lightbulb', x: 11, y: 4, w: 2, h: 2, drives: 'Headlights', mode: 'switch',
      keys: { press: ['KeyL'] }, pad: { press: ['Top face button'] } },
  ] } } }),
  completeProfile({ name: 'Demo', layouts: { desktop: { controls: [ // one of each, all on the ports of the 9398
    { type: 'slider', label: 'Drive', icon: 'swap_vert', x: 1, y: 1, w: 2, h: 7, drives: 'Drive', keys: { up: ['KeyW'], down: ['KeyS'] },
      pad: { up: ['Right trigger'], down: ['Left trigger'] } },
    { type: 'button', label: 'Crawl', icon: 'agriculture', x: 4, y: 6, w: 2, h: 2, drives: 'Drive', power: 30, keys: { press: ['KeyC'] },
      pad: { press: ['Right bumper'] } },
    { type: 'sequence', label: 'Blink', icon: 'flare', x: 4, y: 1, w: 2, h: 2, repeat: true, keys: { press: ['KeyB'] }, pad: { press: ['Left face button'] },
      steps: [{ set: { Headlights: 100 }, seconds: 0.5 }, { set: { Headlights: 0 }, seconds: 0.5 }] },
    { type: 'button', label: 'Light', icon: 'lightbulb', x: 7, y: 1, w: 2, h: 2, drives: 'Headlights', mode: 'switch', keys: { press: ['KeyL'] },
      pad: { press: ['Top face button'] } },
    { type: 'slider', label: 'Dimmer', icon: 'light_mode', x: 10, y: 1, w: 5, h: 2, drives: 'Headlights', upright: false, springs: false,
      keys: { up: ['KeyE'], down: ['KeyQ'] }, pad: { up: ['D-pad up'], down: ['D-pad down'] } },
    { type: 'slider', label: 'Steering', icon: 'swap_horiz', x: 9, y: 6, w: 6, h: 2, drives: 'Steering', upright: false,
      keys: { up: ['KeyD'], down: ['KeyA'] }, pad: { up: ['Left stick right'], down: ['Left stick left'] } },
  ] } } }),
];
