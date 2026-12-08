import { defineConfig } from 'vite';
import solid from '@solidjs/vite-plugin';
import pointGrabSolid from '@point-grab/solid/vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  // The exact same storefront is compiled by both released Solid compilers.
  // Resolve its bare Solid import from THIS consumer, not the Solid 1 sibling.
  resolve: { dedupe: ['solid-js'] },
  plugins: [pointGrabSolid({ root: fileURLToPath(new URL('../solid', import.meta.url)) }), solid()],
});
