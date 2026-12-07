// @vitest-environment jsdom
// I1 P05 regression table: every admitted explicit/history write must settle before capture I/O,
// capture admission locks new explicit requests synchronously, and dispose stops late work.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { init } from '../grab';
import type { PointGrabAPI } from '../types';

interface W { text: string; settled: boolean; resolve(): void; reject(): void }
let clipboard: string;
let api: PointGrabAPI;
let target: HTMLButtonElement;
let writes: W[];
const click = (name: string) => document.querySelector<HTMLButtonElement>(`[data-point-grab-btn="${name}"]`)!.click();
const tick = () => new Promise(resolve => setTimeout(resolve, 5));
const bodyText = () => document.body.textContent ?? '';
function select() {
  target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 30, clientY: 30 }));
  target.click();
}
function submit(comment: string) {
  document.querySelector<HTMLTextAreaElement>('#__point-grab-comment-popover__ textarea')!.value = comment;
  document.querySelector<HTMLButtonElement>('.point-grab-comment-submit')!.click();
}
function menu(label: string) {
  click('actions');
  [...document.querySelectorAll<HTMLButtonElement>('#__point-grab-actions-menu__ button')].find(b => b.textContent?.includes(label))!.click();
}
const marker = (n: number) => document.querySelector<HTMLButtonElement>(`[data-point-grab-marker="${n}"]`)!.click();

type Explicit = 'element' | 'html' | 'styles' | 'history';
type Next = 'accept' | 'edit' | 'survivor-delete' | 'sole-delete' | 'end';
const EXPLICIT: Explicit[] = ['element', 'html', 'styles', 'history'];
const NEXT: Next[] = ['accept', 'edit', 'survivor-delete', 'sole-delete', 'end'];

function explicit(kind: Explicit) {
  if (kind === 'element') menu('Copy Element');
  else if (kind === 'html') menu('Copy HTML');
  else if (kind === 'styles') menu('Copy Styles');
  else { click('history'); document.querySelector<HTMLButtonElement>('.point-grab-history-item')!.click(); }
}
function next(kind: Next) {
  if (kind === 'accept') { select(); submit('Next note'); }
  else if (kind === 'edit') { marker(1); submit('Edited note'); }
  else if (kind === 'survivor-delete') { marker(1); document.querySelector<HTMLButtonElement>('.point-grab-comment-delete')!.click(); }
  else if (kind === 'sole-delete') { marker(1); document.querySelector<HTMLButtonElement>('.point-grab-comment-delete')!.click(); }
  else click('copyPrompt');
}
function expectedText(kind: Next): string {
  const notes = kind === 'sole-delete' ? [] : kind === 'edit' ? ['Edited note', 'Note two'] : kind === 'survivor-delete' ? ['Note two'] : kind === 'accept' ? ['Note one', 'Note two', 'Next note'] : ['Note one'];
  // Independent literal fixture: no production formatter/copy helper in the oracle.
  return notes.map((note, i) => `#${i + 1} ${note}\ntarget: button\n<button>Submit order</button>`).join('\n\n');
}
/** Capture session with `notes` settled notes and one settled explicit Copy Element (creates history). */
async function setup(notes: number) {
  api.showToolbar(); click('selection');
  const names = ['Note one', 'Note two'];
  for (let i = 0; i < notes; i++) {
    select(); submit(names[i]);
    await vi.waitFor(() => expect(writes.length).toBe(i + 1));
    writes[i].resolve(); await tick();
  }
  const base = writes.length;
  explicit('element');
  await vi.waitFor(() => expect(writes.length).toBe(base + 1));
  writes[base].resolve();
  await vi.waitFor(() => expect(api.getHistory()).toHaveLength(1));
  await tick();
  return writes.length;
}

beforeEach(() => {
  writes = [];
  clipboard = 'SENTINEL';
  Object.assign(navigator, {
    clipboard: {
      writeText: vi.fn((text: string) => new Promise<void>((resolve, reject) => {
        const w: W = { text, settled: false, resolve() { if (w.settled) return; w.settled = true; clipboard = text; resolve(); }, reject() { if (w.settled) return; w.settled = true; reject(new Error('denied')); } };
        writes.push(w);
      })),
    },
  });
  target = document.createElement('button'); target.textContent = 'Submit order'; document.body.append(target);
  api = init({ devOnly: false, mcpWebhook: false });
  api.setElementFromPoint(() => target);
});
afterEach(async () => {
  // Legacy edge rows also drain every admitted write, including deferred captures,
  // before disposal; this is not a substitute for each table row's final assertion.
  for (let i = 0; i < 8; i++) { for (const w of writes) if (!w.settled) w.resolve(); await tick(); }
  expect(writes.every(w => w.settled)).toBe(true);
  api.dispose(); document.body.innerHTML = ''; vi.restoreAllMocks();
});

