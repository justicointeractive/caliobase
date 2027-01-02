import AxeBuilder from '@axe-core/playwright';
import { Page } from '@playwright/test';
import { expect, pdf, test } from './admin';

test('the edit screen has no known accessibility problems', async ({
  api,
  editScreen,
}) => {
  const { id } = await api.create({ name: 'Bible study' });
  await editScreen.open(id);
  await expectAccessible(editScreen.page);

  const fileWindow = editScreen.page.waitForEvent('filechooser');
  await editScreen.handout.getByRole('button', { name: /^Choose/ }).click();
  await (await fileWindow).setFiles(pdf('Guide.pdf'));
  await editScreen.name.fill('Bi');
  await editScreen.saveButton.click();
  await expect(editScreen.problem).toBeVisible();
  await expect(editScreen.saveButton).not.toHaveAttribute(
    'aria-disabled',
    'true'
  );
  await expectAccessible(editScreen.page);

  await editScreen.name.fill('Bible study');
  await editScreen.saveButton.click();
  await expect(editScreen.saved).toBeVisible();
  await expect(editScreen.saveButton).not.toHaveAttribute(
    'aria-disabled',
    'true'
  );
  await expectAccessible(editScreen.page);

  await editScreen.name.fill('Bible class');
  await editScreen.openMenu();
  await editScreen.page.getByRole('link', { name: 'Examples' }).click();
  await expect(editScreen.leaveDialog).toBeVisible();
  await expectAccessible(editScreen.page);

  await editScreen.leaveDialog
    .getByRole('button', { name: 'Keep editing' })
    .click();
  await editScreen.deleteButton.click();
  await expect(editScreen.deleteDialog).toBeVisible();
  await expectAccessible(editScreen.page);
});

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    violations.map(({ id, nodes }) => ({
      id,
      targets: nodes.map(({ target }) => target.join(' ')),
    }))
  ).toEqual([]);
}
