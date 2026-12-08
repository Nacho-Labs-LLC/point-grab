import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import { prepareSiteDemo } from "../scripts/prepare-site-demo.mjs";

export default defineConfig({
  site: "https://point-grab.com",
  prefetch: true,
  integrations: [{
    name: "point-grab-canonical-live-demo",
    hooks: {
      "astro:config:setup": async ({ command }) => {
        // Turbo's declared Vanilla -> core build edge already supplied this core.
        // Rebuilding/cleaning it here races other examples reading the same dist.
        if (command === "dev" || command === "build") {
          await prepareSiteDemo({ rebuildCore: !process.env.TURBO_HASH });
        }
      },
    },
  }],
  vite: {
    plugins: [tailwindcss()],
    optimizeDeps: {
      // These appear only inside code-sample template literals on the
      // install/docs pages — they should never be resolved by Vite.
      exclude: [
        "@point-grab/core",
        "@point-grab/angular",
        "@point-grab/react",
        "@point-grab/svelte",
        "@point-grab/vue",
        "@point-grab/web-components",
      ],
    },
  },
});
