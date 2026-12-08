import type { Page, Request, Response } from '@playwright/test';
export function observeResponses(
  page: Page,
  observe: (response: Response) => Promise<void>,
  accepts?: (request: Request) => boolean,
): (() => Promise<void>) & { drain: () => Promise<void> };
