import { resolveFiberSource, type FiberNode as SourceFiberNode } from './source-resolver';

interface ComponentType {
  displayName?: string;
  name?: string;
  render?: ComponentType;
  type?: ComponentType;
}

interface FiberNode extends SourceFiberNode {
  tag: number;
  type: ComponentType | string | null;
  return: FiberNode | null;
  stateNode: Element | null;
  _debugOwner?: FiberNode | null;
}

// React fiber tag constants
const FUNCTION_COMPONENT = 0;
const CLASS_COMPONENT = 1;
const FORWARD_REF = 11;
const MEMO_COMPONENT = 14;
const SIMPLE_MEMO_COMPONENT = 15;

interface ComponentResult {
  name: string | null;
  hostElement: Element | null;
  stack: Array<{ name: string; hostElement: Element | null; source: ReturnType<typeof resolveFiberSource> }>;
}

function getFiber(element: Element): FiberNode | null {
  for (const key in element) {
    if (key.startsWith('__reactFiber$') || key.startsWith('__reactInternalInstance$')) {
      return (element as unknown as Record<string, unknown>)[key] as FiberNode ?? null;
    }
  }
  return null;
}

function getComponentName(fiber: FiberNode): string | null {
  let type = fiber.type;
  if (!type || typeof type === 'string') return null;
  while (type) {
    const name = type.displayName || type.name;
    if (name) return name;
    type = type.render || type.type || null;
  }
  return null;
}

function isComponentFiber(fiber: FiberNode): boolean {
  return fiber.tag === FUNCTION_COMPONENT || fiber.tag === CLASS_COMPONENT ||
    fiber.tag === FORWARD_REF || fiber.tag === MEMO_COMPONENT || fiber.tag === SIMPLE_MEMO_COMPONENT;
}

function findHostElement(fiber: FiberNode): Element | null {
  // This follows DOM ancestors, not children; function fibers usually have none.
  // Frame locations are resolved directly from their own fiber, never this fallback.
  let current: FiberNode | null = fiber;
  while (current) {
    if (current.stateNode instanceof Element) return current.stateNode;
    current = current.return;
  }
  return null;
}

export function resolveComponent(element: Element): ComponentResult {
  const fiber = getFiber(element);
  if (!fiber) return { name: null, hostElement: null, stack: [] };

  const stack: ComponentResult['stack'] = [];
  const seen = new Set<FiberNode>();

  // Walk up the fiber tree collecting component boundaries
  let current: FiberNode | null = fiber;
  while (current) {
    if (isComponentFiber(current) && !seen.has(current)) {
      seen.add(current);
      const name = getComponentName(current);
      if (name) {
        stack.push({
          name,
          hostElement: findHostElement(current),
          source: resolveFiberSource(current),
        });
      }
    }
    current = current.return;
  }

  const closest = stack.length > 0 ? stack[0] : { name: null, hostElement: null };

  return {
    name: closest.name,
    hostElement: closest.hostElement,
    stack,
  };
}
