import { EditScreen, expect, pdf, test } from './admin';

test('warns before a link leaves unsaved changes behind', async ({
  api,
  editScreen,
}, testInfo) => {
  const { id } = await api.create({ name: 'Choir practice' });
  await editScreen.open(id);
  await editScreen.name.fill('Choir rehearsal');

  await followMenuLink(editScreen);
  await expect(editScreen.leaveDialog).toBeVisible();
  const keepEditing = editScreen.leaveDialog.getByRole('button', {
    name: 'Keep editing',
  });
  await expect(keepEditing).toBeFocused();
  await editScreen.page.screenshot({
    path: testInfo.outputPath('leave-without-saving.png'),
  });
  await keepEditing.click();

  await expect(editScreen.leaveDialog).toBeHidden();
  await expect(editScreen.page).toHaveURL(new RegExp(id));
  await expect(editScreen.name).toHaveValue('Choir rehearsal');

  await followMenuLink(editScreen);
  await editScreen.leaveDialog
    .getByRole('button', { name: 'Leave without saving' })
    .click();
  await expect(editScreen.page).toHaveURL(/\/content-editor\/example$/);
  expect((await api.read(id))?.name).toBe('Choir practice');
});

test('warns before the back button', async ({ api, editScreen }, testInfo) => {
  const name = `Choir practice ${testInfo.project.name}`;
  await api.create({ name });
  await editScreen.openFromList(name);
  await editScreen.name.fill('Choir rehearsal');

  await editScreen.page.goBack();
  await expect(editScreen.leaveDialog).toBeVisible();
  await editScreen.page.keyboard.press('Escape');
  await expect(editScreen.leaveDialog).toBeHidden();
  await expect(editScreen.name).toHaveValue('Choir rehearsal');

  await editScreen.page.goBack();
  await editScreen.leaveDialog
    .getByRole('button', { name: 'Leave without saving' })
    .click();
  await expect(editScreen.page).toHaveURL(/\/content-editor\/example$/);
});

test('warns before the tab closes', async ({ api, editScreen }) => {
  const { id } = await api.create({ name: 'Choir practice' });
  await editScreen.open(id);
  await editScreen.name.click();
  await editScreen.name.fill('Choir rehearsal');

  const warning = editScreen.page.waitForEvent('dialog');
  await editScreen.page.close({ runBeforeUnload: true });
  const dialog = await warning;
  expect(dialog.type()).toBe('beforeunload');
  await dialog.dismiss();
  await expect(editScreen.name).toHaveValue('Choir rehearsal');
});

test('warns before signing out', async ({ api, editScreen }) => {
  const { id } = await api.create({ name: 'Choir practice' });
  await editScreen.open(id);
  await editScreen.name.fill('Choir rehearsal');

  await editScreen.openMenu();
  await editScreen.page.getByRole('button', { name: 'Sign out' }).click();
  await expect(editScreen.leaveDialog).toBeVisible();
  await editScreen.leaveDialog
    .getByRole('button', { name: 'Leave without saving' })
    .click();
  await expect(
    editScreen.page.getByRole('button', { name: 'Log In', exact: true })
  ).toBeVisible();
});

test('counts text in the page editor and a chosen file as changes', async ({
  api,
  editScreen,
}) => {
  const { id } = await api.create({ name: 'Choir practice' });
  await editScreen.open(id);
  await editScreen.content.first().click();
  await editScreen.page.keyboard.type('New');
  await followMenuLink(editScreen);
  await expect(editScreen.leaveDialog).toBeVisible();

  await editScreen.open(id);
  const fileWindow = editScreen.page.waitForEvent('filechooser');
  await editScreen.handout.getByRole('button', { name: /^Choose/ }).click();
  await (await fileWindow).setFiles(pdf('Songs.pdf'));
  await expect(editScreen.handout).toContainText('Songs.pdf');
  await followMenuLink(editScreen);
  await expect(editScreen.leaveDialog).toBeVisible();
});

test('leaves freely when nothing changed', async ({ api, editScreen }) => {
  const { id } = await api.create({ name: 'Choir practice' });
  await editScreen.open(id);
  await editScreen.name.click();
  await editScreen.content.first().click();
  await editScreen.name.fill('Choir');
  await editScreen.name.fill('Choir practice');

  await followMenuLink(editScreen);
  await expect(editScreen.page).toHaveURL(/\/content-editor\/example$/);
  await expect(editScreen.leaveDialog).toBeHidden();
});

test('leaves freely after saving', async ({ api, editScreen }) => {
  const { id } = await api.create({ name: 'Choir practice' });
  await editScreen.open(id);
  await editScreen.name.fill('Choir rehearsal');
  await editScreen.content.first().click();
  await editScreen.page.keyboard.type('Bring your folder.');
  await editScreen.saveButton.click();
  await expect(editScreen.saved).toBeVisible();

  await followMenuLink(editScreen);
  await expect(editScreen.page).toHaveURL(/\/content-editor\/example$/);
  await expect(editScreen.leaveDialog).toBeHidden();
});

test('opens a new record after saving it, without a warning', async ({
  api,
  editScreen,
}) => {
  await editScreen.page.goto('/content-editor/example');
  await editScreen.page.getByRole('link', { name: 'Create Example' }).click();
  await editScreen.name.fill('Youth night');
  await editScreen.saveButton.click();

  await expect(editScreen.page).toHaveURL(
    /\/content-editor\/example\/example_/
  );
  await expect(editScreen.saved).toBeVisible();
  await expect(editScreen.name).toHaveValue('Youth night');
  const id = new URL(editScreen.page.url()).pathname.split('/').pop() ?? '';
  expect((await api.read(id))?.name).toBe('Youth night');

  await editScreen.page.goBack();
  await expect(editScreen.page).toHaveURL(/\/content-editor\/example$/);
});

async function followMenuLink(editScreen: EditScreen) {
  await editScreen.openMenu();
  await editScreen.page.getByRole('link', { name: 'Examples' }).click();
}
