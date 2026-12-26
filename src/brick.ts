import { keepLog, note, record } from './log';
import { models } from './models';
import { find, list, remember } from './store';

const SERVICE = '4dc591b0-857c-41de-b5f1-15abda665b0c';
const COMMANDS = '02b8cbcc-0e25-4bda-8790-a15f53e6010f';
const QUICK_DRIVE = '489a6ae0-c1ab-4c9c-bdb2-11d373c1b7fb';
const MAKER = 0x0198; // the Bluetooth company ID in everything an SBrick advertises, whatever its name is
const model = models.sbrick; // the only kind so far

export const LONGEST_NAME = 14; // in bytes, that is all the brick keeps
export const bytesOf = (name: string) => new TextEncoder().encode(name);

type Powers = Map<string, number>; // from -1 to 1

export const bricks: Brick[] = []; // every brick that was connected since the page opened
export const connecting = { busy: false, message: '' };

// What one port still has to be told, in order. However short, every press gets a packet, and so does every pause between two.
class Lane {
  private waiting: number[] = [];
  private now = 0;
  set(power: number) {
    const last = this.waiting.at(-1) ?? this.now;
    if (power === last) return;
    if (this.waiting.length && Math.sign(power) === Math.sign(last)) this.waiting.pop(); // the same press, only further
    this.waiting.push(power);
    // shortcut: at most two taps wait, and faster ones merge, or the model would lag behind the fingers; raise it if anyone taps that fast
    if (this.waiting.length > 4) this.waiting.splice(0, 2);
  }
  clear() { this.waiting = [0]; }
  next() { return this.now = this.waiting.shift() ?? this.now; }
}

interface Link { // one connection, from Connect until it drops
  commands: BluetoothRemoteGATTCharacteristic;
  quickDrive: BluetoothRemoteGATTCharacteristic;
  lanes: Map<string, Lane>;
}

export class Brick {
  link?: Link;
  id = ''; // the brick's own, because Chrome's differs in every browser
  name = '';
  battery = '';
  temperature = '';
  status = '';
  trouble = ''; // the part of it that matters while driving
  renaming = ''; // how the last rename went
  asks: Powers = new Map(); // what each port name is asked for
  tests: Powers = new Map(); // what the port tester asks of single ports
  private jobs: ((link: Link) => Promise<void>)[] = [];
  private nudge = () => {};

  constructor(readonly device: BluetoothDevice) {
    device.addEventListener('gattserverdisconnected', () => this.lost());
  }

  private get tag() { return ` (${this.name} ${this.id.slice(-4)})`; }
  private say(status: string, trouble = status) {
    note(`status${this.tag}`, this.status = status);
    this.trouble = trouble;
  }

  private lost() {
    if (!this.link) return;
    this.link = undefined;
    this.battery = this.temperature = '';
    this.tests.clear();
    this.jobs = [];
    this.say('Disconnected.');
  }

  private async ask(commands: BluetoothRemoteGATTCharacteristic, ...bytes: number[]) {
    await commands.writeValue(Uint8Array.from(bytes));
    return commands.readValue();
  }

  async connect() {
    const server = await this.device.gatt!.connect();
    const info = await server.getPrimaryService('device_information');
    const read = async (field: string) => {
      const characteristic = await info.getCharacteristic(`${field}_string`);
      return new TextDecoder().decode(await characteristic.readValue()).replaceAll('\0', '');
    };
    const firmware = await read('firmware_revision');
    const hardware = await read('hardware_revision');
    const kind = await read('model_number').catch(error => `unknown, ${error.message}`);
    record(`model number ${JSON.stringify(kind)}, hardware ${hardware}`);
    // The protocol says 0x01, but not whether as a byte or as text. Hardware 1 is an SBrick Light, too.
    if (kind === '\x01' || Number(kind) === 1 || parseInt(hardware) === 1) {
      throw new Error('This is an SBrick Light, and the app cannot drive one yet.');
    }

    const service = await server.getPrimaryService(SERVICE);
    const commands = await service.getCharacteristic(COMMANDS);
    const quickDrive = await service.getCharacteristic(QUICK_DRIVE);
    await this.readId(commands);
    // Asks the brick itself, because the computer can go on showing the name from before a rename.
    this.name = await this.readName(commands).catch(() => '') || this.device.name || 'SBrick';
    const warning = await this.checkTimeout(commands);
    remember(this.id, this.name);
    record(`${list(find(this.id)!.ports)}${this.tag}`);
    const link = this.link = { commands, quickDrive, lanes: new Map(model.channels.map(port => [port, new Lane()])) };
    this.renaming = '';
    this.follow();
    this.drive(link, `Firmware ${firmware}, hardware ${hardware}.`, warning);
  }

