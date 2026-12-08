import { defineConfig } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { evidenceUse, evidenceSlowMo, evidenceReporters, runnerOutputDir } from "../../e2e/evidence";

const selected = process.env.POINT_GRAB_SOLID_VERSION;
if (selected && !['1', '2'].includes(selected)) throw new Error(`Unknown Solid version: ${selected}`);
const versions = selected ? [selected] : ['1', '2'];
const port = (version: string) => version === '2' ? 5291 : 5290;

export default defineConfig({
  forbidOnly: Boolean(process.env.POINT_GRAB_EVIDENCE_DIR),
  testDir: "./tests",
  workers: 1,
  retries: 0,
  reporter: [["list"], ['json', { outputFile: 'test-results/solid-consumers.json' }], ...evidenceReporters('solid-storefront')],
  outputDir: runnerOutputDir('solid-storefront'),
  projects: versions.map(version => ({ name: `solid${version}`, use: { baseURL: `http://127.0.0.1:${port(version)}` } })),
  use: {
    headless: true,
    viewport: { width: 1440, height: 1000 },
    permissions: ["clipboard-read", "clipboard-write"],
    launchOptions: {
      slowMo: evidenceSlowMo(),
      ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}),
    },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...evidenceUse(),
  },
  webServer: versions.map(version => ({
    command: `pnpm exec vite --host 127.0.0.1 --port ${port(version)} --strictPort`,
    cwd: fileURLToPath(new URL(version === '2' ? "../solid2/" : ".", import.meta.url)),
    url: `http://127.0.0.1:${port(version)}`,
    reuseExistingServer: false,
  })),
});
