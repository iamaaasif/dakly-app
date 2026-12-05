import type { Page } from '@playwright/test';

// A route with a loading.tsx streams its real content into a hidden `S:` container and swaps it in
// after the load event. Until then the text exists twice, so a strict getByText fails. The app keeps
// a live connection open, so waiting for 'networkidle' is not a valid way to wait either.
async function waitForPageReady(page: Page) {
  await page.waitForFunction(
    () =>
      document.querySelectorAll('div[hidden][id^="S:"]').length === 0 &&
      document.querySelectorAll('[aria-busy="true"]').length === 0,
  );
}

export async function openPage(page: Page, path: string) {
  await page.goto(path);
  await waitForPageReady(page);
}