  private async readId(commands: BluetoothRemoteGATTCharacteristic) {
    const id = await this.ask(commands, 0x0A).catch(error => { // its ports are saved under this ID, so there is no driving without it
      throw new Error(`The brick's ID could not be read: ${error.message}`);
    });
    if (!id.byteLength) throw new Error('The brick did not tell its ID. That happens while it is connected in another window. Disconnect it there, then connect again here.');
    if (id.byteLength !== 6) throw new Error(`The brick's ID could not be read: it has ${id.byteLength} bytes instead of 6.`);
    this.id = Array.from({ length: id.byteLength }, (_, i) => id.getUint8(i).toString(16).padStart(2, '0')).join('').toUpperCase();
    record(`brick ID ${this.id}`);
  }

  private async readName(commands: BluetoothRemoteGATTCharacteristic) {
    const name = new TextDecoder().decode(await this.ask(commands, 0x2B)).replaceAll('\0', '');
    record(`the brick says its name is ${JSON.stringify(name)}`);
    return name;
  }

  // Writes the name into the brick and reads it back. Two jobs, so that driving goes on in between.
  rename(name: string) {
    record(`rename to ${JSON.stringify(name)}${this.tag}`);
    this.renaming = 'Writing the name…';
    this.jobs = [
      link => link.commands.writeValue(Uint8Array.of(0x2A, ...bytesOf(name))),
      async link => {
        remember(this.id, this.name = await this.readName(link.commands));
        this.renaming = this.name === name ? `The brick is now called ${name}.` : `The brick kept another name: ${this.name}.`;
      },
    ];
  }

  // The safety timeout: after 0.5 s without a packet, as when the page freezes, the brick stops its motors and hangs up.
  // Braking counts as driving here, coasting does not. The brick remembers the setting, so another app may have changed it.
  // Returns a warning if it could not be checked.
  private async checkTimeout(commands: BluetoothRemoteGATTCharacteristic) {
    try {
      const timeout = (await this.ask(commands, 0x0E)).getUint8(0); // in tenths of a second, 0 is off
      if (timeout !== 5) await commands.writeValue(Uint8Array.of(0x0D, 5));
      record(`the brick's safety timeout was ${timeout / 10} s`);
      return '';
    } catch (error) {
      return `Its safety timeout could not be checked: ${(error as Error).message}`;
    }
  }

  private async sensor(link: Link, channel: number) {
    return (await this.ask(link.commands, 0x0F, channel)).getUint16(0, true) >> 4;
  }

