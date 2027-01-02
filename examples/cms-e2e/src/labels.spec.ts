import { expect, test } from './admin';
import { findCoveredText, waitForAnimations } from './measure';

test('a label never covers what its field shows', async ({
  editScreen: { page },
}, testInfo) => {
  await page.goto('/field-types');
  const visibleName = (label: string) =>
    page.locator('span[aria-hidden]').getByText(label, { exact: true });
  await expect(visibleName('Nickname')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('field-types.png') });
  expect(await findCoveredText(page)).toEqual([]);

  // an empty text field still has its name where the text goes
  await expect(visibleName('Nickname')).toHaveCSS('opacity', '1');
  await expect(visibleName('Seats')).toHaveCSS('opacity', '1');

  // also after something was filled in and taken out again
  const date = page.getByLabel('Publish date');
  await date.fill('2027-01-02');
  await page.getByLabel('Seats', { exact: true }).fill('0');
  await page.getByLabel('Nickname').fill('Al');
  await page.getByLabel('Nickname').blur();
  await waitForAnimations(page);
  expect(await findCoveredText(page)).toEqual([]);
  await date.fill('');
  await date.blur();
  await waitForAnimations(page);
  expect(await findCoveredText(page)).toEqual([]);
});
