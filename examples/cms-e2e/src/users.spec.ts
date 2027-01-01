import { EditScreen, expect, test, token } from './admin';
import { createMember } from './members';

test('says why a change to a user failed', async ({ page, editScreen }) => {
  const member = await createMember(token());
  await editScreen.page.goto(
    `/users/${member.organizationId}:${member.userId}`
  );
  await page.getByText('manager', { exact: true }).click();

  await page.context().setOffline(true);
  await editScreen.saveButton.click();
  await expect(editScreen.problem).toContainText('The connection was lost.');
  await followUsersLink(editScreen);
  await expect(editScreen.leaveDialog).toBeVisible();
  await editScreen.leaveDialog
    .getByRole('button', { name: 'Keep editing' })
    .click();

  await page.context().setOffline(false);
  await editScreen.saveButton.click();
  await expect(page).toHaveURL(/\/users$/);
  await expect(editScreen.leaveDialog).toBeHidden();
  expect(await member.readRoles()).toEqual(['writer', 'manager']);
});

async function followUsersLink(editScreen: EditScreen) {
  await editScreen.openMenu();
  await editScreen.page.getByRole('link', { name: 'Users' }).click();
}
