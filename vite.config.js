import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// The browser itself keeps everything on this computer: no requests from the code, and nothing from or to other hosts.
const policy = "default-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";

const port = { port: 5173, strictPort: true }; // always the same, because what the browser saves belongs to one address

export default defineConfig({
  server: port,
  preview: port,
  base: './', // the same build has to run from any folder
  build: {
    modulePreload: { polyfill: false }, // it would use fetch, which the policy blocks
    license: { fileName: 'licenses.md' }, // of the packages in the build, because they ask for it
  },
  plugins: [{
    name: 'content-security-policy',
    apply: 'build', // the development server needs a connection of its own
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' },
    ],
  }, {
    name: 'icon-license', // the icons have another licence than the package they are in
    apply: 'build',
    generateBundle() {
      const source = ['NOTICE', 'LICENSE-APACHE'].map(file => readFileSync(`node_modules/@m3e/icons/${file}`, 'utf8')).join('\n');
      this.emitFile({ type: 'asset', fileName: 'licenses-icons.txt', source });
    },
  }],
});
