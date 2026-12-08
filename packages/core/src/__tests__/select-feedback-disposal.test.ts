// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { disposeFeedbackStyles, showSelectFeedback } from '../overlay/select-feedback';
import { init } from '../grab';

it.each([false, true])('ordinary End preserves matching host classes and clears owned feedback (live=%s)', async live => {
  const host = document.createElement('section');
  host.innerHTML = '<div class="point-grab-select-flash">Host flash</div><div class="point-grab-select-pill">Host pill</div><button>Target</button>';
  document.body.append(host);
  const hostNodes = [...host.querySelectorAll('.point-grab-select-flash, .point-grab-select-pill')];
  const api = init({ devOnly: false, mcpWebhook: false });
  try {
    api.showToolbar();
    document.querySelector<HTMLButtonElement>('[data-point-grab-btn="selection"]')!.click();
    if (live) showSelectFeedback(host.querySelector('button')!);
    const owned = [...document.querySelectorAll('.point-grab-select-flash, .point-grab-select-pill')].filter(node => !host.contains(node));
    expect(owned).toHaveLength(live ? 2 : 0);
    document.querySelector<HTMLButtonElement>('[data-point-grab-btn="copyPrompt"]')!.click();
    await Promise.resolve();
    expect(api.isActive()).toBe(false);
    expect(hostNodes.every(node => node.isConnected && host.contains(node))).toBe(true);
    expect(owned.every(node => !node.isConnected)).toBe(true);
    const markup = host.innerHTML;
    vi.runAllTimers();
    expect(host.innerHTML).toBe(markup);
  } finally { api.dispose(); }
});

const ownedSelector = '.point-grab-select-flash, .point-grab-select-pill';
const styleId = '__point-grab-feedback-styles__';
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  vi.restoreAllMocks(); disposeFeedbackStyles(); vi.clearAllTimers(); vi.useRealTimers();
  document.body.innerHTML = '';
});

it('dispose synchronously removes every owned flash/pill before stylesheet removal, without later revival or host deletion', () => {
  const host = document.createElement('section');
  // Matching classes alone do not grant ownership of unrelated host content.
  host.innerHTML = '<div class="point-grab-select-flash">Host flash</div><div class="point-grab-select-pill">Host pill</div><button>Target</button>';
  document.body.append(host);
  const target = host.querySelector('button')!;
  showSelectFeedback(target); showSelectFeedback(target);
  const owned = [...document.querySelectorAll(ownedSelector)].filter(node => !host.contains(node));
  expect(owned).toHaveLength(4);
  const style = document.getElementById(styleId)!;
  expect(style).not.toBeNull();
  const nativeRemove = style.remove.bind(style);
  const removeStyle = vi.spyOn(style, 'remove').mockImplementation(() => {
    expect(owned.every(node => !node.isConnected)).toBe(true);
    expect(host.isConnected).toBe(true);
    nativeRemove();
  });
  disposeFeedbackStyles();
  expect(removeStyle).toHaveBeenCalledTimes(1);
  expect(owned.every(node => !node.isConnected)).toBe(true);
  expect(document.getElementById(styleId)).toBeNull();
  expect(document.body.children).toHaveLength(1);
  const bodyAtDispose = document.body.innerHTML;
  owned.forEach(node => node.dispatchEvent(new Event('animationend')));
  vi.runAllTimers();
  disposeFeedbackStyles();
  expect(document.body.innerHTML).toBe(bodyAtDispose);
  expect(document.getElementById(styleId)).toBeNull();
  expect(host.querySelectorAll(ownedSelector)).toHaveLength(2);
});

it.each(['animation', 'fallback'])('ordinary %s cleanup removes only its own pair and allows fresh feedback', mode => {
  const target = document.createElement('button'); document.body.append(target);
  showSelectFeedback(target);
  expect(document.querySelectorAll(ownedSelector)).toHaveLength(2);
  if (mode === 'animation') document.querySelector('.point-grab-select-pill')!.dispatchEvent(new Event('animationend'));
  else vi.advanceTimersByTime(1200);
  expect(document.querySelectorAll(ownedSelector)).toHaveLength(0);
  expect(document.getElementById(styleId)).not.toBeNull();
  showSelectFeedback(target);
  expect(document.querySelectorAll(ownedSelector)).toHaveLength(2);
  disposeFeedbackStyles();
  vi.runAllTimers();
  expect(document.querySelectorAll(ownedSelector)).toHaveLength(0);
  expect(target.isConnected).toBe(true);
});
