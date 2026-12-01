import type {
  PointGrabOptions,
  PointGrabAPI,
  Plugin,
  ComponentResolver,
  SourceResolver,
  ElementContext,
  Annotation,
  HistoryContext,
  HistoryEntry,
  ThemeMode,
  PendingAction,
  CaptureSessionEventDetail,
} from './types';
import { createStore } from './store';
import { createOverlayRenderer } from './overlay/overlay-renderer';
import { createCrosshair } from './overlay/crosshair';
import { showToast, disposeToast } from './overlay/toast';
import { createElementPicker } from './picker/element-picker';
import { createKeyboardHandler, pressesKey } from './keyboard/keyboard-handler';
import { buildElementContext } from './clipboard/copy';
import { createPluginRegistry, type PluginRegistry } from './plugins/plugin-registry';
import { createMcpWebhookPlugin } from './plugins/mcp-webhook-plugin';
import { createThemeManager } from './toolbar/theme-manager';
import { createToolbarRenderer } from './toolbar/toolbar-renderer';
import { createHistoryPopover } from './toolbar/history-popover';
import { createActionsMenu } from './toolbar/actions-menu';
import { createCommentPopover } from './toolbar/comment-popover';
import { copyLiveElement, copyElementHtml, copyElementStyles, copyWithComment, copyAnnotationsAsPrompt, showCaptureStatus } from './toolbar/copy-actions';
import { createFreezeOverlay } from './overlay/freeze-overlay';
import { showSelectFeedback, disposeFeedbackStyles } from './overlay/select-feedback';
import { TOOLBAR_TOAST_OFFSET } from './constants';
import { createScreenGrab } from './screen-grab';
import { createCaptureMarkers } from './overlay/capture-markers';

const MAX_HISTORY = 50;

function toHistoryContext(ctx: ElementContext): HistoryContext {
  return {
    // Keep screenshot metadata only: the PNG already lives in the transport's
    // history, and 50 full crops could pin ~140 MB of base64 in page memory.
    ...(ctx.screenGrab ? { screenGrab: { mimeType: ctx.screenGrab.mimeType, width: ctx.screenGrab.width, height: ctx.screenGrab.height, region: ctx.screenGrab.region, comment: ctx.screenGrab.comment } } : {}),
    html: ctx.html,
    componentName: ctx.componentName,
    filePath: ctx.filePath,
    line: ctx.line,
    column: ctx.column,
    componentStack: ctx.componentStack,
    selector: ctx.selector,
    cssClasses: ctx.cssClasses,
    textContent: ctx.textContent,
    ariaLabel: ctx.ariaLabel,
    role: ctx.role,
    elementDescription: ctx.elementDescription,
  };
}

function getDefaultOptions(): PointGrabOptions {
  return {
    // Ctrl+B on every platform: free in browsers, and not Cmd+B (bold) on macOS.
    activationKey: 'Ctrl+B',
    freezeKey: 'F',
    activationMode: 'hold',
    keyHoldDuration: 0,
    maxContextLines: 20,
    maxContextChars: 12000,
    maxComponentFrames: 3,
    maxHtmlPreviewChars: 800,
    enabled: true,
    enableInInputs: false,
    devOnly: true,
    showToolbar: true,
    themeMode: 'dark',
    mcpWebhook: true,
    classFilters: [],
    htmlCleaners: [],
  };
}

export function init(options?: Partial<PointGrabOptions>): PointGrabAPI {
  return createPointGrabInstance(options);
}

/** Check for a generic dev mode flag. Returns true if in dev mode or if the flag is absent. */
function isDevMode(): boolean {
  try {
    const flag = (globalThis as any).__POINT_GRAB_DEV__;
    return typeof flag === 'undefined' || !!flag;
  } catch {
    return true;
  }
}

/** No-op API returned when devOnly is true and the app is in production. */
export function createNoopApi(): PointGrabAPI {
  const noop = () => {};
  return {
    activate: noop,
    deactivate: noop,
    toggle: noop,
    isActive: () => false,
    setOptions: noop,
    registerPlugin: noop,
    unregisterPlugin: noop,
    setComponentResolver: noop,
    setSourceResolver: noop,
    setElementFromPoint: noop,
    showToolbar: noop,
    hideToolbar: noop,
    setThemeMode: noop,
    getHistory: () => [],
    clearHistory: noop,
    dispose: noop,
  };
}

