// Runs test.html on the finished build in invisible Chromes and lists what failed.
// Each part gets a Chrome of its own, three at a time: more at once give false results.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const PARTS = ['files', 'refusing', 'sequences', 'using', 'steps', 'editor', 'tester', 'sliders', 'assigning', 'profiles', 'team', 'ports', 'pad', 'taps', 'log', 'bricks', 'keys', 'connection', 'controller', 'names', 'screens', 'forget', 'resetting', 'unassigning', 'windows', 'blocked'];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const FLATPAK = !process.env.CHROME && existsSync('/run/.toolboxenv');
// A Flatpak keeps its /tmp in memory, in the small folder that the whole desktop session needs. So its profiles go on the disk.
const PROFILES = FLATPAK ? join(homedir(), '.var/app/com.google.Chrome/cache') : tmpdir();
const CHROME = process.env.CHROME ? [process.env.CHROME]
  : FLATPAK ? ['flatpak-spawn', '--host', '--watch-bus', 'flatpak', 'run', 'com.google.Chrome']
  : process.platform === 'darwin' ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] : ['google-chrome'];
const wait = ms => new Promise(done => setTimeout(done, ms));

const server = createServer(async ({ url }, response) => {
  const path = join(process.cwd(), normalize(new URL(url, 'http://localhost').pathname));
  try {
    const body = await readFile(path);
    response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = `http://localhost:${server.address().port}`;

// One Chrome takes one part after another, each on a newly loaded page
async function run(port) {
  const [command, ...first] = CHROME;
  const profile = await mkdtemp(join(PROFILES, 'sbrick-test-'));
  const chrome = spawn(command, [...first, '--headless=new', '--no-first-run', `--user-data-dir=${profile}`,
    '--disable-extensions', '--disable-default-apps', '--disable-component-update', '--disable-background-networking', // no downloads
    `--remote-debugging-port=${port}`, '--window-size=1200,1000', 'about:blank'], { stdio: 'ignore' });
  const closed = new Promise(done => chrome.on('close', done));
  const work = async () => {
    const browser = await open(port);
    for (let part; part = waiting.shift();) {
      const start = Date.now();
      results[part] = await check(browser, part).catch(error => [`FAILED: ${part}: ${error.message}`]);
      if (process.env.LIST) console.log(`${part} took ${((Date.now() - start) / 1000).toFixed(1)} s`);
    }
    await browser.ask('Browser.close');
  };
  try {
    await Promise.race([work(), closed]); // or a Chrome that dies would leave this waiting for ever
  } finally {
    const late = setTimeout(() => chrome.kill(), 5000); // it closes by itself, unless something went wrong
    await closed;
    clearTimeout(late);
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

async function open(port) {
  const json = async path => (await fetch(`http://127.0.0.1:${port}/json${path}`)).json();
  let tab;
  for (let i = 0; i < 60 && !tab; i++) {
    await wait(250);
    tab = await json('').then(tabs => tabs.find(({ type }) => type === 'page'), () => undefined);
  }
  if (!tab) throw new Error('Chrome did not start.');
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise(done => { socket.onopen = done; });
  const foreign = [], answers = new Map();
  let id = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    answers.get(message.id)?.(message.result);
    const url = message.method === 'Network.requestWillBeSent' && message.params.request.url;
    if (url && !/^(blob|data):/.test(url) && !url.startsWith(origin)) foreign.push(url);
  };
  const ask = (method, params) => new Promise(done => { answers.set(++id, done); socket.send(JSON.stringify({ id, method, params })); });
  await ask('Network.enable');
  await ask('Browser.setDownloadBehavior', { behavior: 'deny' }); // or a check that exports a file would put it into the user's own folder
  return { ask, foreign };
}

async function check({ ask, foreign }, part) {
  foreign.length = 0;
  await ask('Page.navigate', { url: `${origin}/test.html?dist&parts=${part}` });
  const read = async expression => (await ask('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  const title = () => read(`location.search.endsWith('parts=${part}') ? document.title : 'Running…'`);
  const running = async () => { const text = await title(); return text !== 'All passed' && !/FAILED/.test(text); };
  for (let i = 0; i < 600 && await running(); i++) await wait(100);
  const lines = await read('[...document.querySelectorAll("#results li")].map(line => line.textContent)');
  if (await running()) lines.push(`FAILED: ${part} did not finish in a minute`);
  lines.push(foreign.length ? `FAILED: ${part} asked another host: ${foreign}` : `ok: ${part}: asked no other host`);
  return lines;
}

const wanted = process.argv[2]?.split(',') ?? PARTS;
const results = {};
const waiting = [...wanted];
await Promise.all([9341, 9342, 9343].slice(0, wanted.length).map(port => run(port).catch(error => { console.log(error.message); })));
server.close();
const lines = wanted.flatMap(part => results[part] ?? [`FAILED: ${part} never ran.`]);
const failed = lines.filter(line => line.startsWith('FAILED'));
if (process.env.LIST) console.log(lines.join('\n'));
console.log(failed.join('\n') || 'All passed', `\n${lines.length - failed.length} of ${lines.length} checks passed`);
process.exit(failed.length ? 1 : 0);
