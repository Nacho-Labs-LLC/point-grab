// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { init } from '../grab';
import type { PointGrabAPI, CaptureSessionEventDetail } from '../types';

import type { Store } from '../store';

const { updates, hides, assignments, notifications, observed } = vi.hoisted(() => ({
  updates: vi.fn(), hides: vi.fn(), assignments: [] as string[], notifications: [] as string[],
  observed: { store: null as Store | null },
}));
// Recording only: every assignment and notification uses the real synchronous store.
vi.mock('../store', async importOriginal => {
  const actual = await importOriginal<typeof import('../store')>();
  return { ...actual, createStore: (...args: Parameters<typeof actual.createStore>) => {
    const store = actual.createStore(...args);
    store.subscribe((_state, key) => { notifications.push(key); });
    const state = new Proxy(store.state, {
      set(target, key, value) {
        assignments.push(String(key));
        return Reflect.set(target, key, value);
      },
    });
    observed.store = { ...store, state };
    return observed.store;
  } };
});
vi.mock('../toolbar/toolbar-renderer', async importOriginal => {
  const actual = await importOriginal<typeof import('../toolbar/toolbar-renderer')>();
  return { ...actual, createToolbarRenderer: (...args: Parameters<typeof actual.createToolbarRenderer>) => {
    const toolbar = actual.createToolbarRenderer(...args);
    return { ...toolbar,
      update: (...values: Parameters<typeof toolbar.update>) => { updates(); return toolbar.update(...values); },
      hide: () => { hides(); return toolbar.hide(); },
    };
  } };
});
let api: PointGrabAPI;
let target: HTMLButtonElement;
let events: Array<{ detail: CaptureSessionEventDetail; active: boolean }>;
const listener = (event: Event) => events.push({ detail: (event as CustomEvent<CaptureSessionEventDetail>).detail, active: api.isActive() });
const click = (name: string) => document.querySelector<HTMLButtonElement>(`[data-point-grab-btn="${name}"]`)!.click();
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
function select() {
  target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 30, clientY: 30 }));
  target.click();
}
function submit(note: string) {
  document.querySelector<HTMLTextAreaElement>('#__point-grab-comment-popover__ textarea')!.value = note;
  document.querySelector<HTMLButtonElement>('.point-grab-comment-submit')!.click();
}
beforeEach(() => {
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
  target = document.createElement('button'); target.id = 'target'; target.textContent = 'Original target'; document.body.append(target);
  events = []; updates.mockClear();
  api = init({ devOnly: false, mcpWebhook: false }); api.setElementFromPoint(() => target);
  window.addEventListener('point-grab:capture-session', listener);
  api.showToolbar(); click('selection');
});
afterEach(() => {
  window.removeEventListener('point-grab:capture-session', listener);
  api.dispose(); document.body.innerHTML = ''; vi.restoreAllMocks();
});

const ordinaryRoutes = ['disable', 'dismiss', 'hideToolbar'] as const;
function runOrdinaryRoute(route: typeof ordinaryRoutes[number]) {
  if (route === 'hideToolbar') api.hideToolbar();
  else click(route === 'disable' ? 'enable' : 'dismiss');
}
function clearContinuationObservations() {
  updates.mockClear(); hides.mockClear(); assignments.length = 0; notifications.length = 0; events.length = 0;
}

it.each(ordinaryRoutes)('onDeactivate disposal during ordinary %s stops real store and toolbar continuation', async route => {
  let disposed = false;
  let bodyAtDispose = '';
  let rootStyleAtDispose = '';
  let toolbarAtDispose: Store['state']['toolbar'] | undefined;
  let historyAtDispose: ReturnType<PointGrabAPI['getHistory']> = [];
  api.registerPlugin({ name: 'ordinary-terminal-deactivate', hooks: {
    onDeactivate() {
      api.dispose(); disposed = true;
      bodyAtDispose = document.body.innerHTML;
      rootStyleAtDispose = document.documentElement.style.cssText;
      toolbarAtDispose = observed.store!.state.toolbar;
      historyAtDispose = api.getHistory();
      // The invariant starts at dispose-return, excluding all legitimate teardown work.
      clearContinuationObservations();
    },
  } });
  vi.mocked(navigator.clipboard.writeText).mockClear();
  runOrdinaryRoute(route);
  await settle();
  expect(disposed).toBe(true);
  expect.soft(updates, 'post-terminal toolbar.update').not.toHaveBeenCalled();
  expect.soft(hides, 'post-terminal toolbar.hide').not.toHaveBeenCalled();
  expect.soft(assignments, 'post-terminal real store assignments').toEqual([]);
  expect.soft(notifications, 'post-terminal real store notifications').toEqual([]);
  expect.soft(observed.store!.state.toolbar, 'toolbar object unchanged after dispose-return').toBe(toolbarAtDispose);
  expect(events).toEqual([]);
  expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
  expect(api.getHistory()).toEqual(historyAtDispose);
  expect(api.isActive()).toBe(false);
  expect(document.body.innerHTML).toBe(bodyAtDispose);
  expect(document.documentElement.style.cssText).toBe(rootStyleAtDispose);
  api.activate(); await settle();
  expect(api.isActive()).toBe(false);
  expect(document.body.innerHTML).toBe(bodyAtDispose);
  expect(updates).not.toHaveBeenCalled(); expect(hides).not.toHaveBeenCalled();
});

