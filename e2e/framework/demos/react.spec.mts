/** React playground: a social feed with a composer, reactions, saves and transient reply UI. */
import { test, expect, openApp, grabLiveElement } from '../fixtures.mts';
import { checkpoint } from '../../checkpoint';

test.beforeEach(async ({ page, errors }) => { void errors; await openApp(page); });

test('feed: compose, like, save and filter to saved posts', async ({ page }) => {
  const box = page.getByLabel('What are you building?');
  const post = page.getByRole('button', { name: 'Post', exact: true });
  await expect(page.getByTestId('composer-count')).toHaveText('280');
  await expect(post).toBeDisabled();
  await box.fill('Shipping the grab demo');
  await expect(page.getByTestId('composer-count')).toHaveText('258');
  await checkpoint(page, 'feed-composer-ready');
  await post.click();
  await expect(page.locator('.post-text').first()).toHaveText('Shipping the grab demo');
  await expect(box).toHaveValue('');
  await checkpoint(page, 'feed-new-post-rendered');

  const mia = page.getByTestId('post').nth(1);
  const like = mia.getByRole('button', { name: 'Like post' });
  await like.click();
  await expect(like).toContainText('49');
  await checkpoint(page, 'feed-like-incremented');
  await like.click();
  await expect(like).toContainText('48');

  await mia.getByRole('button', { name: 'Save post' }).click();
  await page.getByRole('button', { name: 'Saved only' }).click();
  await expect(page.getByTestId('post').filter({ visible: true })).toHaveCount(1);
  await expect(page.getByTestId('post').filter({ visible: true }).locator('.post-name')).toHaveText('Mia Chen');
  await checkpoint(page, 'feed-saved-only-filter');
  await mia.getByRole('button', { name: 'Save post' }).click();
  await expect(page.getByText('No posts in this view.')).toBeVisible();
  await checkpoint(page, 'feed-unsaved-empty-state');
});

test('grabs resolve the Post component for a newly composed post and for transient reply UI', async ({ page }) => {
  // Observe the genuine API promises, without delaying or fabricating any success.
  await page.evaluate(() => {
    const write = navigator.clipboard.writeText.bind(navigator.clipboard);
    const rows: { text: string; status: string }[] = [];
    const pending: Promise<void>[] = [];
    (window as any).__liveCopyWrites = { rows, pending };
    navigator.clipboard.writeText = text => {
      const row = { text, status: 'pending' };
      rows.push(row);
      const promise = write(text).then(() => { row.status = 'success'; }, error => {
        row.status = 'denial'; throw error;
      });
      pending.push(promise);
      return promise;
    };
  });
  await page.getByLabel('What are you building?').fill('Fresh from the composer');
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  const fresh = await grabLiveElement(page, page.locator('.post-text').first());
  expect(fresh).toContain('Fresh from the composer');
  expect(fresh).toMatch(/^via: Post@src\/App\.jsx:\d+:\d+(?: > |$)/m);
  const expectedFresh = [
    'target: p.post-text', 'source: src/App.jsx:112:9',
    'via: Post@src/App.jsx:229:16 > App',
    await page.locator('.post-text').first().evaluate(el => el.outerHTML),
  ].join('\n');
  expect(fresh).toBe(expectedFresh);
  await test.info().attach('stable-actual-and-expected', {
    body: JSON.stringify({ actual: fresh, expected: expectedFresh }), contentType: 'application/json',
  });

  await page.getByRole('button', { name: 'Reply to post' }).nth(1).click();
  const reply = page.locator('.reply-popover');
  await expect(reply).toBeVisible();
  await checkpoint(page, 'feed-real-reply-popover');
  // Keep the genuine autofocus; the explicit menu helper uses ordinary Tab/Enter.
  await expect(reply.locator('.reply-input')).toBeFocused();
  // Observation only: keep the exact original live node, never reopen/replace it.
  await page.evaluate(() => {
    const target = document.querySelector('.reply-input')!;
    const log: unknown[] = [];
    const record = (phase: string, event?: Event) => log.push({ phase,
      connected: target.isConnected, currentIsOriginal: document.querySelector('.reply-input') === target,
      event: event?.type, key: event instanceof KeyboardEvent ? event.key : undefined,
      target: (event?.target as Element | null)?.outerHTML?.slice(0, 300) });
    (window as any).__replyLifetime = { log, record };
    for (const type of ['mousedown', 'click', 'keydown', 'keyup']) {
      document.addEventListener(type, event => {
        record('capture', event);
        queueMicrotask(() => record('after-event', event));
      }, true);
    }
    new MutationObserver(() => record('mutation')).observe(document.body, { childList: true, subtree: true });
    record('before-grab');
  });
  try {
    const snippet = await grabLiveElement(page, reply.locator('.reply-input'));
    expect(snippet).toMatch(/^via: Post@src\/App\.jsx:\d+:\d+(?: > |$)/m);
    const expected = [
      'target: input.reply-input', 'source: src/App.jsx:137:15',
      'via: Post@src/App.jsx:229:16 > App',
      await reply.locator('.reply-input').evaluate(el => el.outerHTML),
    ].join('\n');
    expect(snippet).toBe(expected);
    await expect(reply).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Add comment', exact: true })).toBeHidden();
    const writes = await page.evaluate(async () => {
      const { rows, pending } = (window as any).__liveCopyWrites;
      await Promise.allSettled(pending);
      return { rows, clipboard: await navigator.clipboard.readText() };
    });
    expect(writes.rows).toEqual([
      { text: expectedFresh, status: 'success' }, { text: expected, status: 'success' },
    ]);
    expect(writes.clipboard).toBe(expected);
    await page.evaluate(() => (window as any).__replyLifetime.record('copy-all-settled'));
    const lifetime = await page.evaluate(() => (window as any).__replyLifetime.log);
    expect(lifetime.length).toBeGreaterThan(0);
    expect(lifetime.every((row: any) => row.connected && row.currentIsOriginal)).toBe(true);
    const pointerDowns = lifetime.filter((row: any) => row.phase === 'capture' && row.event === 'mousedown');
    expect(pointerDowns).toHaveLength(1);
    expect(pointerDowns[0].target).toMatch(/^<input class="reply-input"/);
    await test.info().attach('explicit-live-all-settled', {
      body: JSON.stringify({ expected, ...writes }, null, 2), contentType: 'application/json',
    });
    await test.info().attach('transient-actual-clipboard', { body: snippet, contentType: 'text/plain' });
    await checkpoint(page, 'feed-live-reply-explicit-copied');
    // Host dismissal is still genuine and working, not hidden/frozen by the test.
    await page.locator('.post-name').nth(1).click();
    await expect(reply).toHaveCount(0);
    await checkpoint(page, 'feed-live-reply-ordinary-dismissed');
  } finally {
    await test.info().attach('transient-live-lifetime', {
      body: JSON.stringify(await page.evaluate(() => (window as any).__replyLifetime.log), null, 2),
      contentType: 'application/json',
    });
  }
});
