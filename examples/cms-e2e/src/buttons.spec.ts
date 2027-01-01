import { Locator } from '@playwright/test';
import { expect, test } from './admin';
import { signIn } from './session';

const colors = {
  waiting: 'rgb(79, 70, 229)',
  failed: 'rgb(220, 38, 38)',
  saved: 'rgb(21, 128, 61)',
  canceled: 'rgb(75, 85, 99)',
};

test('Save stays readable while it waits, fails and works', async ({
  api,
  editScreen,
}, testInfo) => {
  const { id } = await api.create({ name: 'Potluck' });
  await editScreen.open(id);
  await editScreen.name.fill('Fall potluck');

  let fail: () => void = () => undefined;
  const untilFailed = new Promise<void>((resolve) => {
    fail = resolve;
  });
  await editScreen.page.route(
    '**/api/example/**',
    async (route) => {
      await untilFailed;
      await route.fulfill({ status: 500, json: {} });
    },
    { times: 1 }
  );

  await editScreen.saveButton.click();
  await expectReadable(editScreen.saveButton, colors.waiting);
  await editScreen.page.screenshot({
    path: testInfo.outputPath('button-waiting.png'),
  });

  fail();
  await expectReadable(editScreen.saveButton, colors.failed);

  await editScreen.saveButton.click();
  await expectReadable(editScreen.saveButton, colors.saved);
});

test('Log In stays readable when it fails', async ({ page }, testInfo) => {
  await page.goto('/');
  await page
    .getByLabel('Email')
    .fill(`nobody-${testInfo.project.name}@example.com`);
  await page.getByLabel('Password').fill('not-the-password');
  const button = page.getByRole('button', { name: 'Log In', exact: true });
  await button.click();

  await expectReadable(button, colors.failed);
});

test('a canceled action leaves its button readable', async ({ page }) => {
  await signIn(page);
  await page.goto('/test-dialog');
  const button = page.getByRole('button', { name: 'Open Dialog' });
  await button.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');

  await expectReadable(button, colors.canceled);
});

/** Checks that the state's color and icon show, and that the label is clear. */
async function expectReadable(button: Locator, color: string) {
  await expect
    .poll(
      () =>
        button.evaluate((element) => {
          const icon = element.querySelector('svg')?.parentElement;
          const label = Array.from(element.childNodes).find(
            (node) => node.nodeType === Node.TEXT_NODE
          );
          if (!icon || !label) {
            return undefined;
          }
          const range = document.createRange();
          range.selectNodeContents(label);
          const text = range.getBoundingClientRect();
          const badge = icon.getBoundingClientRect();
          const style = getComputedStyle(element);
          return {
            color: style.backgroundColor,
            opacity: style.opacity,
            isCovered:
              badge.left < text.right &&
              badge.right > text.left &&
              badge.top < text.bottom &&
              badge.bottom > text.top,
          };
        }),
      // A result only shows for 750 ms.
      { intervals: [50] }
    )
    .toEqual({ color, opacity: '1', isCovered: false });
}
