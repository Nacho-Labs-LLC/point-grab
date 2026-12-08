import { Z_INDEX_POPOVER, TOOLBAR_POPOVER_OFFSET } from '../constants';

const POPOVER_ID = '__point-grab-comment-popover__';
const STYLE_ID = '__point-grab-comment-styles__';

export interface CommentPopover {
  show(mode?: 'single' | 'multi', edit?: { comment: string; onDelete: () => void }): void;
  hide(): void;
  isVisible(): boolean;
  isPopoverElement(el: Element): boolean;
  dispose(): void;
}

export interface CommentPopoverCallbacks {
  onSubmit: (comment: string) => void;
  onCancel: () => void;
  /** Programmatic dismissal abandons editor identity, not the accepted annotation. */
  onHide?: () => void;
}

export function createCommentPopover(callbacks: CommentPopoverCallbacks): CommentPopover {
  let popover: HTMLDivElement | null = null;
  let textarea: HTMLTextAreaElement | null = null;
  let submitBtn: HTMLButtonElement | null = null;
  let deleteBtn: HTMLButtonElement | null = null;
  let onDelete: (() => void) | undefined;
  let visible = false;
  let currentMode: 'single' | 'multi' = 'single';
  let keydownHandler: ((e: KeyboardEvent) => void) | null = null;
  let invoker: HTMLElement | null = null;
  let markerId: string | undefined;
  let validation: HTMLDivElement | null = null;
  let cancelAutofocus: (() => void) | undefined;

  function scheduleAutofocus(field: HTMLTextAreaElement): void {
    cancelAutofocus?.();
    let frame = 0;
    let cancelled = false;
    let attempts = 0;
    const deadline = performance.now() + 1000;
    const cancel = () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      document.removeEventListener('focusin', cancel, true);
      document.removeEventListener('pointerdown', cancel, true);
      document.removeEventListener('keydown', cancel, true);
      field.removeEventListener('input', cancel);
      if (cancelAutofocus === cancel) cancelAutofocus = undefined;
    };
    cancelAutofocus = cancel;
    // A deliberate interaction wins over pending automatic focus, even inside the dialog.
    document.addEventListener('focusin', cancel, true);
    document.addEventListener('pointerdown', cancel, true);
    document.addEventListener('keydown', cancel, true);
    field.addEventListener('input', cancel);
    const focusWhenReady = () => {
      if (cancelled) return; // Includes callbacks already dequeued by an older show.
      if (!visible || textarea !== field || !field.isConnected || ++attempts > 60 || performance.now() >= deadline) {
        cancel();
        return;
      }
      // Two rAFs are not a rendering guarantee. Sample the actual field after the
      // visible class is applied; native focus on visibility:hidden is ignored.
      const style = getComputedStyle(field);
      if (style.visibility === 'visible' && style.display !== 'none' && field.getClientRects().length > 0) {
        cancel();
        field.focus({ preventScroll: true });
        return;
      }
      frame = requestAnimationFrame(focusWhenReady);
    };
    frame = requestAnimationFrame(focusWhenReady);
  }

  function injectStyles(): void {
    if (document.getElementById(STYLE_ID)) return;

    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #${POPOVER_ID} {
        position: fixed;
        bottom: ${TOOLBAR_POPOVER_OFFSET};
        left: 50%;
        transform: translateX(-50%);
        z-index: ${Z_INDEX_POPOVER};
        background: var(--point-grab-popover-bg, #0f172a);
        border: 1px solid var(--point-grab-popover-border, #1e293b);
        border-radius: 12px;
        box-shadow: 0 8px 24px var(--point-grab-popover-shadow, rgba(0, 0, 0, 0.5));
        width: 340px;
        max-width: calc(100vw - 24px);
        box-sizing: border-box;
        padding: 14px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        opacity: 0;
        visibility: hidden;
        transition: opacity 0.15s ease, visibility 0.15s ease;
        pointer-events: auto;
      }
      #${POPOVER_ID}.point-grab-comment-visible {
        opacity: 1;
        visibility: visible;
      }
      #${POPOVER_ID} textarea {
        width: 100%;
        min-height: 80px;
        padding: 8px 10px;
        border: 1px solid var(--point-grab-popover-border, #1e293b);
        border-radius: 8px;
        background: var(--point-grab-surface, #1e293b);
        color: var(--point-grab-popover-text, #e2e8f0);
        font: 13px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        resize: vertical;
        outline: none;
        box-sizing: border-box;
      }
      #${POPOVER_ID} textarea:focus {
        border-color: var(--point-grab-accent, #3b82f6);
      }
      #${POPOVER_ID} textarea::placeholder {
        color: var(--point-grab-text-muted, #64748b);
      }
      #${POPOVER_ID} .point-grab-comment-footer {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        margin-top: 10px;
      }
      #${POPOVER_ID} .point-grab-comment-btn {
        padding: 6px 14px;
        border: none;
        border-radius: 6px;
        font-size: 13px;
        font-weight: 500;
        cursor: pointer;
        transition: background 0.15s ease;
      }
      #${POPOVER_ID} .point-grab-comment-cancel {
        background: transparent;
        color: var(--point-grab-text-muted, #64748b);
      }
      #${POPOVER_ID} .point-grab-comment-cancel:hover {
        background: var(--point-grab-popover-hover, #1e293b);
        color: var(--point-grab-popover-text, #e2e8f0);
      }
      #${POPOVER_ID} .point-grab-comment-submit {
        background: var(--point-grab-accent, #3b82f6);
        color: #fff;
      }
      #${POPOVER_ID} .point-grab-comment-submit:hover {
        background: var(--point-grab-accent-hover, #2563eb);
      }
    `;
    document.head.appendChild(style);
  }

  function ensurePopover(): HTMLDivElement {
    if (popover) return popover;

    injectStyles();

    popover = document.createElement('div');
    popover.id = POPOVER_ID;
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', 'Add comment');

    textarea = document.createElement('textarea');
    textarea.placeholder = 'What should change about this element?';
    textarea.rows = 3;
    textarea.id = '__point-grab-comment-field__';
    const label = document.createElement('label');
    label.htmlFor = textarea.id;
    label.textContent = 'Comment';
    label.style.cssText = 'display:block;margin-bottom:6px;color:var(--point-grab-popover-text,#e2e8f0);font-size:13px';
    validation = document.createElement('div');
    validation.id = '__point-grab-comment-error__';
    validation.setAttribute('role', 'alert');
    validation.style.cssText = 'color:var(--point-grab-popover-text,#e2e8f0);font-size:13px;margin-top:6px';
    textarea.setAttribute('aria-describedby', validation.id);
    textarea.addEventListener('input', () => { validation!.textContent = ''; textarea!.removeAttribute('aria-invalid'); });

    const footer = document.createElement('div');
    footer.className = 'point-grab-comment-footer';

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'point-grab-comment-btn point-grab-comment-cancel';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      doHide();
      callbacks.onCancel();
    });

    submitBtn = document.createElement('button');
    submitBtn.className = 'point-grab-comment-btn point-grab-comment-submit';
    submitBtn.textContent = 'Copy Commented Grab';
    submitBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const comment = textarea!.value.trim();
      if (comment) {
        doHide();
        callbacks.onSubmit(comment);
      } else {
        validation!.textContent = 'Enter a comment before accepting.';
        textarea!.setAttribute('aria-invalid', 'true');
        textarea!.style.borderColor = 'var(--point-grab-accent, #3b82f6)';
        textarea!.setAttribute('placeholder', 'Please enter a comment...');
        textarea!.focus();
        setTimeout(() => {
          if (textarea) {
            textarea.style.borderColor = '';
            textarea.setAttribute('placeholder', 'What should change about this element?');
          }
        }, 2000);
      }
    });

    deleteBtn = document.createElement('button');
    deleteBtn.className = 'point-grab-comment-btn point-grab-comment-delete';
    deleteBtn.textContent = 'Delete';
    deleteBtn.addEventListener('click', event => {
      event.preventDefault(); event.stopPropagation(); doHide(); onDelete?.();
    });
    footer.appendChild(deleteBtn);
    footer.appendChild(cancelBtn);
    footer.appendChild(submitBtn);
    popover.appendChild(label);
    popover.appendChild(textarea);
    popover.appendChild(validation);
    popover.appendChild(footer);

    document.body.appendChild(popover);
    return popover;
  }

  function attachKeydownInterceptor(): void {
    if (keydownHandler) return;

    keydownHandler = (e: KeyboardEvent) => {
      // The entire editor owns its keys, including Escape from its buttons.
      if (popover?.contains(document.activeElement)) {
        e.stopImmediatePropagation();

        if (e.key === 'Escape') {
          e.preventDefault();
          doHide();
          callbacks.onCancel();
        }
      }
    };

    document.addEventListener('keydown', keydownHandler, true);
  }

  function detachKeydownInterceptor(): void {
    if (keydownHandler) {
      document.removeEventListener('keydown', keydownHandler, true);
      keydownHandler = null;
    }
  }

  function doHide(): void {
    cancelAutofocus?.();
    const restore = visible;
    visible = false;
    popover?.classList.remove('point-grab-comment-visible');
    detachKeydownInterceptor();
    if (restore) {
      const returnFocus = () => {
        if (!popover?.isConnected || visible) return;
        const marker = markerId ? document.querySelector<HTMLElement>(`[data-point-grab-marker="${markerId}"]`) : null;
        const candidate = marker ?? invoker;
        const usable = candidate?.isConnected && !candidate.closest('[hidden]') && !candidate.closest('.point-grab-toolbar-hidden');
        (usable ? candidate : document.querySelector<HTMLElement>('[data-point-grab-btn="selection"]'))?.focus({ preventScroll: true });
      };
      returnFocus();
      queueMicrotask(returnFocus); // Accept/Delete can replace or remove the invoking marker.
    }
  }

  return {
    show(mode?: 'single' | 'multi', edit?: { comment: string; onDelete: () => void }): void {
      const el = ensurePopover();
      invoker = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
      if (invoker && !invoker.closest('[data-point-grab-marker], [data-point-grab-btn]') && invoker.id !== '') invoker = null;
      markerId = invoker?.dataset.pointGrabMarker;
      validation!.textContent = '';
      textarea!.removeAttribute('aria-invalid');
      currentMode = mode ?? 'single';
      textarea!.value = edit?.comment ?? '';
      onDelete = edit?.onDelete;
      deleteBtn!.hidden = !edit;
      if (submitBtn) {
        submitBtn.textContent = currentMode === 'multi' ? 'Accept' : 'Copy Commented Grab';
      }
      const cancel = el.querySelector('.point-grab-comment-cancel');
      if (cancel) cancel.textContent = edit ? 'Cancel' : currentMode === 'multi' ? 'Skip' : 'Cancel';
      visible = true;
      void el.offsetHeight;
      el.classList.add('point-grab-comment-visible');
      attachKeydownInterceptor();
      scheduleAutofocus(textarea!);
    },

    hide(): void {
      doHide();
      callbacks.onHide?.();
    },

    isVisible(): boolean {
      return visible;
    },

    isPopoverElement(el: Element): boolean {
      if (!popover) return false;
      let current: Element | null = el;
      while (current) {
        if (current === popover || current.id === POPOVER_ID) return true;
        current = current.parentElement;
      }
      return false;
    },

    dispose(): void {
      cancelAutofocus?.();
      detachKeydownInterceptor();
      popover?.remove();
      document.getElementById(STYLE_ID)?.remove();
      popover = null;
      textarea = null;
      submitBtn = null;
      visible = false;
    },
  };
}
