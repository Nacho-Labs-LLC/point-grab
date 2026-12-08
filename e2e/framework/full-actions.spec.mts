/** Shared real-UI journeys: selected and pending Actions, plus the supported comment queue.
 * Intentionally no Copy Classes, context-menu, review editor or item-removal fiction:
 * actions-menu.ts / grab.ts expose none. Classes belong to HTML, selectors and toast
 * details; Copy Styles exports computed declarations, not class names or stylesheet rules.
 */
import type { Locator, Page } from '@playwright/test';
import {
  test, expect, framework, profile, openApp, toolbarButton, overlay, toast,
  chooseAction, copyElement, pick, clipboard, setClipboard,
} from './fixtures.mts';
import { checkpoint } from '../checkpoint';
import { reviewFill } from '../review-test';
import { expandContextReferences } from './compact-context.mts';

const commentDialog = (page: Page) => page.getByRole('dialog', { name: 'Add comment', exact: true });
const confirm = (page: Page) => toolbarButton(page, 'copyPrompt');
// The default Solid heading has no classes. Use a genuine, class-bearing ProductCard
// button instead, while retaining the profile's adapter/source contract.
const actionTarget = (page: Page) => framework === 'solid'
  ? page.locator('.add-button').first() : profile.target(page);
const secondTarget = (page: Page) => framework === 'angular'
  ? profile.second(page).locator('.stat-label').first() : profile.second(page);
const covered = (...ids: string[]) => ids.forEach((description) =>
  test.info().annotations.push({ type: 'coverage', description }));

async function copiedText(page: Page, name: string) {
  const text = await clipboard(page);
  await test.info().attach(name, { body: text, contentType: 'text/plain' });
  return text;
}

async function settledStyles(target: Locator) {
  await expect.poll(async () => {
    const before = await styles(target);
    await target.page().waitForTimeout(100);
    return before === await styles(target);
  }, { message: 'computed export properties have settled after pointer movement' }).toBe(true);
}

async function action(page: Page, label: string, name: string, styleTarget?: Locator) {
  await toolbarButton(page, 'actions').click();
  const menu = page.getByRole('menu', { name: 'Actions', exact: true });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Copy Element', 'Copy Styles', 'Copy HTML', 'Add Comment', 'Add screenshot', 'Clear History',
  ]);
  await checkpoint(page, `${name}-actions-menu`);
  if (styleTarget) await settledStyles(styleTarget);
  await menu.getByRole('menuitem', { name: label, exact: true }).click();
}

async function hoverThenPick(page: Page, target: Locator, name: string) {
  await target.scrollIntoViewIfNeeded();
  await target.hover();
  await expect(overlay(page)).toBeVisible();
  await expect(toolbarButton(page, 'selection')).toHaveClass(/point-grab-btn-active/);
  await checkpoint(page, `${name}-hover-highlight-before-pick`);
  await settledStyles(target);
  await pick(page, target);
}