  // Each brick has one loop that does everything, because it takes only one Bluetooth operation at a time.
  private async drive(link: Link, versions: string, warning: string) {
    let turns = 0, gap = 0, late = 0, sentAt = performance.now(), sent = '', volts = 0;
    while (this.link === link) {
      try {
        // A hidden tab sends only once a second, too slowly for the brick's 0.5 s safety timeout. So it lets the model coast.
        // writeValue is the old call, but it is the one that picks whichever write type the brick offers.
        const bytes = document.hidden ? model.coast : model.packet([...link.lanes.values()].map(lane => lane.next()));
        await link.quickDrive.writeValue(bytes);
        const now = performance.now();
        gap = Math.max(gap, now - sentAt);
        if (now - sentAt > 200 && !document.hidden) late++;
        sentAt = now;
        if (sent !== `${bytes}`) record(`sent ${sent = `${bytes}`}${this.tag}`);

        const job = this.jobs.shift();
        if (job) {
          await job(link).catch(error => {
            this.jobs = [];
            this.renaming = `The name could not be changed: ${error.message}`;
          });
          continue;
        }
        const turn = turns++ % 60; // battery and temperature, every few seconds
        if (turn === 0) {
          volts = await this.sensor(link, 0x08);
          note(`battery${this.tag}`, this.battery = `${model.volts(volts).toFixed(1)} V`);
        }
        if (turn === 1) {
          const heat = await this.sensor(link, 0x09);
          note(`temperature${this.tag}`, this.temperature = `${Math.round(model.celsius(heat))} °C`);
          record(`check: battery reads ${volts}, temperature reads ${heat}, longest gap between packets ${Math.round(gap)} ms, `
            + `${late} over 200 ms${this.tag}`);
          gap = late = 0;
          keepLog();
        }
        if (this.link === link) this.say(`Connected to ${this.name}. ${versions} ${warning}`.trim(), warning);
      } catch (error) {
        if (!this.device.gatt!.connected) this.lost(); // it can drop before the loop starts, and then nothing else would notice
        if (this.link === link) this.say(`Connected, but the last command failed: ${(error as Error).message}`);
      }
      await new Promise<void>(done => { this.nudge = done; setTimeout(done, 30); });
    }
  }

  follow() { // gives each port what its name is asked for, or what the port tester wants
    const ports = find(this.id)?.ports; // gone if another tab has forgotten the brick
    for (const [port, lane] of this.link?.lanes ?? []) {
      const { type = 'unused', name = '', reverse = false } = ports?.[port] ?? {};
      const power = type === 'unused' ? 0 : Math.max(model.types[type].lowest, this.tests.get(port) ?? this.asks.get(name) ?? 0);
      lane.set(reverse ? -power : power);
    }
  }

  halt() { // forgets every press that is still waiting
    this.link?.lanes.forEach(lane => lane.clear());
    this.nudge();
  }

  hurry() { this.nudge(); }

  disconnect() {
    record(`Disconnect pressed${this.tag}`); // tells this apart from the brick dropping out
    this.device.gatt!.disconnect();
  }
}

const nothing: Powers = new Map();
export function drive(powers: Powers, team: string[]) { // the team are the IDs of the bricks that take part
  for (const brick of bricks) {
    brick.asks = team.includes(brick.id) ? powers : nothing;
    brick.follow();
  }
}

export async function connect(byName = false) {
  record(byName ? 'Search by name pressed' : 'Connect pressed');
  let device: BluetoothDevice | undefined;
  connecting.busy = true;
  const say = (message: string) => note('connecting', connecting.message = message);
  try {
    device = await navigator.bluetooth.requestDevice({
      filters: byName ? [{ namePrefix: 'SBrick' }] : [{ manufacturerData: [{ companyIdentifier: MAKER }] }],
      optionalServices: [SERVICE, 'device_information'],
    });
    const brick = bricks.find(brick => brick.device === device) ?? new Brick(device);
    if (brick.link) return say(`${brick.name} is already connected.`);
    say(`Connecting to ${device.name ?? 'the brick'}…`);
    await brick.connect();
    if (!bricks.includes(brick)) bricks.push(brick);
    say('');
  } catch (error) {
    device?.gatt?.disconnect();
    say(`Not connected. ${(error as Error).message}`);
  } finally {
    connecting.busy = false;
  }
}

if (!navigator.bluetooth) {
  const { userAgent } = navigator;
  connecting.message = !isSecureContext
    ? 'Browsers only allow Bluetooth on https pages and on localhost. Open this page one of those ways.'
    : /Linux/.test(userAgent) && !/Android/.test(userAgent) && /Chrome/.test(userAgent)
      ? 'Bluetooth is switched off in Chrome on Linux. Open chrome://flags/#enable-experimental-web-platform-features, '
        + 'choose Enabled and start Chrome again.'
      : 'This browser cannot use Bluetooth. Use Chrome or Edge on a computer or an Android phone.';
}
