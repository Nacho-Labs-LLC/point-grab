export type ThemeMode = 'dark' | 'light' | 'system';

export type PendingAction =
  | { type: 'copy-element' }
  | { type: 'copy-styles' }
  | { type: 'copy-html' }
  | { type: 'comment' };

/** PNG data is base64 without a data URL prefix. width/height are PNG pixels;
 * current-page region is document CSS coordinates/dimensions (including scroll). */
export interface ScreenGrab {
  mimeType: 'image/png';
  data: string;
  width: number;
  height: number;
  region: { x: number; y: number; width: number; height: number };
  comment: string;
}

export interface Annotation {
  context: ElementContext;
  comment: string;
}

/** Serializable subset of ElementContext — no live DOM reference. */
/** Screenshot metadata kept in local history (the PNG itself is not retained). */
export type ScreenGrabSummary = Omit<ScreenGrab, 'data'>;

export interface HistoryContext {
  screenGrab?: ScreenGrabSummary;
  html: string;
  componentName: string | null;
  filePath: string | null;
  line: number | null;
  column: number | null;
  componentStack: ComponentStackEntry[];
  selector: string;
  cssClasses: string[];
  textContent: string | null;
  ariaLabel: string | null;
  role: string | null;
  elementDescription: string | null;
}

export interface HistoryEntry {
  id: string;
  context: HistoryContext;
  snippet: string;
  timestamp: number;
}

export interface ToolbarState {
  visible: boolean;
  themeMode: ThemeMode;
  history: HistoryEntry[];
  pendingAction: PendingAction | null;
}

/** A filter function that returns true if the class should be kept. */
export type ClassFilter = (className: string) => boolean;

/** A regex/replacer pair for cleaning framework-specific attributes from HTML. */
export type HtmlCleaner = { pattern: RegExp; replacement: string };

/** Generated context only; full user instructions are never charged or truncated. */
export interface ContextFormatOptions {
  /** UTF-16 character budget. Default 12000; finite values clamp to at least 256.
   * Very large batches also reserve the minimum numbered-id/omission scaffolding. */
  maxContextChars?: number;
  /** Nearest component frames. Default 3. */
  maxComponentFrames?: number;
  /** HTML preview character cap. Default 800. Copy HTML is unaffected. */
  maxHtmlPreviewChars?: number;
}

export interface PointGrabOptions extends ContextFormatOptions {
  /**
   * Keyboard shortcut to activate: one key plus optional Ctrl/Meta(Cmd)/Alt(Option)/Shift,
   * e.g. "Ctrl+Shift+X" or "Alt+G". Modifiers must match exactly.
   * Default: "Ctrl+B" (all platforms)
   */
  activationKey: string;
  /** Single key that toggles Freeze while selecting or while the toolbar is shown. Default: "F" */
  freezeKey: string;
  /** Whether activation requires hold or toggle. Default: 'hold' */
  activationMode: 'hold' | 'toggle';
  /** Milliseconds to hold before activating in hold mode. Default: 0 */
  keyHoldDuration: number;
  /** Max lines of HTML to include in copied context. Default: 20 */
  maxContextLines: number;
  /** Master on/off switch. Default: true */
  enabled: boolean;
  /** Allow activation while focused in input/textarea. Default: false */
  enableInInputs: boolean;
  /** Only activate in dev mode. Default: true */
  devOnly: boolean;
  /** Show the floating mini toolbar. Default: true */
  showToolbar: boolean;
  /** Theme mode for all UI. Default: 'dark' */
  themeMode: ThemeMode;
  /** Auto-register MCP webhook plugin to POST grabs to localhost:3456. Default: true */
  mcpWebhook: boolean;
  /** Array of filter functions for CSS class filtering. Framework adapters inject their own. */
  classFilters: ClassFilter[];
  /** Array of regex/replacer pairs for cleaning framework attrs from HTML. */
  htmlCleaners: HtmlCleaner[];
}

export interface ComponentStackEntry {
  name: string;
  filePath: string | null;
  line: number | null;
  column: number | null;
}

export interface ElementContext {
  screenGrab?: ScreenGrab;
  element: Element;
  html: string;
  componentName: string | null;
  filePath: string | null;
  line: number | null;
  column: number | null;
  componentStack: ComponentStackEntry[];
  selector: string;
  cssClasses: string[];
  textContent: string | null;
  ariaLabel: string | null;
  role: string | null;
  elementDescription: string | null;
}

export interface PluginHooks {
  /** Explicit image send. Resolve only after transport acknowledgement; reject on failure. */
  onScreenGrab?: (context: ElementContext, snippet: string) => Promise<void>;
  onActivate?: () => void;
  onDeactivate?: () => void;
  onElementHover?: (element: Element) => void;
  onElementSelect?: (context: ElementContext) => void;
  onBeforeCopy?: (context: ElementContext) => void;
  onCopySuccess?: (text: string, context: ElementContext, prompt?: string) => void;
  onCopyError?: (error: Error) => void;
  transformCopyContent?: (text: string, context: ElementContext) => string;
}

export interface Theme {
  overlayBorderColor: string;
  overlayBgColor: string;
  labelBgColor: string;
  labelTextColor: string;
  toastBgColor: string;
  toastTextColor: string;
  toolbarBgColor: string;
  toolbarTextColor: string;
  toolbarAccentColor: string;
  popoverBgColor: string;
  popoverTextColor: string;
  popoverBorderColor: string;
}

export interface Plugin {
  name: string;
  hooks?: PluginHooks;
  theme?: Partial<Theme>;
  options?: Partial<PointGrabOptions>;
  setup?: (api: PointGrabAPI) => PluginCleanup | void;
}

export type PluginCleanup = () => void;

export type ComponentResolver = (element: Element) => {
  name: string | null;
  hostElement: Element | null;
  stack?: Array<{
    name: string;
    hostElement: Element | null;
    /** Recorded component source. Explicit null means unknown; do not borrow a host location. */
    source?: ReturnType<SourceResolver>;
  }>;
} | null;

export type SourceResolver = (element: Element) => {
  filePath: string | null;
  line: number | null;
  column: number | null;
} | null;

export interface PointGrabAPI {
  activate(): void;
  deactivate(): void;
  toggle(): void;
  isActive(): boolean;
  setOptions(opts: Partial<PointGrabOptions>): void;
  registerPlugin(plugin: Plugin): void;
  unregisterPlugin(name: string): void;
  setComponentResolver(resolver: ComponentResolver): void;
  setSourceResolver(resolver: SourceResolver): void;
  setElementFromPoint(fn: (x: number, y: number) => Element | null): void;
  showToolbar(): void;
  hideToolbar(): void;
  setThemeMode(mode: ThemeMode): void;
  getHistory(): HistoryEntry[];
  clearHistory(): void;
  dispose(): void;
}
/** Canonical snapshot emitted as `point-grab:capture-session` on window. */
export interface CaptureSessionEventDetail {
  action: 'accepted' | 'skipped' | 'updated' | 'ended';
  annotationCount: number;
  annotations: Annotation[];
  target?: ElementContext;
}
