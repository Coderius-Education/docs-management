import { expect, type Page } from '@playwright/test';

export const saveButton = (page: Page) =>
  page.getByRole('button', { name: 'Opslaan', exact: true });

/** Saves a page that is already in a concept: no dialog, only a quiet status. */
export async function saveInConcept(page: Page) {
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      new URL(response.url()).pathname.endsWith('/page'),
  );
  await saveButton(page).click();
  await saved;
  await expect(page.getByText(/^Opgeslagen om \d\d:\d\d$/)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

export async function openSettings(page: Page) {
  await page
    .locator('.editor-session-toolbar')
    .getByRole('button', { name: /^Instellingen/ })
    .click();
  await expect(page.getByRole('tab', { name: /^Instellingen/ })).toBeVisible();
}

export async function openSidePreview(page: Page) {
  await openSettings(page);
  await page.getByRole('tab', { name: 'Voorbeeld', exact: true }).click();
}

export async function openSaveDialog(page: Page) {
  await page.getByRole('button', { name: 'Meer acties', exact: true }).click();
  await page
    .getByRole('menuitem', { name: /Opslaan met omschrijving/ })
    .click();
}
