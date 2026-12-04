import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';

const importId = '00000000-0000-4000-8000-000000000008';
const amountColumn = 'CounterSalePaidAmountInTaka'.repeat(4);
const header = `Sale reference,Sale date,${amountColumn},Phone\n`;
const csv = `${header}POS-01,2026-11-30,1250.50,01710106009\nPOS-02,2026-11-30,100,123`;

export async function capturePosCsv(page, origin, capture) {
  const createUrl = `${origin}/api/pos-imports`;
  const uploadUrl = `${origin}/api/rev-6-pos-upload`;
  const previewUrl = `${createUrl}/${importId}/preview`;
  const session = (route) => ({
    'x-session-context': route.request().headers()['x-session-context'] ?? '',
  });
  await page.route(createUrl, (route) =>
    route.fulfill({ status: 201, json: { importId, uploadUrl }, headers: session(route) }),
  );
  await page.route(uploadUrl, (route) => route.fulfill({ status: 204 }));
  await page.route(previewUrl, (route) =>
    route.fulfill({
      headers: session(route),
      json: {
        counts: { new: 0, linked: 1, already_imported: 0, conflict: 0, invalid: 1 },
        rows: [
          { rowNumber: 2, result: 'linked' },
          { rowNumber: 3, result: 'invalid', message: 'Enter a valid Bangladesh mobile number.' },
        ],
      },
    }),
  );

  await page.goto(`${origin}/contacts`);
  await page.getByRole('heading', { name: "You don't have any contact yet" }).waitFor();
  await page.getByRole('button', { name: 'Add contact', exact: true }).first().click();
  await page.getByRole('button', { name: /Import POS sales CSV/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Import POS sales CSV' });
  const next = dialog.getByRole('button', { name: 'Continue' });
  const picker = dialog.getByLabel('POS sales CSV');
  await capture('pos-csv-upload-empty', dialog.getByText('Choose a file or drag it here'));
  assert.equal(await next.isDisabled(), true);

  const choose = (content) =>
    picker.setInputFiles({
      name: 'counter-sales.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(content),
    });
  await choose(header);
  await dialog
    .getByRole('alert')
    .filter({ hasText: 'This file has no sales under its column names.' })
    .waitFor();
  assert.equal(await next.isDisabled(), true);
  await choose(csv);
  await dialog
    .getByRole('status')
    .filter({ hasText: /2 rows · 4 columns/ })
    .waitFor();
  const upload = page.waitForRequest(
    (request) => request.url() === uploadUrl && request.method() === 'PUT',
  );
  await next.click();
  assert.equal((await upload).postData(), csv);

  const preview = dialog.getByRole('button', { name: 'Preview sales' });
  const amount = dialog.getByRole('combobox', { name: 'Amount', exact: true });
  await preview.click();
  await dialog.getByText('Choose the amount column.', { exact: true }).waitFor();
  await amount.selectOption({ label: amountColumn });
  assert.equal(
    await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    true,
  );
  await capture('pos-csv-mapping', preview);

  const request = page.waitForRequest(
    (request) => request.url() === previewUrl && request.method() === 'POST',
  );
  await preview.click();
  assert.deepEqual((await request).postDataJSON(), {
    mapping: { reference: 0, soldAt: 1, total: 2, phone: 3 },
  });
  const reconciliation = dialog.getByRole('table', { name: 'Sale reconciliation' });
  await reconciliation.getByText('Invalid row', { exact: true }).waitFor();
  await capture('pos-csv-preview', reconciliation.getByText('Matches a customer', { exact: true }));
  await dialog.getByRole('button', { name: 'Back', exact: true }).click();
  assert.equal(await amount.inputValue(), '2');
}
