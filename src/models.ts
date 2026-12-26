// Everything that depends on the kind of brick is in here. Nothing else may assume four ports.

export type PortType = 'motor' | 'servo' | 'light' | 'unused';

const sbrick = { // an SBrick Plus works like one, minus its sensors
  channels: ['A', 'C', 'B', 'D'], // the ports in the brick's own order

  // The brick from above, and where each port is on it: x, y, width, height
  drawing: {
    width: 304, height: 284,
    ports: { A: [0, 0, 150, 154], B: [154, 0, 150, 154], C: [22, 158, 128, 126], D: [154, 158, 128, 126] } as Record<string, [number, number, number, number]>,
  },

  // What a port can drive, and the lowest power that makes sense there. All Power Functions motors count as motor.
  types: {
    motor: { label: 'Motor', lowest: -1 },
    servo: { label: 'Servo', lowest: -1 },
    light: { label: 'Light', lowest: 0 },
    unused: { label: 'Not used', lowest: 0 },
  } as Record<PortType, { label: string; lowest: number }>,

  // Quick Drive takes one byte per channel: seven bits of power, then one of direction. Zero power brakes.
  packet: (powers: number[]) => Uint8Array.from(powers, power => Math.round(Math.abs(power) * 127) << 1 | Number(power < 0)),
  coast: Uint8Array.of(2, 2, 2, 2), // zero throttle, not braking

  volts: (reading: number) => reading * 0.83875 / 127,
  celsius: (reading: number) => reading * 0.13461 - 160,
};

export const models = { sbrick }; // by the name that files use
export type ModelName = keyof typeof models;
