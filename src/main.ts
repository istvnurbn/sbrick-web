import '@m3e/icons/outlined/settings';
import '@m3e/icons/outlined/stadia_controller';
import '@m3e/web/app-bar';
import '@m3e/web/icon';
import '@m3e/web/nav-rail';
import '@m3e/web/theme';
import { html, render } from 'lit';
import './app.css';
import { open, readController } from './controls';
import { driveScreen, enter } from './drive';
import { edit, editorScreen } from './editor';
import { record } from './log';
import { enterProfiles, profilesScreen } from './profiles';
import { enterSettings, settings, stopButton } from './settings';
import { findProfile } from './store';

let screen = 'profiles';

function arrive() { // the address says which screen it is: #/profiles, #/settings, #/drive/<profile> or #/edit/<profile>
  const [, wanted = '', name = ''] = location.hash.split('/');
  record(`screen ${location.hash}`);
  const editing = edit(wanted === 'edit' ? name : undefined);
  enterSettings();
  enterProfiles();
  enter(wanted === 'drive' ? findProfile(name) : undefined);
  screen = open ? 'drive' : editing ? 'edit' : wanted === 'settings' ? 'settings' : 'profiles';
}

const page = () => screen === 'drive' ? driveScreen() : html`
  <m3e-app-bar>
    <span slot="title">SBrick web remote</span>
    ${stopButton()}
  </m3e-app-bar>
  <div class="frame">
    <m3e-nav-rail aria-label="Screens">
      <m3e-nav-item href="#/profiles" ?selected=${screen !== 'settings'}><m3e-icon slot="icon" name="stadia_controller"></m3e-icon>Profiles</m3e-nav-item>
      <m3e-nav-item href="#/settings" ?selected=${screen === 'settings'}><m3e-icon slot="icon" name="settings"></m3e-icon>Settings</m3e-nav-item>
    </m3e-nav-rail>
    <main class=${screen}>${screen === 'settings' ? settings() : screen === 'edit' ? editorScreen() : profilesScreen()}</main>
  </div>`;

record(`page opened. ${navigator.userAgent}`);
record('"sent" lists ports A, C, B, D. 0 brakes, 2 coasts, 254 and 255 are full power each way.');
addEventListener('hashchange', arrive);
arrive();

const app = document.querySelector<HTMLElement>('#app')!;
try {
  for (;;) {
    readController();
    render(page(), app);
    await new Promise(done => setTimeout(done, 30));
  }
} catch (error) {
  removeEventListener('hashchange', arrive);
  enter(); // without a profile nothing drives any more, or the last thing asked for would go on: the bricks have loops of their own
  app.innerHTML = '<main role="alert"><p>Something went wrong, and the model has been stopped. Reload the page to go on.</p></main>';
  throw error;
}
