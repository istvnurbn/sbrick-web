# SBrick web remote

A web app for the [SBrick](https://sbrick.com/), the Bluetooth receiver for LEGO Power Functions. Set up your brick, build your own control screen, and drive with the mouse, the keyboard, a finger or a game controller.

Open it in Chrome: **[istvnurbn.me/sbrick-web](https://istvnurbn.me/sbrick-web/)**. There is nothing to install.

- **Settings:** say what is on each port, test it, and give the brick a name.
- **Profiles:** drag buttons, sliders, joystick pads and sequences onto a grid, and assign keys or controller buttons by using them.
- **Files:** export one profile or everything, and import it somewhere else.

Everything you make stays in your browser, or in the files you save. The server only hands out the app itself. There are no accounts and no analytics, and nothing is loaded from other hosts.

This project has nothing to do with the LEGO Group or with the maker of the SBrick. LEGO and SBrick are trademarks of their owners.

## What you need

- A regular SBrick without a password. An SBrick Plus should work like one, minus its sensors, but nobody has tried it yet. The SBrick Light does not work.
- Chrome on Linux or a Mac. Firefox and Safari have no Bluetooth for web pages. So far, the app has only been tested on Linux.
- The page has to come from `localhost` or over https. Chrome allows Bluetooth nowhere else.
- **On Linux,** open `chrome://flags/#enable-experimental-web-platform-features`, choose Enabled and start Chrome again.
- **For a game controller, if Chrome is a Flatpak:** run `flatpak override --user --filesystem=/run/udev:ro com.google.Chrome` once, quit Chrome completely and start it again. The app has not been tried with a real controller yet.

Not in Incognito: Chrome deletes your bricks and profiles when that window closes.

## Drive

1. Under **Settings**, press Connect and choose your brick. Say what is on each port, and give it a name such as Drive or Headlights.
2. Under **Profiles**, drive one of the three examples, or press New profile. There is one for a car, one for a tracked vehicle such as a tank, and one with every kind of control.

A tracked vehicle needs one motor per track, on ports called Left track and Right track. If a track runs backwards, switch on Reverse for its port.

Something is on the wrong port, or has the wrong type? You can change each port under Settings. If the name you want is taken, the app offers to link the two or to unassign the other one, and so does the editor. Or start again:

- **Reset ports on a profile** frees the ports that its controls move. The next time you drive, the app asks again which port is which and what is on it. The controls and their keys stay.
- **Reset ports on a brick**, under Settings, frees all ports of that brick.

Both ask first. Ports belong to the brick, so a reset counts for every profile. An example has no brick of its own, so its reset covers all bricks that your browser knows.

Space is always Stop. The model also stops when the window loses the focus, when the controller is unplugged, and when the page freezes: the brick's own timeout is set to 0.5 seconds. That timeout and the name are the only things the app saves in the brick.

One brick can be connected to one window at a time.

## Run it yourself

### On your computer

You need Node 22.12 or newer.

```
npm ci
npm run dev
```

Then open http://localhost:5173.

### With Docker

```
docker compose up -d
```

This serves the app on http://127.0.0.1:8080, for this computer only. The container runs without root, cannot write to its own disk and keeps nothing.

### Behind Traefik

Save this as `compose.override.yaml` next to `compose.yaml`, and Docker Compose adds it by itself. Four names have to match your Traefik: the host, the network, the entry point `websecure` and the certificate resolver `letsencrypt`.

```yaml
services:
  sbrick-web:
    networks:
      - traefik
    labels:
      traefik.enable: "true"
      traefik.docker.network: traefik
      traefik.http.routers.sbrick.rule: Host(`sbrick.example.com`)
      traefik.http.routers.sbrick.entrypoints: websecure
      traefik.http.routers.sbrick.tls.certresolver: letsencrypt
      traefik.http.services.sbrick.loadbalancer.server.port: "8080"

networks:
  traefik:
    external: true
```

For a subfolder such as `https://example.com/sbrick/`, change the rule and add these labels. They take the folder off the address before the app sees it, and add the slash at the end if it is missing.

```yaml
      traefik.http.routers.sbrick.rule: Host(`example.com`) && PathPrefix(`/sbrick`)
      traefik.http.routers.sbrick.middlewares: sbrick-slash,sbrick-strip
      traefik.http.middlewares.sbrick-slash.redirectregex.regex: ^(https?://[^/]+/sbrick)$$
      traefik.http.middlewares.sbrick-slash.redirectregex.replacement: $${1}/
      traefik.http.middlewares.sbrick-strip.stripprefix.prefixes: /sbrick
```

### On GitHub Pages

In the settings of your repo, under Pages, choose GitHub Actions as the source. After that, every push to `main` runs the tests and, if all of them pass, puts the app online.

### Anywhere else

`npm run build` makes the folder `dist`. Any web server can serve it, from any folder.

What your browser has saved belongs to one address. To move to another one, press Export everything there and import the file here.

## Change it

`npm test` builds the app and runs it against fake bricks in an invisible Chrome. While `npm run dev` runs, http://localhost:5173/test.html shows the same checks in a window.

The app is written in TypeScript, with [Lit](https://lit.dev/) and the Material 3 components of [M3E](https://matraic.github.io/m3e/). Everything that depends on the kind of brick is in `src/models.ts`.

### File format

The browser stores exactly what Export everything writes. A single profile has `"bricks": []` at the top and no `controller`. Missing fields get their standard value, and a file with a mistake is refused as a whole.

Ports with the same name move together. Power is in percent, below zero is backwards. Keys go by their [place on the keyboard](https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/code).

```json
{
  "format": "sbrick-web",
  "version": 1,
  "controller": { "stop": "Right face button" },
  "bricks": [
    { "id": "0D23FC198763", "model": "sbrick", "name": "Crawler", "ports": {
      "A": { "type": "motor", "name": "Drive", "reverse": false },
      "B": { "type": "unused" },
      "C": { "type": "light", "name": "Headlights", "reverse": false },
      "D": { "type": "servo", "name": "Steering", "reverse": true } } },
    { "id": "0D23FC19A1B2", "model": "sbrick", "name": "Trailer", "ports": {
      "A": { "type": "motor", "name": "Winch", "reverse": false },
      "C": { "type": "light", "name": "Headlights", "reverse": false } } }
  ],
  "profiles": [
    { "name": "9398 with trailer",
      "bricks": [{ "id": "0D23FC198763", "model": "sbrick", "name": "Crawler" }, { "id": "0D23FC19A1B2", "model": "sbrick", "name": "Trailer" }],
      "layouts": { "desktop": { "columns": 16, "rows": 9, "controls": [
        { "type": "joystick", "label": "Drive", "icon": "directions_car", "x": 0, "y": 3, "w": 5, "h": 5,
          "upDown": "Drive", "leftRight": "Steering",
          "keys": { "up": ["KeyW", "ArrowUp"], "down": ["KeyS", "ArrowDown"], "left": ["KeyA", "ArrowLeft"], "right": ["KeyD", "ArrowRight"] },
          "pad": { "up": ["Right trigger"], "down": ["Left trigger"], "left": ["Left stick left"], "right": ["Left stick right"] } },
        { "type": "slider", "label": "Winch", "icon": "anchor", "x": 14, "y": 2, "w": 2, "h": 6,
          "drives": "Winch", "upright": true, "springs": true, "top": 80,
          "keys": { "up": ["KeyE"], "down": ["KeyQ"] } },
        { "type": "button", "label": "Light", "icon": "lightbulb", "x": 7, "y": 6, "w": 2, "h": 2,
          "drives": "Headlights", "mode": "switch", "power": 100, "keys": { "press": ["KeyL"] } },
        { "type": "sequence", "label": "Blink", "icon": "flare", "x": 10, "y": 6, "w": 2, "h": 2,
          "repeat": true, "steps": [
            { "set": { "Headlights": 100 }, "seconds": 0.5 },
            { "set": { "Headlights": 0 }, "seconds": 0.5 } ] }
      ] } } }
  ]
}
```

## Licence

[MIT](LICENSE). The icons are Google's Material Symbols, under the Apache License 2.0. The build puts the licences of all packages it contains into `licenses.md` and `licenses-icons.txt`.
