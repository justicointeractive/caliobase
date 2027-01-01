import AxeBuilder from '@axe-core/playwright';
import { Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from './admin';
import { send } from './api';
import { token } from './session';

const longName =
  'Wednesday evening community supper and choir rehearsal in the fellowship hall';
const unbrokenName = 'Supper'.repeat(13);

/** The phone widths a list has to work at, or the computer's own. */
function widths(testInfo: TestInfo) {
  return testInfo.project.name === 'phone' ? [320, 390] : [1280];
}

test('each record can be recognized and opened', async ({
  api,
  editScreen: { page },
}, testInfo) => {
  const suffix = testInfo.project.name;
  const names = [`${longName} ${suffix}`.slice(0, 80), unbrokenName, 'Potluck'];
  const ids: string[] = [];
  for (const name of names) {
    const values = { name, isPublished: true, startTime: '18:30' };
    ids.push((await api.create(values)).id);
  }

  for (const width of widths(testInfo)) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/content-editor/example');
    const isPhone = width < 768;
    const list = page.getByRole(isPhone ? 'listitem' : 'row');

    for (const name of names) {
      const record = list.filter({ hasText: name }).first();
      await expect(record).toContainText('Yes');
      await expect(record).toContainText('6:30 PM');
      if (isPhone) {
        expect(await readWidth(record.getByText(name))).toBeGreaterThan(200);
      }
    }
    await expect(page.getByRole('table')).toHaveCount(isPhone ? 0 : 1);
    await expectNoSidewaysScroll(page, width);
    await page.screenshot({ path: testInfo.outputPath(`list-${width}.png`) });

    if (isPhone) {
      await expectAccessible(page);
      await page.getByRole('button', { name: names[0] }).click();
    } else {
      await page.getByRole('cell', { name: names[0] }).click();
    }
    await expect(page).toHaveURL(new RegExp(`/example/${ids[0]}$`));
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue(
      names[0]
    );
  }
});

test('a record opens with the keyboard', async ({
  api,
  editScreen: { page },
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'the table did not change');
  const { id } = await api.create({ name: 'Keyboard supper' });
  await page.goto('/content-editor/example');

  await page.getByRole('button', { name: 'Keyboard supper' }).focus();
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(new RegExp(`/example/${id}$`));
});

test('pages through a list, and starts the next list on page 1', async ({
  api,
  editScreen,
}, testInfo) => {
  const { page } = editScreen;
  for (let index = 0; index < 11; index++) {
    await api.create({ name: `Meeting ${index + 1}` });
  }
  const name = `Paging ${testInfo.project.name}`;
  await send('POST', 'topic', token(), { name });

  for (const width of widths(testInfo)) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/content-editor/example');
    await page.getByRole('button', { name: /items per page/ }).click();
    await page.getByRole('option', { name: 'show 10 items per page' }).click();
    await expect(page.getByText(/^Page 1 of [2-9]$/)).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Previous page' })
    ).toBeDisabled();

    const next = page.getByRole('button', { name: 'Next page' });
    await next.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`paging-${width}.png`) });
    await next.click();
    await expect(page.getByText(/^Page 2 of [2-9]$/)).toBeVisible();
    await expectNoSidewaysScroll(page, width);

    await editScreen.openMenu();
    await page.getByRole('link', { name: 'Topics' }).click();
    await expect(page.getByText(/^Page 1 of/)).toBeVisible();
    await expect(page.getByText(name).first()).toBeVisible();
  }
});

test('an empty list offers to create a record', async ({
  editScreen: { page },
}, testInfo) => {
  await page.route('**/api/topic?*', (route) =>
    route.fulfill({ json: { items: [], count: 0 } })
  );

  for (const width of widths(testInfo)) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/content-editor/topic');
    await expect(page.getByText('No Topics Found')).toBeVisible();
    await expectNoSidewaysScroll(page, width);
    await page.screenshot({ path: testInfo.outputPath(`empty-${width}.png`) });

    await page.getByRole('button', { name: 'Create Topic' }).click();
    await expect(page).toHaveURL(/\/topic\/create$/);
  }
});

test('the list of users shows who each person is', async ({
  editScreen: { page },
}, testInfo) => {
  for (const width of widths(testInfo)) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/users');
    const person = page
      .getByRole(width < 768 ? 'listitem' : 'row')
      .filter({ hasText: 'owner' });
    await expect(person.first()).toContainText('@');
    await expectNoSidewaysScroll(page, width);
    await page.screenshot({ path: testInfo.outputPath(`users-${width}.png`) });
  }
});

test('searching for a record to link fits the screen', async ({
  api,
  editScreen,
}, testInfo) => {
  const { page } = editScreen;
  const name = `Search for ${longName} ${testInfo.project.name}`;
  await send('POST', 'topic', token(), { name });
  const { id } = await api.create({ name: 'Concert' });

  for (const width of widths(testInfo)) {
    await page.setViewportSize({ width, height: 844 });
    await editScreen.open(id);
    await page.getByRole('button', { name: /^Topic/ }).click();
    await page.getByPlaceholder('Search...').fill('search for wednesday');
    const option = page.getByRole('option', { name });
    await expect(option).toBeVisible();
    const box = await option.boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? width)).toBeLessThanOrEqual(width);
    await expectNoSidewaysScroll(page, width);
    await page.screenshot({ path: testInfo.outputPath(`search-${width}.png`) });
    await option.click();
    await expect(page.getByRole('button', { name: /^Topic/ })).toContainText(
      name
    );
  }
});

async function readWidth(text: Locator) {
  return (await text.boundingBox())?.width ?? 0;
}

async function expectNoSidewaysScroll(page: Page, width: number) {
  const tooWide = await page.evaluate(() =>
    Array.from(document.querySelectorAll('*'))
      .filter((element) => {
        const { overflowX } = getComputedStyle(element);
        const canScroll =
          element === document.documentElement ||
          overflowX === 'auto' ||
          overflowX === 'scroll';
        return canScroll && element.scrollWidth > element.clientWidth + 1;
      })
      .map((element) => element.outerHTML.slice(0, 200))
  );
  expect(tooWide).toEqual([]);
  // A phone zooms out when something is wider than its screen.
  expect(await page.evaluate(() => window.innerWidth)).toBe(width);
}

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .include('ul[role="list"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map(({ id }) => id)).toEqual([]);
}