it.each(ordinaryRoutes)('ordinary nondisposed %s preserves inactive state, UI, history and zero I/O/events', async route => {
  const deactivate = vi.fn();
  api.registerPlugin({ name: 'ordinary-deactivate-control', hooks: { onDeactivate: deactivate } });
  const history = api.getHistory();
  clearContinuationObservations();
  runOrdinaryRoute(route); await settle();
  expect(deactivate).toHaveBeenCalledTimes(1);
  expect(api.isActive()).toBe(false);
  expect(observed.store!.state.active).toBe(false);
  expect(observed.store!.state.toolbar.pendingAction).toBeNull();
  expect(observed.store!.state.options.enabled).toBe(route !== 'disable');
  expect(observed.store!.state.toolbar.visible).toBe(route === 'disable');
  const toolbar = document.querySelector('#__point-grab-toolbar__')!;
  expect(toolbar.classList.contains('point-grab-toolbar-hidden')).toBe(route !== 'disable');
  expect(document.querySelector('[data-point-grab-btn="selection"]')!.classList.contains('point-grab-btn-active')).toBe(false);
  if (route === 'disable') {
    expect(document.querySelector('.point-grab-toolbar-left')!.classList.contains('point-grab-toolbar-left-hidden')).toBe(true);
    api.activate(); expect(api.isActive()).toBe(false);
  } else {
    expect(document.documentElement.style.getPropertyValue('--point-grab-toast-bottom')).toBe('');
  }
  expect(updates).toHaveBeenCalled();
  expect(hides).toHaveBeenCalledTimes(route === 'disable' ? 0 : 1);
  expect(assignments).toContain('toolbar'); expect(notifications).toContain('toolbar');
  expect(events).toEqual([]); expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
  expect(api.getHistory()).toEqual(history);
});

it.each(['Accept', 'edit'])('transform disposal during %s stops outer submit before hidden DOM/events/UI and keeps zero dispatch', async mode => {
  if (mode === 'edit') {
    select(); submit('Original note'); await settle();
    document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click();
  } else { select(); await settle(); }
  const success = vi.fn();
  const deactivate = vi.fn();
  let disposed = false;
  let bodyAtDispose = '';
  let historyAtDispose: ReturnType<PointGrabAPI['getHistory']> = [];
  api.registerPlugin({ name: 'terminal-transform', hooks: {
    transformCopyContent(text) {
      api.dispose(); disposed = true;
      bodyAtDispose = document.body.innerHTML; historyAtDispose = api.getHistory();
      updates.mockClear(); events.length = 0; deactivate.mockClear();
      return text;
    }, onCopySuccess: success, onDeactivate: deactivate,
  } });
  vi.mocked(navigator.clipboard.writeText).mockClear();
  submit('Disposed in transform'); await settle();
  expect(disposed).toBe(true);
  expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
  expect(document.querySelector('#__point-grab-capture-markers__')).toBeNull();
  expect(events).toEqual([]);
  expect(document.body.innerHTML).toBe(bodyAtDispose);
  expect(updates).not.toHaveBeenCalled();
  expect(success).not.toHaveBeenCalled(); expect(deactivate).not.toHaveBeenCalled();
  expect(api.getHistory()).toEqual(historyAtDispose);
  expect(api.isActive()).toBe(false);
  api.activate(); await settle();
  expect(api.isActive()).toBe(false); expect(document.body.innerHTML).toBe(bodyAtDispose);
});

it('survivor Delete transform disposal stops updated after dispose-return without a third dispatch', async () => {
  select(); await settle(); submit('Delete A'); await settle();
  select(); await settle(); submit('Retain B'); await settle();
  expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(2);
  let disposed = false;
  let bodyAtDispose = '';
  let historyAtDispose: ReturnType<PointGrabAPI['getHistory']> = [];
  const success = vi.fn();
  api.registerPlugin({ name: 'delete-terminal-transform', hooks: {
    transformCopyContent(text) {
      api.dispose(); disposed = true;
      bodyAtDispose = document.body.innerHTML; historyAtDispose = api.getHistory();
      events.length = 0; updates.mockClear();
      return text;
    }, onCopySuccess: success,
  } });
  document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click();
  document.querySelector<HTMLButtonElement>('.point-grab-comment-delete')!.click();
  expect(disposed).toBe(true);
  expect(events).toEqual([]);
  expect(document.body.innerHTML).toBe(bodyAtDispose);
  await settle();
  expect(events).toEqual([]);
  expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(2);
  expect(success).not.toHaveBeenCalled(); expect(updates).not.toHaveBeenCalled();
  expect(api.getHistory()).toEqual(historyAtDispose);
  expect(document.body.innerHTML).toBe(bodyAtDispose);
  expect(api.isActive()).toBe(false);
});

