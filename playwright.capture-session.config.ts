import { defineConfig } from '@playwright/test';
import { evidenceUse, evidenceSlowMo, evidenceReporters, runnerOutputDir } from './e2e/evidence';
export default defineConfig({
  forbidOnly: Boolean(process.env.POINT_GRAB_EVIDENCE_DIR),
  testDir: './e2e', testMatch: 'capture-session.spec.mts', workers: 1, retries: 0,
  outputDir: runnerOutputDir('capture-session'), reporter: [['list'], ...evidenceReporters('capture-session')], timeout: 30_000,
  use: { browserName: 'chromium', headless: true, viewport: { width: 1000, height: 700 },
    permissions: ['clipboard-read', 'clipboard-write'], trace: 'retain-on-failure',
    ...evidenceUse(),
    launchOptions: { slowMo: evidenceSlowMo(), executablePath: process.env.AGENT_BROWSER_EXECUTABLE_PATH, args: ['--no-sandbox'] } },
});