function createPointGrabInstance(options?: Partial<PointGrabOptions>): PointGrabAPI {
  const defaults = getDefaultOptions();
  const merged: PointGrabOptions = { ...defaults, ...options };

  if (merged.devOnly && !isDevMode()) {
    return createNoopApi();
  }

  const store = createStore(merged);
  const overlay = createOverlayRenderer();
  const crosshair = createCrosshair();
  const freezeOverlay = createFreezeOverlay();
  const pluginRegistry = createPluginRegistry();
  const themeManager = createThemeManager();

  let componentResolver: ComponentResolver | null = null;
  let sourceResolver: SourceResolver | null = null;
  let elementFromPointFn: ((x: number, y: number) => Element | null) | null = null;
  let toolPointerId: number | null = null;
  let toolPointerClick = false;
  let toolPointerExpiry: ReturnType<typeof setTimeout> | undefined;

  // Per-instance state for last selected element (not in store to avoid serialization issues)
  let lastSelectedElement: WeakRef<Element> | null = null;
  let lastSelectedContext: ElementContext | null = null;
  let idCounter = 0;

  // Multi-comment mode state
  let annotations: Annotation[] = [];
  let commentModeActive = false;
  let finishingCapture = false;
  let editingIndex: number | null = null;
  // Every reviewed snapshot, including an empty clear and Finish, shares one lane.
  // Recover failures so a denied incremental write cannot poison a later retry.
  let captureWrite: Promise<boolean> | null = null;
  let captureCopyFailed = false;
  // P05: every actual explicit Element/HTML/Styles/history write is registered synchronously
  // when dispatched. Capture admission waits for the already-registered set (success OR failure).
  const explicitWrites = new Set<Promise<unknown>>();
  let captureAdmissions = 0; // synchronous admission lock, spans re-entrant state mutations
  const isDisposed = () => disposed;
  // Hooks fired by clipboard/copy.ts (I2-owned) after a started write settles are dropped post-dispose.
  const lifecycleRegistry: PluginRegistry = {
    register: (p, a) => pluginRegistry.register(p, a),
    unregister: n => pluginRegistry.unregister(n),
    callHook: ((name: any, ...args: any[]) => { if (!disposed) (pluginRegistry.callHook as any)(name, ...args); }) as PluginRegistry['callHook'],
    callTransformHook: (t, c) => pluginRegistry.callTransformHook(t, c),
    getPlugins: () => pluginRegistry.getPlugins(),
    dispose: () => pluginRegistry.dispose(),
  };
  function captureBusy(): boolean {
    return captureAdmissions > 0 || finishingCapture || captureWrite !== null;
  }
  /** Request-entry/pick-callback guard. Returns true when the explicit request must not proceed. */
  function explicitRejected(): boolean {
    if (disposed) return true;
    if (captureBusy()) { showCaptureStatus('Capture copy in progress; try again when it finishes'); return true; }
    return false;
  }
  /**
   * Registers a settlement placeholder BEFORE any hook/resolver/transform/clipboard dispatch runs,
   * then starts the operation synchronously. An already-admitted explicit proceeds despite the
   * capture lock (it never waits on capture); capture waits for it.
   */
  function trackExplicit<T>(start: () => Promise<T>): Promise<T> {
    if (disposed) return Promise.resolve(undefined as T);
    let settle!: () => void;
    const placeholder = new Promise<void>(resolve => { settle = resolve; });
    explicitWrites.add(placeholder);
    const done = () => { explicitWrites.delete(placeholder); settle(); };
    let op: Promise<T>;
    try { op = Promise.resolve(start()); } catch (err) { done(); return Promise.reject(err); }
    op.then(done, done);
    return op;
  }
  function admitCapture(): { barrier: Promise<unknown>[]; release(): void } {
    captureAdmissions++;
    let released = false;
    return { barrier: [...explicitWrites], release() { if (!released) { released = true; captureAdmissions--; } } };
  }
  /** Reserve the capture lane synchronously (before state events/hooks); run(snapshot) dispatches. */
  function reserveCaptureWrite(emitHooks = false, barrier: Promise<unknown>[] = [...explicitWrites]) {
    const prev = captureWrite;
    let settle!: (copied: boolean) => void;
    const next = new Promise<boolean>(resolve => { settle = resolve; });
    captureWrite = next;
    void next.then(copied => {
      if (captureWrite === next) { captureWrite = null; captureCopyFailed = !copied; }
    });
    let started = false;
    return {
      promise: next,
      run(snapshot: Annotation[]): Promise<boolean> {
        started = true;
        const write = async () => {
          if (barrier.length) await Promise.allSettled(barrier);
          if (disposed) return false;
          // Final pending owns presentation even while an earlier incremental write settles.
          // This predicate controls feedback only: never skip the admitted write or its settlement.
          const shouldPresent = () => emitHooks || !finishingCapture;
          if (snapshot.length) return copyAnnotationsAsPrompt(snapshot, store.state.options.maxContextLines, lifecycleRegistry, store.state.options.htmlCleaners, emitHooks, store.state.options, isDisposed, shouldPresent);
          try {
            await navigator.clipboard.writeText('');
            if (!disposed && shouldPresent()) showToast(emitHooks ? 'Capture ended; clipboard cleared' : 'Reviewed prompt cleared');
            return true;
          }
          catch { if (!disposed && shouldPresent()) showCaptureStatus('Failed to clear the reviewed prompt from clipboard'); return false; }
        };
        (prev ? prev.then(write, write) : write()).then(settle, () => settle(false));
        return next;
      },
      cancel(): void {
        if (started) return;
        started = true;
        (prev ?? Promise.resolve(!captureCopyFailed)).then(settle, () => settle(false));
      },
    };
  }
  function queueCaptureCopy(snapshot: Annotation[], emitHooks = false, barrier: Promise<unknown>[] = [...explicitWrites]): Promise<boolean> {
    return reserveCaptureWrite(emitHooks, barrier).run(snapshot);
  }
  const captureMarkers = createCaptureMarkers(index => {
    if (finishingCapture || commentPopover.isVisible() || disposed || screenGrabBusy || !store.state.active || !store.state.options.enabled || !store.state.toolbar.visible) return;
    const annotation = annotations[index];
    if (!annotation) return;
    editingIndex = index;
    lastSelectedContext = annotation.context;
    lastSelectedElement = new WeakRef(annotation.context.element);
    commentPopover.show('multi', {
      comment: annotation.comment,
      onDelete() {
        if (finishingCapture || disposed || screenGrabBusy || !store.state.active || !store.state.options.enabled || !store.state.toolbar.visible || editingIndex !== index || annotations[index] !== annotation) return;
        const admission = admitCapture(); // lock + explicit barrier before any state/event reentry
        const slot = reserveCaptureWrite(false, admission.barrier);
        try {
          annotations.splice(index, 1); editingIndex = null;
          const snapshot = [...annotations];
          captureMarkers.render(annotations); updateToolbar();
          void slot.run(snapshot);
          if (disposed) return; // A transform may synchronously dispose while starting the survivor write.
          emitCaptureEvent('updated', annotation.context, annotations);
        } finally { slot.cancel(); admission.release(); }
      },
    });
  });
  let screenGrabBusy = false;
  let disposed = false;

  const screenGrab = createScreenGrab({
    onBusy(busy) {
      screenGrabBusy = busy;
      if (busy) {
        // Freeze → Add screenshot is the way to capture a hover-only state: keep the
        // user's freeze (and its hover chain) rather than re-freezing on the toolbar.
        const keepFreeze = freezeOverlay.isVisible();
        closeAllPopovers(); doDeactivate(true, keepFreeze); toolbar.hide();
        if (!keepFreeze) freezeOverlay.show();
      }
      else { freezeOverlay.hide(); if (store.state.toolbar.visible) toolbar.show(); }
    },
    async onSubmit(grab) {
      const transports = pluginRegistry.getPlugins().filter((plugin) => plugin.hooks?.onScreenGrab);
      if (transports.length !== 1) throw new Error('Screen Grab needs exactly one image transport. Enable mcpWebhook or register an onScreenGrab plugin.');
      const context: ElementContext = {
        element: document.documentElement, html: '<!-- Screen Grab -->',
        componentName: null, filePath: null, line: null, column: null,
        componentStack: [], selector: 'screen-region', cssClasses: [],
        textContent: null, ariaLabel: null, role: null, elementDescription: 'Screen Grab region',
        screenGrab: grab,
      };
      const snippet = `Screen Grab (${grab.width} × ${grab.height})\n\n${grab.comment}`;
      await transports[0].hooks!.onScreenGrab!(context, snippet);
      if (disposed) return;
      addHistoryEntry(context, snippet);
      showToast('Screen Grab sent');
    },
  });

  function nextId(): string {
    return `point-grab-${++idCounter}-${Date.now()}`;
  }

  // Apply initial theme
  themeManager.apply(store.state.toolbar.themeMode);

  // Set toast bottom offset when toolbar is visible
  updateToastOffset();

  // --- Toolbar element check (aggregates all toolbar-related UI) ---
  function isAnyToolbarElement(el: Element): boolean {
    return toolbar.isToolbarElement(el)
      || historyPopover.isPopoverElement(el)
      || actionsMenu.isMenuElement(el)
      || commentPopover.isPopoverElement(el)
      || captureMarkers.isMarkerElement(el)
      || freezeOverlay.isFreezeElement(el);
  }

  // --- History management ---
  function addHistoryEntry(context: ElementContext, snippet: string): void {
    const entry: HistoryEntry = {
      id: nextId(),
      context: toHistoryContext(context),
      snippet,
      timestamp: Date.now(),
    };

    if (!context.screenGrab) {
      lastSelectedElement = new WeakRef(context.element);
      lastSelectedContext = context;
    }

    const history = [entry, ...store.state.toolbar.history].slice(0, MAX_HISTORY);
    store.state.toolbar = { ...store.state.toolbar, history };
  }

  /** Returns the live Element if it's still connected to the DOM. */
  function getLastSelectedElement(): Element | null {
    const el = lastSelectedElement?.deref() ?? null;
    if (el && !el.isConnected) {
      lastSelectedElement = null;
      lastSelectedContext = null;
      return null;
    }
    return el;
  }

  function updateToolbar(): void {
    captureMarkers.setVisible(store.state.active && store.state.options.enabled && store.state.toolbar.visible && !screenGrabBusy && !finishingCapture && !disposed);
    toolbar.update(store.state, annotations.length, commentModeActive, finishingCapture);
  }

  function emitCaptureEvent(action: CaptureSessionEventDetail['action'], target?: ElementContext, snapshot = annotations): void {
    window.dispatchEvent(new CustomEvent<CaptureSessionEventDetail>('point-grab:capture-session', {
      detail: { action, annotationCount: snapshot.length, annotations: snapshot.map(item => ({ ...item })), target },
    }));
  }

  // --- Close all popovers ---
  function closeAllPopovers(): void {
    resetToolPointer();
    historyPopover.hide();
    actionsMenu.hide();
    commentPopover.hide();
  }

  async function runCopyElement(element: Element): Promise<void> {
    const result = await copyLiveElement(element, {
      getComponentResolver: () => componentResolver,
      getSourceResolver: () => sourceResolver,
      getMaxContextLines: () => store.state.options.maxContextLines,
      getContextFormatOptions: () => store.state.options,
      getClassFilters: () => store.state.options.classFilters,
      getHtmlCleaners: () => store.state.options.htmlCleaners,
      pluginRegistry: lifecycleRegistry,
    }, isDisposed);
    if (result && !disposed) {
      showSelectFeedback(element);
      addHistoryEntry(result.context, result.snippet);
    }
  }

  // --- Pending action execution ---
  async function executePendingAction(pending: PendingAction, element: Element): Promise<void> {
    if (disposed) return;
    const classFilters = store.state.options.classFilters;
    const htmlCleaners = store.state.options.htmlCleaners;
    const context = buildElementContext(element, componentResolver, sourceResolver, classFilters, htmlCleaners);
    if (disposed) return;

    lastSelectedElement = new WeakRef(element);
    lastSelectedContext = context;
    store.state.toolbar = { ...store.state.toolbar, pendingAction: null };
    editingIndex = null;

    switch (pending.type) {
      case 'copy-element':
        await runCopyElement(element);
        break;
      case 'copy-styles':
        await copyElementStyles(element, isDisposed);
        break;
      case 'copy-html':
        await copyElementHtml(context, lifecycleRegistry, htmlCleaners, isDisposed);
        break;
      case 'comment':
        commentPopover.show(commentModeActive ? 'multi' : 'single');
        return; // Don't deactivate — user still needs to type
    }
  }

  // --- Picker ---
  const picker = createElementPicker({
    overlay,
    crosshair,
    getComponentResolver: () => componentResolver,
    getSourceResolver: () => sourceResolver,
    getClassFilters: () => store.state.options.classFilters,
    isToolbarElement: isAnyToolbarElement,
    getFreezeElement: () => freezeOverlay.getElement(),
    getElementFromPoint: () => elementFromPointFn,
    onHover(element) {
      store.state.hoveredElement = element;
      if (element) {
        pluginRegistry.callHook('onElementHover', element);
      }
    },
    async onSelect(element) {
      // Accept or Skip resolves the current editor before another target can own it.
      if (disposed) return;
      const pending = store.state.toolbar.pendingAction;
      if (pending && pending.type !== 'comment' && captureBusy()) {
        // Pick callback guard: an explicit intent may not turn into I/O under the capture lock.
        store.state.toolbar = { ...store.state.toolbar, pendingAction: null };
        explicitRejected();
        return;
      }
      if (finishingCapture || commentPopover.isVisible()) return;

      if (pending) {
        // Actual callback admission: register the explicit BEFORE resolvers/hooks/dispatch can reenter.
        if (pending.type === 'comment') await executePendingAction(pending, element);
        else await trackExplicit(() => executePendingAction(pending, element));
        if (disposed) return;
        // Comment flow keeps picker active
        if (pending.type !== 'comment') {
          doDeactivate();
        }
        return;
      }

      // Selection is comment-first; copying without a comment remains an explicit action.
      commentModeActive = true;
      await executePendingAction({ type: 'comment' }, element);
      updateToolbar();
    },
  });

  function doActivate(): void {
    if (disposed || screenGrabBusy) return;
    if (!store.state.options.enabled) return;
    if (store.state.active) return;

    // Show toolbar if it was dismissed
    if (store.state.toolbar.visible === false && store.state.options.showToolbar) {
      store.state.toolbar = { ...store.state.toolbar, visible: true };
      toolbar.show();
      updateToolbar();
    }

    store.state.active = true;
    picker.activate();
    pluginRegistry.callHook('onActivate');
    updateToolbar();
  }

  function doDeactivate(force = true, keepFreeze = false): void {
    if (!store.state.active) return;

    // In hold mode, don't deactivate if the page is frozen — the user
    // explicitly asked to keep selection mode alive.
    if (!force && store.state.frozen) return;
    if (!force && commentModeActive) return;

    store.state.active = false;
    closeAllPopovers();
    store.state.frozen = false;
    if (!keepFreeze) freezeOverlay.hide();

    if (commentModeActive && annotations.length === 0) {
      commentModeActive = false;
    }

    store.state.toolbar = { ...store.state.toolbar, pendingAction: null };
    picker.deactivate();
    pluginRegistry.callHook('onDeactivate');
    if (disposed) return; // The teardown hook may terminally dispose the instance.
    updateToolbar();
  }

  function toggleFreeze(): void {
    store.state.frozen = !store.state.frozen;
    if (store.state.frozen) {
      freezeOverlay.show(store.state.hoveredElement);
    } else {
      freezeOverlay.hide();
    }
    updateToolbar();
  }

  // --- Copy all annotations as a single prompt ---
  async function copyAnnotationsPrompt(): Promise<void> {
    if (finishingCapture || disposed) return;
    finishingCapture = true;
    document.querySelectorAll('.point-grab-select-pill, .point-grab-select-flash').forEach(el => el.remove());
    const needsWrite = annotations.length || captureWrite || captureCopyFailed;
    // An untouched empty capture performs no clipboard I/O: don't announce a copy.
    showCaptureStatus(needsWrite ? 'Copying reviewed prompt… Please wait' : 'Capture ended');
    updateToolbar();
    const admission = needsWrite ? admitCapture() : null;
    let pendingCopy: Promise<boolean> | null = null;
    if (admission) {
      const slot = reserveCaptureWrite(true, admission.barrier);
      try { pendingCopy = slot.run([...annotations]); }
      finally { slot.cancel(); admission.release(); }
    }
    const copied = pendingCopy ? await pendingCopy : true;
    finishingCapture = false;
    if (disposed) return;
    updateToolbar();
    if (!copied) return; // Preserve reviewed work and its retry control after permission failure.
    const completed = annotations;
    annotations = [];
    captureMarkers.clear(); editingIndex = null;
    commentModeActive = false;
    store.state.toolbar = { ...store.state.toolbar, pendingAction: null };
    closeAllPopovers();
    doDeactivate(true);
    if (disposed) return; // onDeactivate may dispose during successful Finish.
    updateToolbar();
    emitCaptureEvent('ended', undefined, completed);
  }

  // --- Toolbar ---
  const toolbar = createToolbarRenderer({
    onSelectionMode() {
      closeAllPopovers();
      if (store.state.active) {
        if (commentModeActive) { void copyAnnotationsPrompt(); }
        else doDeactivate(true);
      } else {
        commentModeActive = true;
        doActivate();
      }
    },

    onHistory() {
      actionsMenu.hide();
      commentPopover.hide();
      if (historyPopover.isVisible()) {
        historyPopover.hide();
      } else {
        historyPopover.show([...store.state.toolbar.history]);
      }
    },

    onActions() {
      historyPopover.hide();
      commentPopover.hide();
      if (actionsMenu.isVisible()) {
        actionsMenu.hide();
      } else {
        actionsMenu.show();
      }
    },

    onFreeze() {
      closeAllPopovers();
      if (!store.state.active) {
        doActivate();
      }
      toggleFreeze();
    },

    onThemeToggle() {
      const current = store.state.toolbar.themeMode;
      const newMode: ThemeMode = current === 'dark' ? 'light' : current === 'light' ? 'system' : 'dark';
      store.state.toolbar = { ...store.state.toolbar, themeMode: newMode };
      themeManager.apply(newMode);
      updateToolbar();
    },

    onEnableToggle() {
      closeAllPopovers();
      const newEnabled = !store.state.options.enabled;
      store.state.options = { ...store.state.options, enabled: newEnabled };
      if (disposed) return; // Option subscribers may synchronously deactivate and dispose.
      if (!newEnabled) {
        doDeactivate(true);
      }
      if (disposed) return;
      updateToolbar();
    },

    onDismiss() {
      closeAllPopovers();
      doDeactivate(true);
      if (disposed) return; // onDeactivate may terminally dispose the instance.
      store.state.toolbar = { ...store.state.toolbar, visible: false };
      toolbar.hide();
    },

    onCopyPrompt() {
      closeAllPopovers();
      copyAnnotationsPrompt();
    },
  });

  // --- History Popover ---
  const historyPopover = createHistoryPopover({
    async onEntryClick(entry: HistoryEntry) {
      historyPopover.hide();
      if (explicitRejected()) return;
      try {
        await trackExplicit(() => navigator.clipboard.writeText(entry.snippet));
        if (disposed) return;
        showToast('Re-copied to clipboard', {
          componentName: entry.context.componentName,
          filePath: entry.context.filePath,
          line: entry.context.line,
          column: entry.context.column,
          cssClasses: entry.context.cssClasses,
        });
      } catch {
        if (!disposed) showCaptureStatus('Failed to copy to clipboard');
      }
    },
  });

  // --- Actions Menu ---
  const actionsMenu = createActionsMenu({
    onScreenGrab() {
      if (!store.state.options.enabled) return;
      // Restore focus to the visible trigger, not the now-hidden menu item.
      document.querySelector<HTMLButtonElement>('[data-point-grab-btn="actions"]')?.focus();
      screenGrab.open();
    },
    async onCopyElement() {
      if (explicitRejected()) return;
      const element = getLastSelectedElement();
      if (element) {
        await trackExplicit(() => runCopyElement(element));
      } else {
        store.state.toolbar = { ...store.state.toolbar, pendingAction: { type: 'copy-element' } };
        doActivate();
      }
    },

    onCopyStyles() {
      if (explicitRejected()) return;
      const el = getLastSelectedElement();
      if (el) {
        void trackExplicit(() => copyElementStyles(el, isDisposed));
      } else {
        store.state.toolbar = { ...store.state.toolbar, pendingAction: { type: 'copy-styles' } };
        doActivate();
      }
    },

    onCopyHtml() {
      if (explicitRejected()) return;
      const htmlCleaners = store.state.options.htmlCleaners;
      if (lastSelectedContext) {
        const htmlContext = lastSelectedContext;
        void trackExplicit(() => copyElementHtml(htmlContext, lifecycleRegistry, htmlCleaners, isDisposed));
      } else {
        store.state.toolbar = { ...store.state.toolbar, pendingAction: { type: 'copy-html' } };
        doActivate();
      }
    },

    onComment() {
      if (finishingCapture || disposed || screenGrabBusy || !store.state.options.enabled) return;
      if (!commentModeActive) {
        commentModeActive = true;
        annotations = [];
      }
      if (lastSelectedContext) {
        commentPopover.show('multi');
      } else {
        store.state.toolbar = { ...store.state.toolbar, pendingAction: { type: 'comment' } };
        doActivate();
      }
      updateToolbar();
    },

    onClearHistory() {
      lastSelectedContext = null;
      lastSelectedElement = null;
      store.state.toolbar = { ...store.state.toolbar, history: [] };
    },
  });

  // --- Comment Popover ---
  const commentPopover = createCommentPopover({
    onHide() { editingIndex = null; },
    async onSubmit(comment: string) {
      if (finishingCapture || disposed || screenGrabBusy || !store.state.options.enabled || !lastSelectedContext) return;

      if (commentModeActive) {
        const context = lastSelectedContext;
        const isEditing = editingIndex !== null;
        const admission = admitCapture(); // lock + explicit barrier before any state/event reentry
        const slot = reserveCaptureWrite(false, admission.barrier); // before any event/hook reentry
        let write: Promise<boolean> = slot.promise;
        try {
          const itemNumber = isEditing ? editingIndex! + 1 : annotations.length + 1;
          if (isEditing) annotations[editingIndex!] = { context, comment };
          else annotations.push({ context, comment });
          editingIndex = null;
          const snapshot = [...annotations];
          write = slot.run(snapshot);
          if (disposed) return; // Synchronous copy transforms may terminally dispose the instance.
          captureMarkers.render(annotations);
          emitCaptureEvent(isEditing ? 'updated' : 'accepted', context);
          if (disposed) return; // CustomEvent listeners may synchronously tear down the instance.
          showSelectFeedback(context.element, isEditing ? 'updated' : 'added');
          showCaptureStatus(`Review item ${itemNumber} ${isEditing ? 'updated' : 'added'}`);
          store.state.toolbar = { ...store.state.toolbar, pendingAction: { type: 'comment' } };
          updateToolbar();
          doActivate(); // Existing-target comments can start after a completed grab.
        } finally { slot.cancel(); admission.release(); }
        // No state transitions after the asynchronous write: Finish/Dispose may run meanwhile.
        await write;
      } else {
        const htmlCleaners = store.state.options.htmlCleaners;
        const commentContext = lastSelectedContext;
        await trackExplicit(() => copyWithComment(commentContext, comment, store.state.options.maxContextLines, lifecycleRegistry, htmlCleaners, store.state.options));
        if (!disposed && store.state.active) {
          doDeactivate();
        }
      }
    },
    onCancel() {
      if (finishingCapture || disposed) return;
      if (commentModeActive) {
        if (editingIndex === null) emitCaptureEvent('skipped', lastSelectedContext ?? undefined);
        if (disposed) return; // A skipped-event listener may terminally dispose the instance.
        editingIndex = null;
        store.state.toolbar = { ...store.state.toolbar, pendingAction: { type: 'comment' } };
      } else {
        commentModeActive = false;
        annotations = [];
        if (store.state.active) {
          doDeactivate();
        }
      }
    },
  });

  // --- Close popovers on outside click ---
  function resetToolPointer(): void {
    toolPointerId = null;
    toolPointerClick = false;
    clearTimeout(toolPointerExpiry);
    toolPointerExpiry = undefined;
  }
  function handleDocumentPointerDown(e: PointerEvent): void {
    resetToolPointer(); // A new gesture always supersedes an unfinished one.
    if (e.button === 0 && e.composedPath().some(node => node instanceof Element && isAnyToolbarElement(node))) {
      toolPointerId = e.pointerId;
    }
  }
  function handleDocumentPointerUp(e: PointerEvent): void {
    const fromTool = toolPointerId !== null && toolPointerId === e.pointerId;
    resetToolPointer();
    if (!fromTool) return;
    // Native resizing can move a bottom-anchored editor away from the pointer.
    // Its resulting click may target BODY, but it is not a new outside gesture.
    toolPointerClick = true;
    // Consume only this pointerup's synchronous click; no-click/cancelled drags
    // must not exempt a later unrelated activation.
    toolPointerExpiry = setTimeout(resetToolPointer, 0);
  }
  function handleDocumentClick(e: MouseEvent): void {
    const fromTool = toolPointerClick && e.detail > 0;
    resetToolPointer(); // Keyboard/programmatic clicks never inherit pointer state.
    const target = e.target as Element | null;
    if (!target || fromTool) return;

    if (isAnyToolbarElement(target)) return;

    // Close popovers if click is outside toolbar UI
    if (historyPopover.isVisible() || actionsMenu.isVisible() || commentPopover.isVisible()) {
      closeAllPopovers();
    }
  }
  document.addEventListener('pointerdown', handleDocumentPointerDown, true);
  document.addEventListener('pointerup', handleDocumentPointerUp, true);
  document.addEventListener('pointercancel', resetToolPointer, true);
  window.addEventListener('blur', resetToolPointer);
  document.addEventListener('click', handleDocumentClick);

  // --- Toast offset helper ---
  function updateToastOffset(): void {
    if (store.state.toolbar.visible) {
      document.documentElement.style.setProperty('--point-grab-toast-bottom', TOOLBAR_TOAST_OFFSET);
    } else {
      document.documentElement.style.removeProperty('--point-grab-toast-bottom');
    }
  }

  // --- Freeze key handler (F key during selection mode) ---
  function handleFreezeKey(e: KeyboardEvent): void {
    resetToolPointer();
    if (screenGrabBusy || !store.state.options.enabled) return;
    if (e.key === 'Escape' && commentPopover.isVisible()) return;
    if (e.key === 'Escape' && (actionsMenu.isVisible() || historyPopover.isVisible())) {
      const trigger = actionsMenu.isVisible() ? 'actions' : 'history';
      closeAllPopovers();
      e.preventDefault();
      document.querySelector<HTMLButtonElement>(`[data-point-grab-btn="${trigger}"]`)?.focus();
    }
    if (e.key === 'Escape' && store.state.frozen) {
      e.preventDefault();
      doDeactivate(true);
      return;
    }
    // Escape leaves the picker (selection mode or a pending action). Queued comments are
    // kept; an open comment popover handles its own Escape.
    if (e.key === 'Escape' && store.state.active && !commentPopover.isVisible()) {
      e.preventDefault();
      store.state.toolbar = { ...store.state.toolbar, pendingAction: null };
      doDeactivate(true);
      return;
    }
    if (!pressesKey(e, (store.state.options.freezeKey || 'F').trim().toLowerCase())) return;
    const origin = (e.composedPath()[0] ?? e.target) as HTMLElement | null;
    const tag = origin?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (origin?.isContentEditable) return;

    // Allow freeze when active, or when toolbar is visible (just deactivated)
    if (!store.state.active && !store.state.toolbar.visible) return;

    e.preventDefault();

    // Re-activate if needed (user pressed 'f' right after releasing activation key)
    if (!store.state.active) {
      doActivate();
    }

    toggleFreeze();
  }
  document.addEventListener('keydown', handleFreezeKey, true);

  // --- Keyboard handler ---
  const keyboard = createKeyboardHandler({
    getActivationKey: () => store.state.options.activationKey,
    getActivationMode: () => store.state.options.activationMode,
    getKeyHoldDuration: () => store.state.options.keyHoldDuration,
    getEnableInInputs: () => store.state.options.enableInInputs,
    onActivate: doActivate,
    // Only shortcut release preserves a persistent capture/freeze; public teardown does not.
    onDeactivate: () => doDeactivate(false),
    // Toggle-mode second shortcut is an explicit suspend, unlike hold-key release.
    onSuspend: () => doDeactivate(true),
    isActive: () => store.state.active,
  });

  // Build the API object so plugins can reference it
  const api: PointGrabAPI = {
    activate: doActivate,
    deactivate: doDeactivate,

    toggle(): void {
      if (store.state.active) {
        doDeactivate();
      } else {
        doActivate();
      }
    },

    isActive(): boolean {
      return store.state.active;
    },

    setOptions(opts: Partial<PointGrabOptions>): void {
      if (disposed) return;
      store.state.options = { ...store.state.options, ...opts };
      updateToolbar(); // e.g. the freeze button's key hint
    },

    registerPlugin(plugin: Plugin): void {
      if (disposed) return;
      if (plugin.options) {
        store.state.options = { ...store.state.options, ...plugin.options };
        if (disposed) return; // Enabled subscribers can dispose during onDeactivate.
      }
      if (plugin.theme) {
        themeManager.applyOverrides(plugin.theme);
      }
      // Replacement cleanup is user code: it may dispose before new setup starts.
      pluginRegistry.unregister(plugin.name);
      if (disposed) return;
      pluginRegistry.register({
        ...plugin,
        setup: plugin.setup ? owner => {
          const cleanup = plugin.setup!(owner);
          if (!cleanup) return;
          let cleaned = false;
          const once = () => {
            if (cleaned) return;
            cleaned = true; // Cleanup may reenter unregister/dispose.
            cleanup();
          };
          // Setup may dispose before the registry can take ownership of its cleanup.
          if (disposed) { once(); return; }
          return once;
        } : undefined,
      }, api);
    },

    unregisterPlugin(name: string): void {
      if (disposed) return;
      pluginRegistry.unregister(name);
    },

    setComponentResolver(resolver: ComponentResolver): void {
      componentResolver = resolver;
    },

    setSourceResolver(resolver: SourceResolver): void {
      sourceResolver = resolver;
    },

    setElementFromPoint(fn: (x: number, y: number) => Element | null): void {
      elementFromPointFn = fn;
    },

    showToolbar(): void {
      if (disposed) return;
      store.state.toolbar = { ...store.state.toolbar, visible: true };
      toolbar.show();
      updateToolbar();
      updateToastOffset();
    },

    hideToolbar(): void {
      closeAllPopovers();
      doDeactivate(true);
      if (disposed) return; // onDeactivate may terminally dispose the instance.
      store.state.toolbar = { ...store.state.toolbar, visible: false };
      toolbar.hide();
      updateToastOffset();
    },

    setThemeMode(mode: ThemeMode): void {
      if (disposed) return;
      store.state.toolbar = { ...store.state.toolbar, themeMode: mode };
      themeManager.apply(mode);
      updateToolbar();
    },

    getHistory(): HistoryEntry[] {
      return [...store.state.toolbar.history];
    },

    clearHistory(): void {
      if (disposed) return;
      lastSelectedContext = null;
      lastSelectedElement = null;
      store.state.toolbar = { ...store.state.toolbar, history: [] };
    },

    dispose(): void {
      if (disposed) return; // Plugin cleanup may reenter public disposal.
      disposed = true;
      screenGrab.dispose();
      doDeactivate();
      resetToolPointer();
      document.removeEventListener('pointerdown', handleDocumentPointerDown, true);
      document.removeEventListener('pointerup', handleDocumentPointerUp, true);
      document.removeEventListener('pointercancel', resetToolPointer, true);
      window.removeEventListener('blur', resetToolPointer);
      document.removeEventListener('click', handleDocumentClick);
      document.removeEventListener('keydown', handleFreezeKey, true);
      keyboard.dispose();
      picker.dispose();
      overlay.dispose();
      crosshair.dispose();
      freezeOverlay.dispose();
      captureMarkers.dispose();
      disposeToast();
      disposeFeedbackStyles();
      pluginRegistry.dispose();
      closeAllPopovers();
      toolbar.dispose();
      historyPopover.dispose();
      actionsMenu.dispose();
      commentPopover.dispose();
      themeManager.dispose();
      document.documentElement.style.removeProperty('--point-grab-toast-bottom');
    },
  };

  // Start listening for keyboard shortcuts
  if (store.state.options.enabled) {
    keyboard.start();
  }

  // Toolbar starts hidden — it appears when selection mode is first activated
  store.state.toolbar = { ...store.state.toolbar, visible: false };

  // React to enabled option changes
  store.subscribe((state, key) => {
    if (key === 'options') {
      if (state.options.enabled) {
        keyboard.start();
      } else {
        keyboard.stop();
        doDeactivate(true);
      }
    }
    if (key === 'toolbar') {
      updateToastOffset();
    }
  });

  if (merged.mcpWebhook) {
    api.registerPlugin(createMcpWebhookPlugin());
  }

  return api;
}