for (const e of EXPLICIT) for (const n of NEXT) for (const outcome of ['success', 'denied'] as const) {
  it(`explicit ${e} (${outcome}) admitted before capture ${n}: capture I/O waits for settlement`, async () => {
    const base = await setup(n === 'sole-delete' || n === 'end' ? 1 : 2);
    explicit(e);
    expect(writes).toHaveLength(base + 1); // registered + dispatched synchronously
    next(n);
    await tick();
    expect(writes).toHaveLength(base + 1); // capture has NOT written while explicit pending
    if (outcome === 'success') writes[base].resolve(); else writes[base].reject();
    await vi.waitFor(() => expect(writes).toHaveLength(base + 2));
    expect(writes[base + 1].text).toBe(expectedText(n));
    writes[base + 1].resolve();
    await tick();
    expect(writes.every(w => w.settled)).toBe(true);
    expect(clipboard).toBe(expectedText(n));
    if (n === 'end') await vi.waitFor(() => expect(api.isActive()).toBe(false));
  });

  it(`capture ${n} admitted before explicit ${e}: new explicit rejected visibly with no I/O or queue`, async () => {
    const base = await setup(n === 'sole-delete' || n === 'end' ? 1 : 2);
    const history = api.getHistory().length;
    const before = clipboard;
    next(n);
    await vi.waitFor(() => expect(writes).toHaveLength(base + 1));
    explicit(e);
    await tick();
    expect(writes).toHaveLength(base + 1);
    expect(bodyText()).toContain('Capture copy in progress');
    if (outcome === 'success') writes[base].resolve(); else writes[base].reject();
    await tick();
    expect(writes).toHaveLength(base + 1); // exact: never a silent queued explicit write
    await tick();
    expect(writes).toHaveLength(base + 1);
    expect(api.getHistory()).toHaveLength(history);
    expect(writes.every(w => w.settled)).toBe(true);
    expect(writes[base].text).toBe(expectedText(n));
    expect(clipboard).toBe(outcome === 'success' ? expectedText(n) : before);
    if (n === 'end') await vi.waitFor(() => expect(api.isActive()).toBe(outcome === 'denied'));
  });
}

it('waits for ALL admitted mixed explicit writes settled out of order, including denial, before capture I/O', async () => {
  const base = await setup(1);
  explicit('element'); explicit('html'); explicit('styles');
  expect(writes).toHaveLength(base + 3);
  click('copyPrompt');
  writes[base + 2].resolve(); await tick();       // last-admitted settles first
  expect(writes).toHaveLength(base + 3);
  writes[base].reject(); await tick();            // denied
  expect(writes).toHaveLength(base + 3);
  writes[base + 1].resolve();
  await vi.waitFor(() => expect(writes).toHaveLength(base + 4));
  expect(writes[base + 3].text).toContain('Note one');
});

it('pending target-pick intent alone registers no write; pick callback under capture lock is rejected with no I/O', async () => {
  const base = await setup(1);
  menu('Clear History'); // no live target now: Copy Element becomes a pending pick intent
  menu('Copy Element');
  expect(writes).toHaveLength(base);
  click('copyPrompt');
  expect(writes).toHaveLength(base + 1); // no wait for the intent
  select(); await tick();
  expect(writes).toHaveLength(base + 1);
  expect(bodyText()).toContain('Capture copy in progress');
  writes[base].resolve();
  await vi.waitFor(() => expect(api.isActive()).toBe(false));
  expect(api.getHistory()).toHaveLength(0);
});

it('allows ordinary explicit copy while capture idle without discarding annotations', async () => {
  const base = await setup(1);
  explicit('html');
  writes[base].resolve(); await tick();
  click('copyPrompt');
  await vi.waitFor(() => expect(writes).toHaveLength(base + 2));
  expect(writes[base + 1].text).toContain('Note one');
});

it('rapid duplicate End writes once; failed final write retains original and retry succeeds', async () => {
  const base = await setup(1);
  click('copyPrompt'); click('copyPrompt'); click('copyPrompt');
  await vi.waitFor(() => expect(writes).toHaveLength(base + 1));
  await tick();
  expect(writes).toHaveLength(base + 1);
  writes[base].reject();
  await tick();
  expect(api.isActive()).toBe(true);
  expect(bodyText()).toContain('review notes kept');
  expect(bodyText()).not.toContain('Confirmed');
  click('copyPrompt');
  await vi.waitFor(() => expect(writes).toHaveLength(base + 2));
  expect(writes[base + 1].text).toContain('Note one');
  writes[base + 1].resolve();
  await vi.waitFor(() => expect(api.isActive()).toBe(false));
  expect(bodyText()).toContain('Capture ended; prompt copied');
});

