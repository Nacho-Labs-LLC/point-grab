import type { PlaywrightTestOptions, PlaywrightWorkerOptions, ReporterDescription } from '@playwright/test';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { moduleRoot } from '../scripts/review-settings.cjs';
export { runnerOutputDir } from '../scripts/review-settings.cjs';

/** Slow visible actions only in recordings; ordinary tests retain native speed. */
export function evidenceSlowMo(): number | undefined {
  return process.env.POINT_GRAB_EVIDENCE_DIR ? 350 : undefined;
}

/** Opt-in only. Spread last in `use` to override failure-only defaults. */
export function evidenceUse(): Partial<PlaywrightTestOptions & PlaywrightWorkerOptions> {
  return process.env.POINT_GRAB_EVIDENCE_DIR
    ? { trace: 'on', screenshot: 'on', video: { mode: 'on', size: { width: 1440, height: 1000 } } }
    : {};
}

/** Spread into the existing reporter array; existing reporters remain unchanged. */
export function evidenceReporters(suite: string): ReporterDescription[] {
  const outputDir = process.env.POINT_GRAB_EVIDENCE_DIR;
  if (!outputDir) return [];
  // Module-root anchored (not caller cwd): works for CJS root configs and ESM Solid.
  const root = moduleRoot;
  if (!existsSync(resolve(root, 'scripts/evidence-reporter.mjs'))) throw new Error('Cannot locate Point Grab evidence reporter');
  return [[resolve(root, 'scripts/evidence-reporter.mjs'), {
    suite, outputDir: resolve(outputDir),
  }]];
}
