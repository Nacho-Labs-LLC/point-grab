import { test, expect } from './review-test';
import { SEL } from "./helpers";
import { checkpoint } from './checkpoint';

const COMMENT_POPOVER = "#__point-grab-comment-popover__";

// Local verification must not emit public analytics.
test.beforeEach(async ({ context }) => {
  await context.route('https://analytics.therchrdsns.com/**', route => route.fulfill({ status: 204, body: '' }));
});

test("StackBlitz launcher exposes the generated project without claiming a connected backend", async ({ page }) => {
  await page.goto("/demos/react/");
  await expect(page.getByRole("heading", { name: "React demo", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open in StackBlitz", exact: true })).toBeEnabled();
  await expect(page.locator("main")).toContainText("0.2.0");
  await expect(page.locator("main")).toContainText("not connected automatically");
});

test("StackBlitz delivery exports all seven standalone payloads", async ({ request, page }) => {
  await page.goto('/demos/react/');
  await expect(page.getByRole('heading', { name: 'React demo', exact: true })).toBeVisible();
  for (const framework of ["angular", "react", "vue", "svelte", "web-components", "solid", "vanilla"]) {
    const response = await request.get(`/demos/${framework}.json`);
    expect(response.ok()).toBeTruthy();
    const project = await response.json();
    expect(project.template).toBe("node");
    const manifest = JSON.parse(project.files["package.json"]);
    expect(manifest.dependencies["@point-grab/core"]).toBe("0.2.0");
    expect(project.files["package.json"]).not.toContain("workspace:");
    expect(JSON.parse(project.files[".stackblitzrc"]).startCommand).toBe("npm run dev -- --host 0.0.0.0");
  }
});

test("StackBlitz launcher submits the actual SDK project, not a guessed saved-project URL", async ({ page }) => {
  let submitted: URLSearchParams | undefined;
  await page.route("https://stackblitz.com/run*", async route => {
    submitted = new URLSearchParams(route.request().postData()!);
    await route.fulfill({ contentType: "text/html", body: "<h1>SDK submission intercepted for local verification</h1>" });
  });
  await page.goto("/demos/react/");
  await page.getByRole("button", { name: "Open in StackBlitz", exact: true }).click();
  await expect(page.getByRole("heading", { name: "SDK submission intercepted for local verification" })).toBeVisible();
  expect(submitted?.get("project[template]")).toBe("node");
  const manifest = JSON.parse(submitted!.get("project[files][package.json]")!);
  expect(manifest.dependencies["@point-grab/react"]).toBe("0.2.0");
});

test("StackBlitz launch failure remains retryable", async ({ page }) => {
  await page.route("**/demos/react.json", route => route.fulfill({ status: 503, body: "unavailable" }));
  await page.goto("/demos/react/");
  await page.getByRole("button", { name: "Open in StackBlitz", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Could not open StackBlitz");
  await expect(page.getByRole("button", { name: "Open in StackBlitz", exact: true })).toBeEnabled();
});

test("StackBlitz launcher resets on a persisted pageshow event", async ({ page }) => {
  await page.goto("/demos/react/");
  await page.evaluate(() => {
    document.querySelector<HTMLButtonElement>("#open-stackblitz")!.disabled = true;
    document.querySelector("#launch-status")!.textContent = "Preparing the project…";
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await expect(page.getByRole("button", { name: "Open in StackBlitz", exact: true })).toBeEnabled();
  await expect(page.getByRole("status")).toBeEmpty();
});

test.describe("site LiveDemo", () => {
  test.beforeEach(async ({ page }) => {
    await page.route('http://localhost:3456/**', route => route.abort('connectionrefused'));
    await page.goto("/");
    await page.locator('iframe[title="Point Grab live demo"]').scrollIntoViewIfNeeded();
    await expect(page.frameLocator('iframe[title="Point Grab live demo"]').locator(SEL.toolbar)).toBeVisible();
  });

  test("framework catalog links all seven saved StackBlitz demos and canonical sources", async ({ page }) => {
    const frameworks = ["angular", "react", "vue", "svelte", "web-components", "solid", "vanilla"];
    const sources = page.getByRole("link", { name: "Demo source", exact: true, includeHidden: true });
    await expect(sources).toHaveCount(frameworks.length);
    expect(await sources.evaluateAll(links => links.map(link => link.getAttribute("href")).sort()))
      .toEqual(frameworks.map(framework => `https://github.com/Nacho-Labs-LLC/point-grab/tree/main/examples/${framework}`).sort());
    const saved = {
      Angular: 'stackblitz-starters-n3xbrkzx', React: 'vitejs-vite-9ky7kb7q',
      Vue: 'vitejs-vite-skxynnxa', Svelte: 'vitejs-vite-f3qoc8pd',
      'Web Components': 'e1dewxx1', Solid: 'mlmxgvvc', 'Vanilla JS': '6368ng8c',
    };
    await expect(page.locator('#frameworks a[href^="https://stackblitz.com/edit/"]')).toHaveCount(7);
    for (const [name, id] of Object.entries(saved)) {
      await page.getByRole('tab', { name, exact: true }).click();
      const link = page.getByRole('link', { name: `${name} demo on StackBlitz`, exact: true });
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', `https://stackblitz.com/edit/${id}`);
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
    await checkpoint(page, 'site-saved-stackblitz-demos-all-seven');
  });

  test("embedded canonical player responds to real controls", async ({ page }) => {
    const demo = page.frameLocator('iframe[title="Point Grab live demo"]');
    await demo.getByRole('button', { name: 'Like', exact: true }).click();
    await expect(demo.getByRole('button', { name: 'Like', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await demo.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(demo.locator('#track-title')).toHaveText('Midnight Circuit');
    await demo.getByRole('searchbox', { name: 'Filter queue' }).fill('Glass');
    await expect(demo.locator('.queue-item')).toHaveCount(1);
    await demo.getByRole('button', { name: 'Play Glass City', exact: true }).click();
    await expect(demo.locator('#track-title')).toHaveText('Glass City');
    await expect(demo.getByTestId('mcp-status')).toContainText('no AI backend connected');
    await expect(demo.getByTestId('playground-guide')).toContainText('Sending is disabled in this browser-only demo.');
    await expect(demo.getByTestId('playground-guide')).not.toContainText('Send it to your AI');
    await expect(page.locator('#demo-app')).toHaveCount(0);
    await checkpoint(page, 'site-real-player-interactions');
  });

  test("copies a real selected element from inside the embedded demo", async ({ page }) => {
    const backendRequests: string[] = [];
    page.on('request', request => {
      if (new URL(request.url()).port === '3456') backendRequests.push(request.url());
    });
    await page.reload();
    await page.locator('iframe[title="Point Grab live demo"]').scrollIntoViewIfNeeded();
    const demo = page.frameLocator('iframe[title="Point Grab live demo"]');
    await demo.locator('[data-point-grab-btn="actions"]').click();
    await demo.getByRole('menuitem', { name: 'Copy Element', exact: true }).click();
    await demo.locator('#track-title').hover();
    await expect(demo.locator(SEL.overlay)).toBeVisible();
    await demo.locator('#track-title').click();
    await expect(demo.locator(SEL.toastVisible)).toContainText('Copied to clipboard');
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboard).toContain('Neon Dreams');
    expect(clipboard).toContain('<div');
    expect(clipboard).toContain('#track-title');
    expect(backendRequests).toEqual([]);
  });

  test("walks through a multi-element comment review and copies one batch", async ({ page }) => {
    const demo = page.frameLocator('iframe[title="Point Grab live demo"]');
    await demo.locator('[data-point-grab-btn="selection"]').click();
    for (const [id, comment] of [['track-title', 'Make this title easier to scan.'], ['track-artist', 'Make the artist more prominent.']]) {
      const target = demo.locator(`#${id}`);
      await target.hover();
      await expect(demo.locator(SEL.overlay)).toBeVisible();
      await target.click();
      await expect(demo.locator(COMMENT_POPOVER)).toBeVisible();
      await demo.locator(`${COMMENT_POPOVER} textarea`).fill(comment);
      await demo.getByRole("button", { name: "Accept", exact: true }).click();
    }
    await demo.getByRole("button", { name: "End Capture & Copy 2 reviewed elements" }).click();
    await expect(demo.locator(SEL.toastVisible)).toContainText("Capture ended; prompt copied");
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    for (const text of ['#1 Make this title easier to scan.', '#2 Make the artist more prominent.', 'Neon Dreams', 'Synthwave Collective']) {
      expect(clipboard).toContain(text);
    }
    await checkpoint(page, 'site-completed-review');
  });

  for (const width of [360, 768, 1440]) {
    test(`live demo and framework links fit at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 });
      const frame = page.locator('iframe[title="Point Grab live demo"]');
      const demo = page.frameLocator('iframe[title="Point Grab live demo"]');
      await expect(demo.getByRole('button', { name: 'Like', exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const bounds = await frame.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
      expect(await demo.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await demo.getByRole('button', { name: 'Like', exact: true }).click();
      await expect(demo.getByRole('button', { name: 'Like', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await checkpoint(page, `site-demo-${width}px`);
    });
  }
});

// PR98 residuals: preserve the actual film and denial/retry invariants on the
// accepted PR101 homepage, not its obsolete single-panel implementation.
test('homepage retains native captioned film, disclosure and transcript without replacing live demo', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('iframe[title="Point Grab live demo"]')).toBeVisible();
  const video = page.locator('video#film');
  await expect(video).toBeVisible();
  await expect(page.locator('figure.film')).toContainText('Coding conversation is staged.');
  await video.evaluate(async (element: HTMLVideoElement) => { await element.play(); });
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.3);
  await video.evaluate((element: HTMLVideoElement) => element.pause());
  const media = await video.evaluate((element: HTMLVideoElement) => ({ controls: element.controls, inline: element.playsInline, duration: element.duration }));
  expect(media.controls).toBe(true);
  expect(media.inline).toBe(true);
  expect(media.duration).toBeGreaterThan(43);
  expect(media.duration).toBeLessThan(45);
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.textTracks[0]?.cues?.length ?? 0)).toBeGreaterThan(0);
  expect(await video.evaluate((element: HTMLVideoElement) => element.textTracks[0].mode)).toBe('showing');
  for (const width of [360, 390, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const bounds = await video.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
  }
  const transcript = page.getByRole('link', { name: 'Read transcript', exact: true });
  const response = await page.request.get((await transcript.getAttribute('href'))!);
  expect(response.ok()).toBe(true);
  const expected = await response.text();
  expect(expected).toContain('no external model or Claude was invoked');
  await transcript.click();
  await expect(page.locator('body')).toHaveText(expected);
});

test('homepage install clipboard denial is truthful and recoverable', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  const card = page.locator('.framework-install:visible');
  const copy = card.locator('.install-copy-btn');
  const command = await copy.getAttribute('data-copy-text');
  await page.evaluate(() => {
    const clipboard = navigator.clipboard;
    (window as any).restoreWrite = clipboard.writeText.bind(clipboard);
    clipboard.writeText = () => Promise.reject(new Error('clipboard denied'));
  });
  await copy.click();
  await expect(card.getByRole('status')).toContainText('copy manually');
  await expect(copy.locator('.check-icon')).toBeHidden();
  await expect(copy).toBeEnabled();
  await page.evaluate(() => { navigator.clipboard.writeText = (window as any).restoreWrite; });
  await copy.click();
  await expect(card.getByRole('status')).toHaveText('Copied.');
  await expect(copy.locator('.check-icon')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(command);
  expect(errors).toEqual([]);
});