it('failed sole-delete clear is retried by End; untouched empty End never writes', async () => {
  const base = await setup(1);
  next('sole-delete');
  await vi.waitFor(() => expect(writes).toHaveLength(base + 1));
  expect(writes[base].text).toBe('');
  writes[base].reject(); await tick();
  click('copyPrompt');
  await vi.waitFor(() => expect(writes).toHaveLength(base + 2));
  expect(writes[base + 1].text).toBe('');
  writes[base + 1].resolve();
  await vi.waitFor(() => expect(api.isActive()).toBe(false));
});

it('untouched empty End never writes', async () => {
  api.showToolbar(); click('selection');
  click('copyPrompt'); await tick();
  expect(writes).toHaveLength(0);
  expect(api.isActive()).toBe(false);
});

it('dispose before deferred capture dispatch prevents capture I/O, hooks, toasts, ended and reactivation', async () => {
  const success = vi.fn(); const ended = vi.fn();
  api.registerPlugin({ name: 'probe', hooks: { onCopySuccess: success } });
  window.addEventListener('point-grab:capture-session', e => { if ((e as CustomEvent).detail.action === 'ended') ended(); });
  const base = await setup(1);
  success.mockClear(); // setup's own settled Copy Element legitimately fired onCopySuccess
  explicit('html');
  click('copyPrompt');
  api.dispose();
  const toastBefore = bodyText();
  writes[base].resolve(); await tick(); await tick();
  expect(writes).toHaveLength(base + 1);
  expect(success).not.toHaveBeenCalled();
  expect(ended).not.toHaveBeenCalled();
  expect(bodyText()).toBe(toastBefore);
  expect(api.isActive()).toBe(false);
});

it('truthful P07 messages: item numbers, incremental vs final, no Confirmed', async () => {
  api.showToolbar(); click('selection');
  select(); submit('Note one'); await tick();
  expect(bodyText()).toContain('Review item 1 added');
  writes[0].resolve(); await tick();
  expect(bodyText()).toContain('Review prompt copied');
  marker(1); submit('Edited'); await tick();
  expect(bodyText()).toContain('Review item 1 updated');
  writes[1].resolve(); await tick();
  expect(bodyText()).not.toContain('Confirmed');
});

it('toggle-mode second shortcut forces suspend while hold-mode release retains capture', async () => {
  api.dispose();
  api = init({ devOnly: false, mcpWebhook: false, activationMode: 'toggle', activationKey: 'Ctrl+B' });
  api.setElementFromPoint(() => target);
  api.showToolbar(); click('selection');
  select(); submit('Kept'); await vi.waitFor(() => expect(writes).toHaveLength(1)); writes[0].resolve(); await tick();
  expect(api.isActive()).toBe(true);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }));
  document.dispatchEvent(new KeyboardEvent('keyup', { key: 'b', ctrlKey: true, bubbles: true }));
  expect(api.isActive()).toBe(false);
});

it('F01 onBeforeCopy requesting End before dispatch: explicit registered first, final capture follows', async () => {
  const base = await setup(1);
  let fired = false;
  api.registerPlugin({ name: 'reenter', hooks: { onBeforeCopy: () => { if (!fired) { fired = true; click('copyPrompt'); } } } });
  explicit('element');
  expect(writes).toHaveLength(base + 1);
  expect(writes[base].text).not.toContain('Review');   // the explicit Element write, not capture
  await tick();
  expect(writes).toHaveLength(base + 1);                // final waits for the admitted explicit
  writes[base].resolve();
  await vi.waitFor(() => expect(writes).toHaveLength(base + 2));
  expect(writes[base + 1].text).toContain('Note one');
  writes[base + 1].resolve();
  await vi.waitFor(() => expect(api.isActive()).toBe(false));
});

it('F01 clipboard-boundary reentry (End during explicit HTML dispatch): final waits for explicit', async () => {
  const base = await setup(1);
  const original = (navigator.clipboard.writeText as any).getMockImplementation();
  let fired = false;
  (navigator.clipboard.writeText as any).mockImplementation((text: string) => {
    const p = original(text);
    if (!fired) { fired = true; click('copyPrompt'); }
    return p;
  });
  explicit('html');
  await tick();
  expect(writes).toHaveLength(base + 1);
  expect(writes[base].text).toContain('Submit order');
  writes[base].resolve();
  await vi.waitFor(() => expect(writes).toHaveLength(base + 2));
  expect(writes[base + 1].text).toContain('Note one');
  writes[base + 1].resolve();
});

