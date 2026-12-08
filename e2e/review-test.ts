import { test as base, expect, type Locator } from '@playwright/test';
import { createHash } from 'node:crypto';

export { expect };
export type { Locator, Page } from '@playwright/test';

/** Presentation pacing only: assertions and product timers remain unchanged. */
export const test = base.extend<{ _reviewPresentation: void }>({
  _reviewPresentation: [async ({ page }, use, testInfo) => {
    if (!process.env.POINT_GRAB_EVIDENCE_DIR) {
      await use();
      return;
    }
    testInfo.setTimeout(Math.max(testInfo.timeout, 180_000));
    // Retain actual response bodies: current Playwright traces can omit scripts.
    // Recording-only observation; no routing, replacement or product-state writes.
    const scripts: { url: string; status: number; attachment: string; bytes?: number; sha256?: string; error?: string }[] = [];
    const pending: Promise<void>[] = [];
    const observeScript = (response: import('@playwright/test').Response) => {
      if (response.request().resourceType() !== 'script') return;
      const record = { url: response.url(), status: response.status(), attachment: `browser-script-${scripts.length}` } as typeof scripts[number];
      scripts.push(record);
      pending.push((async () => {
        try {
          const body = await response.body();
          record.bytes = body.length;
          record.sha256 = createHash('sha256').update(body).digest('hex');
          await testInfo.attach(record.attachment, { body, contentType: 'application/javascript' });
        } catch (error) { record.error = String(error); }
      })());
    };
    page.on('response', observeScript);
    const originalGoto = page.goto;
    let openingHoldMs = 0;
    page.goto = async (...args: Parameters<typeof page.goto>) => {
      const response = await originalGoto.apply(page, args);
      if (!openingHoldMs) {
        const start = performance.now();
        await page.waitForTimeout(2000);
        openingHoldMs = performance.now() - start;
      }
      return response;
    };
    try {
      await use();
    } finally {
      page.goto = originalGoto;
      let closingHoldMs = 0;
      if (!page.isClosed()) {
        const start = performance.now();
        await page.waitForTimeout(2000);
        closingHoldMs = performance.now() - start;
      }
      page.off('response', observeScript);
      await Promise.all(pending);
      await testInfo.attach('browser-script-responses', { body: JSON.stringify(scripts, null, 2), contentType: 'application/json' });
      await testInfo.attach('review-pacing', {
        body: JSON.stringify({ openingHoldMs, closingHoldMs, actionDelayMs: 350, typingDelayMs: 55 }),
        contentType: 'application/json',
      });
    }
  }, { auto: true }],
});

/** Type normal review notes visibly; very long stress-test inputs are pasted. */
export async function reviewFill(target: Locator, text: string) {
  if (!process.env.POINT_GRAB_EVIDENCE_DIR || text.length > 240 || !text.trim()) {
    await target.fill(text);
    return;
  }
  await target.fill('');
  await target.pressSequentially(text, { delay: 55 });
  // Let the completed instruction be read before the next action.
  await target.page().waitForTimeout(1000);
}