it('ordinary sole Delete clears clipboard and emits an active empty updated snapshot', async () => {
  select(); await settle(); submit('Only note'); await settle();
  document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click();
  document.querySelector<HTMLButtonElement>('.point-grab-comment-delete')!.click(); await settle();
  expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(2);
  expect(vi.mocked(navigator.clipboard.writeText).mock.lastCall).toEqual(['']);
  const updated = events.filter(event => event.detail.action === 'updated');
  expect(updated).toHaveLength(1);
  expect(updated[0]).toMatchObject({ active: true, detail: { annotationCount: 0, annotations: [] } });
  expect(api.isActive()).toBe(true);
});

it('onDeactivate disposal on successful Finish stops both toolbar continuations and ended', async () => {
  select(); await settle(); submit('Final note'); await settle();
  const success = vi.fn();
  let disposed = false;
  let bodyAtDispose = '';
  let historyAtDispose: ReturnType<PointGrabAPI['getHistory']> = [];
  api.registerPlugin({ name: 'terminal-deactivate', hooks: {
    onCopySuccess: success,
    onDeactivate() {
      api.dispose(); disposed = true;
      bodyAtDispose = document.body.innerHTML; historyAtDispose = api.getHistory();
      updates.mockClear(); events.length = 0;
    },
  } });
  click('copyPrompt'); await settle();
  expect(disposed).toBe(true);
  expect(success).toHaveBeenCalledTimes(1);
  expect(success.mock.calls[0][2]).toBe('Final note');
  expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(2);
  expect(events).toEqual([]);
  expect(updates).not.toHaveBeenCalled();
  expect(document.body.innerHTML).toBe(bodyAtDispose);
  expect(api.getHistory()).toEqual(historyAtDispose);
  expect(api.isActive()).toBe(false);
  api.activate(); await settle();
  expect(api.isActive()).toBe(false); expect(document.body.innerHTML).toBe(bodyAtDispose);
  expect(success).toHaveBeenCalledTimes(1);
});

it('ordinary Accept/edit and Finish preserve original snapshots, survivor hook order, history and one inactive ended', async () => {
  const order: string[] = [];
  const success = vi.fn((_text: string, _context: unknown, comment?: string) => order.push(`hook:${comment}`));
  api.registerPlugin({ name: 'ordinary-lifecycle', hooks: {
    onCopySuccess: success, onDeactivate: () => order.push(`deactivate:${api.isActive()}`),
  } });
  select(); await settle();
  document.querySelector<HTMLButtonElement>('.point-grab-comment-cancel')!.click();
  click('actions');
  [...document.querySelectorAll<HTMLButtonElement>('#__point-grab-actions-menu__ button')].find(button => button.textContent?.includes('Copy Element'))!.click();
  await settle();
  const history = api.getHistory(); expect(history).toHaveLength(1);
  api.activate(); select(); await settle(); submit('First'); await settle();
  target.textContent = 'Changed live target';
  document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click(); submit('Edited first'); await settle();
  select(); await settle(); submit('Removed'); await settle();
  select(); await settle(); submit('Survivor'); await settle();
  document.querySelector<HTMLButtonElement>('[data-point-grab-marker="2"]')!.click();
  document.querySelector<HTMLButtonElement>('.point-grab-comment-delete')!.click(); await settle();
  expect(events.filter(e => e.detail.action === 'accepted' || e.detail.action === 'updated').map(e => e.detail.action)).toEqual(['accepted', 'updated', 'accepted', 'accepted', 'updated']);
  expect(events.find(e => e.detail.action === 'updated')!.detail.annotations[0].context.html).toContain('Original target');
  success.mockClear(); order.length = 0;
  const endOrder = (event: Event) => { if ((event as CustomEvent).detail.action === 'ended') order.push(`ended:${api.isActive()}`); };
  window.addEventListener('point-grab:capture-session', endOrder);
  try { click('copyPrompt'); await settle(); } finally { window.removeEventListener('point-grab:capture-session', endOrder); }
  expect(success.mock.calls.map(call => call[2])).toEqual(['Edited first', 'Survivor']);
  expect(order).toEqual(['hook:Edited first', 'hook:Survivor', 'deactivate:false', 'ended:false']);
  const ended = events.filter(e => e.detail.action === 'ended');
  expect(ended).toHaveLength(1); expect(ended[0].active).toBe(false);
  expect(ended[0].detail.annotations.map(item => item.comment)).toEqual(['Edited first', 'Survivor']);
  expect(success.mock.calls[0][1]).toMatchObject({ html: '<button id="target">Original target</button>' });
  expect(api.getHistory()).toEqual(history);
  expect(document.querySelectorAll('[data-point-grab-marker]')).toHaveLength(0);
  const finalText = vi.mocked(navigator.clipboard.writeText).mock.lastCall![0];
  expect(finalText).toContain('#1 Edited first'); expect(finalText).toContain('#2 Survivor'); expect(finalText).not.toContain('Removed');
});