it('F01 pending-pick callback admitted before capture: resolver-requested End waits for that explicit', async () => {
  const base = await setup(1);
  menu('Clear History');
  menu('Copy Element'); // intent only
  let fired = false;
  api.setComponentResolver((() => { if (!fired) { fired = true; click('copyPrompt'); } return null; }) as any);
  select();
  await tick();
  expect(writes).toHaveLength(base + 1);
  expect(writes[base].text).not.toContain('Review');
  writes[base].resolve();
  await vi.waitFor(() => expect(writes).toHaveLength(base + 2));
  expect(writes[base + 1].text).toContain('Note one');
  writes[base + 1].resolve();
});

it('accepted event synchronously Finishing: final follows the accepted snapshot and ends only after it', async () => {
  const ended = vi.fn();
  const handler = (e: Event) => {
    const a = (e as CustomEvent).detail.action;
    if (a === 'accepted') click('copyPrompt');
    if (a === 'ended') ended();
  };
  window.addEventListener('point-grab:capture-session', handler);
  try {
    api.showToolbar(); click('selection');
    select(); submit('Only note');
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    writes[0].resolve(); await tick();
    expect(ended).not.toHaveBeenCalled();   // final (second write) has not settled
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    writes[1].resolve();
    await vi.waitFor(() => expect(ended).toHaveBeenCalledTimes(1));
    expect(writes).toHaveLength(2);
  } finally { window.removeEventListener('point-grab:capture-session', handler); }
});

for (const kind of ['element', 'html', 'styles', 'history'] as Explicit[]) {
  it(`F02 started ${kind} write settling after dispose: no toast/history/hooks/reactivation`, async () => {
    const success = vi.fn(); const error = vi.fn();
    api.registerPlugin({ name: 'probe', hooks: { onCopySuccess: success, onCopyError: error } });
    const base = await setup(1);
    success.mockClear();
    explicit(kind);
    const pending = writes.length > base;
    api.dispose();
    const before = bodyText(); const hist = api.getHistory().length;
    if (pending) writes[base].resolve();
    await tick(); await tick();
    expect(bodyText()).toBe(before);
    expect(api.getHistory()).toHaveLength(hist);
    expect(success).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(api.isActive()).toBe(false);
  });
}

it('F02 onBeforeCopy disposing prevents the not-started Element write and later hooks', async () => {
  const base = await setup(1);
  const after = vi.fn();
  api.registerPlugin({ name: 'd', hooks: { onBeforeCopy: () => api.dispose() } });
  api.registerPlugin({ name: 'after', hooks: { onCopySuccess: after } });
  explicit('element');
  await tick();
  expect(writes).toHaveLength(base);
  expect(after).not.toHaveBeenCalled();
});

it('post-dispose API activate/toggle/showToolbar/setOptions cannot revive UI or listeners', async () => {
  api.dispose();
  api.activate(); api.toggle(); api.showToolbar(); api.setOptions({ enabled: true });
  expect(api.isActive()).toBe(false);
  expect(document.querySelector('[data-point-grab-btn="selection"]')).toBeNull();
});

it('R-F01 capture transform disposal prevents actual clipboard dispatch', async () => {
  api.registerPlugin({ name: 'dispose-transform', hooks: { transformCopyContent: (text: string) => { api.dispose(); return text; } } });
  api.showToolbar(); click('selection'); select(); submit('Disposed note');
  await tick();
  const count = writes.length;
  for (const w of writes) w.resolve();
  await tick();
  expect(count).toBe(0);
});

it('R-F02 accepted event disposal cannot recreate feedback', async () => {
  const handler = (e: Event) => { if ((e as CustomEvent).detail.action === 'accepted') api.dispose(); };
  window.addEventListener('point-grab:capture-session', handler);
  try {
    api.showToolbar(); click('selection'); select(); submit('Disposed note');
    for (const w of writes) w.resolve();
    await tick();
    expect(document.querySelector('#__point-grab-toast__')).toBeNull();
    expect(document.body.textContent).not.toContain('COPIED');
  } finally { window.removeEventListener('point-grab:capture-session', handler); }
});

it('hold-mode shortcut release retains capture', async () => {
  api.showToolbar(); click('selection');
  select(); submit('Kept'); await vi.waitFor(() => expect(writes).toHaveLength(1)); writes[0].resolve(); await tick();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }));
  document.dispatchEvent(new KeyboardEvent('keyup', { key: 'b', ctrlKey: true, bubbles: true }));
  expect(api.isActive()).toBe(true);
});