// Independent expected serialized markup from the real DOM, applying only the adapter's
// documented attribute cleaners. In particular, Svelte's class filter affects the
// selector/toast, NOT the HTML class attribute: generated svelte-* classes remain there.
async function markup(target: Locator) {
  const raw = await target.evaluate((el) => el.outerHTML);
  switch (framework) {
    case 'react': return raw.replace(/\sdata-reactroot(?:="[^"]*")?/gi, '').replace(/\sdata-reactid="[^"]*"/gi, '');
    case 'vue': return raw.replace(/\sdata-v-[a-f0-9]+(?:="[^"]*")?/gi, '');
    case 'svelte': return raw.replace(/\ssvelte-[a-z0-9]+(?:="[^"]*")?/gi, '');
    case 'angular': return raw.replace(/\s_ng(?:host|content)-[a-z0-9-]+="[^"]*"/gi, '').replace(/\s_ng(?:host|content)-[a-z0-9-]+/gi, '');
    case 'solid': return raw.replace(/\sdata-point-grab-(?:source|component)(?:="[^"]*")?/gi, '').replace(/\sdata-hk(?:="[^"]*")?/gi, '');
    default: return raw;
  }
}

async function classesAndSelector(target: Locator) {
  const { tag, id, classes } = await target.evaluate((el) => ({
    tag: el.tagName.toLowerCase(), id: el.id, classes: Array.from(el.classList),
  }));
  const kept = classes.filter((c) => framework === 'react' ? !c.startsWith('r-')
    : framework === 'svelte' ? !c.startsWith('s-') && !c.startsWith('svelte-')
    : framework === 'angular' ? !c.startsWith('ng-') && !c.startsWith('_ng') : true);
  return { classes, kept, selector: `${tag}${id ? `#${id}` : ''}${kept.map((c) => `.${c}`).join('')}` };
}

async function assertElement(page: Page, target: Locator, text: string, checkProfile = true) {
  const html = await markup(target);
  const { kept, selector } = await classesAndSelector(target);
  expect(text.startsWith(`target: ${selector}\n`)).toBe(true);
  const preview = html.split('\n').slice(0, 20).join('\n').slice(0, 800);
  expect(text).toContain(preview);
  if (preview.length < html.length) expect(text).toContain('[HTML omitted]');
  expect(text).not.toContain('Comment:');
  if (checkProfile) for (const pattern of profile.grab.snippet) expect(text).toMatch(pattern);
  for (const c of kept) await expect(toast(page)).toContainText(`.${c}`);
  expect(text.split('\n').filter((line) => line.startsWith('target: '))).toEqual([`target: ${selector}`]);
}

// Exact computed-style export contract, read from the live target without invoking any
// Point Grab function. Assert the complete clipboard, including order and omitted defaults.
const STYLE_PROPERTIES = [
  'display', 'position', 'top', 'right', 'bottom', 'left',
  'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
  'margin', 'padding', 'border', 'border-radius', 'background', 'background-color',
  'color', 'font', 'font-size', 'font-weight', 'font-family', 'line-height',
  'text-align', 'text-decoration', 'text-transform', 'opacity', 'overflow', 'z-index',
  'flex-direction', 'justify-content', 'align-items', 'gap',
  'grid-template-columns', 'grid-template-rows', 'box-shadow', 'cursor', 'transition', 'transform',
];
async function styles(target: Locator) {
  return target.evaluate((el, props) => {
    const tag = el.tagName.toLowerCase();
    const computed = getComputedStyle(el);
    const lines = [`/* Computed styles for <${tag}> */`, `${tag} {`];
    for (const prop of props) {
      const value = computed.getPropertyValue(prop);
      if (value && !['none', 'normal', 'auto', '0px', 'visible'].includes(value)) lines.push(`  ${prop}: ${value};`);
    }
    return [...lines, '}'].join('\n');
  }, STYLE_PROPERTIES);
}

async function referenceGrab(page: Page, target: Locator, name: string, checkProfile = false) {
  await copyElement(page, target);
  await expect(toast(page)).toContainText('Copied to clipboard');
  const text = await copiedText(page, `${name}-actual-element-context`);
  await assertElement(page, target, text, checkProfile);
  await checkpoint(page, `${name}-copied-context-and-classes`);
  return text;
}

test.describe(`${framework} full Actions and comment journeys`, () => {
  test.beforeEach(async ({ page, errors }) => { void errors; await openApp(page); });

  for (const label of ['Copy Element', 'Copy HTML', 'Copy Styles'] as const) {
    const id = label.toLowerCase().replaceAll(' ', '-');
    test(`${label}: pending target, selected target, and replacement target produce real clipboard output`, async ({ page }) => {
      const target = actionTarget(page);
      const data = await classesAndSelector(target);
      expect(data.kept.length, 'real demo target must expose authored classes').toBeGreaterThan(0);
      await setClipboard(page, `${id}: untouched until a target is picked`);
      await action(page, label, `${id}-pending`);
      await target.hover();
      await expect(overlay(page)).toBeVisible();
      expect(await clipboard(page)).toBe(`${id}: untouched until a target is picked`);
      await hoverThenPick(page, target, `${id}-pending-class-bearing-target`);
      const message = label === 'Copy HTML' ? 'HTML copied to clipboard'
        : label === 'Copy Styles' ? 'Styles copied to clipboard' : 'Copied to clipboard';
      await expect(toast(page)).toContainText(message);
      const pendingText = await copiedText(page, `${id}-pending-actual-clipboard`);
      if (label === 'Copy HTML') expect(pendingText).toBe(await markup(target));
      else if (label === 'Copy Styles') expect(pendingText).toBe(await styles(target));
      else await assertElement(page, target, pendingText);
      await expect(toolbarButton(page, 'selection')).not.toHaveClass(/point-grab-btn-active/);
      await expect(overlay(page)).not.toBeVisible();
      await checkpoint(page, `${id}-pending-completed`);

      // No second pick: all three actions use the established last target.
      await setClipboard(page, `${id}: replaced before selected action`);
      await action(page, label, `${id}-selected`, label === 'Copy Styles' ? target : undefined);
      await expect(toast(page)).toContainText(message);
      const selectedText = await copiedText(page, `${id}-selected-actual-clipboard`);
      expect(selectedText).toBe(label === 'Copy Styles' ? await styles(target) : pendingText);
      await expect(overlay(page)).not.toBeVisible();
      await checkpoint(page, `${id}-selected-completed-without-repick`);

      // Compare the entire Copy Element payload to the independent hold-to-grab UI
      // path; HTML/Styles are compared byte-for-byte to the live DOM above.
      if (label === 'Copy Element') expect(await referenceGrab(page, target, `${id}-hold-reference`, true)).toBe(pendingText);
      const second = secondTarget(page);
      const secondSnippet = await referenceGrab(page, second, `${id}-replacement-reference`);
      await setClipboard(page, `${id}: replaced before replacement action`);
      await action(page, label, `${id}-replacement`, label === 'Copy Styles' ? second : undefined);
      await expect(toast(page)).toContainText(message);
      const replacement = await copiedText(page, `${id}-replacement-actual-clipboard`);
      expect(replacement).toBe(label === 'Copy HTML' ? await markup(second)
        : label === 'Copy Styles' ? await styles(second) : secondSnippet);
      // Different real targets can legitimately share identical computed CSS.
      if (label !== 'Copy Styles') expect(replacement).not.toBe(pendingText);
      await checkpoint(page, `${id}-replacement-target-completed`);
      covered(id);
    });
  }

  test('comments: empty drafts, Skip and focused Escape never copy', async ({ page }) => {
    const sentinel = `${framework}: draft sentinel`;
    await setClipboard(page, sentinel);
    await toolbarButton(page, 'selection').click();
    await hoverThenPick(page, profile.target(page), 'comment-first-empty');
    const dialog = commentDialog(page), field = dialog.getByRole('textbox');
    for (const value of ['', '   ']) {
      await reviewFill(field, value);
      await dialog.getByRole('button', { name: 'Accept', exact: true }).click();
      await expect(dialog).toBeVisible();
      await expect(field).toBeFocused();
      await expect(field).toHaveAttribute('placeholder', 'Please enter a comment...');
      expect(await clipboard(page)).toBe(sentinel);
    }
    await reviewFill(field, 'Discard this draft');
    await dialog.getByRole('button', { name: 'Skip', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(toolbarButton(page, 'selection')).toHaveClass(/point-grab-btn-active/);
    expect(await clipboard(page)).toBe(sentinel);
    await pick(page, profile.second(page));
    await expect(field).toHaveValue('');
    await reviewFill(field, 'Escape discards this draft');
    await field.press('Escape');
    await expect(dialog).not.toBeVisible();
    expect(await clipboard(page)).toBe(sentinel);
    await confirm(page).click();
    await expect(overlay(page)).not.toBeVisible();
    covered('comments-cancel');
  });

  test('comments: Accept copies immediately; marker edits replace; End completes', async ({ page }) => {
    const target = profile.target(page);
    const snippet = await referenceGrab(page, target, 'single-reference', true);
    await toolbarButton(page, 'selection').click();
    await pick(page, target);
    const dialog = commentDialog(page);
    await reviewFill(dialog.getByRole('textbox'), '  Original note  ');
    await checkpoint(page, 'comment-first-written-before-accept');
    await dialog.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect.poll(() => clipboard(page)).toBe(`#1 Original note\n${snippet}`);
    await expect(page.locator('[data-point-grab-marker]')).toHaveCount(1);
    await page.locator('[data-point-grab-marker="1"]').click();
    await reviewFill(dialog.getByRole('textbox'), 'Revised note');
    await dialog.getByRole('button', { name: 'Accept', exact: true }).click();
    const expected = `#1 Revised note\n${snippet}`;
    await expect.poll(() => clipboard(page)).toBe(expected);
    await expect(page.locator('[data-point-grab-marker]')).toHaveCount(1);
    await confirm(page).click();
    await expect(toolbarButton(page, 'selection')).not.toHaveClass(/point-grab-btn-active/);
    expect(await copiedText(page, 'single-final-prompt')).toBe(expected);
    await expect(page.locator('[data-point-grab-marker]')).toHaveCount(0);
    covered('comments-single');
  });

  test('comments: two targets, Skip, repeated target, deletion and fresh session', async ({ page }) => {
    const first = profile.target(page), second = secondTarget(page);
    const firstSnippet = await referenceGrab(page, first, 'multiple-first-reference', true);
    const secondSnippet = await referenceGrab(page, second, 'multiple-second-reference');
    await toolbarButton(page, 'selection').click();
    const dialog = commentDialog(page);
    const notes = ['First note', 'Second note', 'Repeated target note'];
    for (const [index, target] of [first, second].entries()) {
      await pick(page, target);
      await reviewFill(dialog.getByRole('textbox'), notes[index]);
      await dialog.getByRole('button', { name: 'Accept', exact: true }).click();
      await expect.poll(() => clipboard(page)).toContain(notes[index]);
    }
    const beforeSkip = await clipboard(page);
    await pick(page, first);
    await reviewFill(dialog.getByRole('textbox'), 'Never retained');
    await dialog.getByRole('button', { name: 'Skip', exact: true }).click();
    expect(await clipboard(page)).toBe(beforeSkip);
    await pick(page, first);
    await reviewFill(dialog.getByRole('textbox'), notes[2]);
    await dialog.getByRole('button', { name: 'Accept', exact: true }).click();
    const expected = [firstSnippet, secondSnippet, firstSnippet].map((snippet, i) => `#${i + 1} ${notes[i]}\n${snippet}`).join('\n\n');
    await expect.poll(async () => expandContextReferences(await clipboard(page))).toBe(expected);
    await expect(page.locator('[data-point-grab-marker]')).toHaveCount(3);
    // The second target can be below the viewport after repeating the first.
    // Markers correctly hide with offscreen targets; scroll the real target back.
    await second.scrollIntoViewIfNeeded();
    await page.locator('[data-point-grab-marker="2"]').click();
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.locator('[data-point-grab-marker]')).toHaveCount(2);
    await expect.poll(() => clipboard(page)).not.toContain('Second note');
    await confirm(page).click();
    await expect(confirm(page)).not.toBeVisible();
    await toolbarButton(page, 'selection').click();
    await pick(page, first);
    await reviewFill(dialog.getByRole('textbox'), 'Fresh session');
    await dialog.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect.poll(() => clipboard(page)).toBe(`#1 Fresh session\n${firstSnippet}`);
    await confirm(page).click();
    await expect(overlay(page)).not.toBeVisible();
    covered('comments-multiple');
  });
});
