import { expect, pdf, test } from './admin';

test('saves yes or no, a time and a file', async ({
  api,
  editScreen,
}, testInfo) => {
  const name = `Easter breakfast ${testInfo.project.name}`;
  const { id } = await api.create({ name });
  await editScreen.open(id);
  await editScreen.page.screenshot({
    path: testInfo.outputPath('new-fields-empty.png'),
  });

  // A tap on the explanation works as well as one on the box.
  await editScreen.page
    .getByText('Visitors can see this page.')
    .click({ force: true });
  await expect(editScreen.showOnWebsite).toBeChecked();
  await editScreen.startTime.fill('18:30');
  const fileWindow = editScreen.page.waitForEvent('filechooser');
  await editScreen.handout
    .getByRole('button', { name: /^Choose a PDF/ })
    .click();
  await (await fileWindow).setFiles(pdf('Menu #1.pdf'));
  await expect(editScreen.handout).toContainText('Uploads when you save.');
  await editScreen.saveButton.click();
  await expect(editScreen.saved).toBeVisible();

  await editScreen.open(id);
  await expect(editScreen.showOnWebsite).toBeChecked();
  await expect(editScreen.startTime).toHaveValue('18:30');
  const link = editScreen.handout.getByRole('link', { name: 'Menu #1.pdf' });
  const href = (await link.getAttribute('href')) ?? '';
  const file = await fetch(href);
  expect(file.headers.get('content-type')).toBe('application/pdf');
  expect(await file.text()).toContain('%PDF-1.4');
  await editScreen.page.screenshot({
    path: testInfo.outputPath('new-fields-filled.png'),
  });

  const nextFileWindow = editScreen.page.waitForEvent('filechooser');
  await editScreen.handout
    .getByRole('button', { name: 'Replace Handout' })
    .click();
  await (await nextFileWindow).setFiles(pdf('Menu 2.pdf'));
  await editScreen.saveButton.click();
  await expect(editScreen.saved).toBeVisible();
  expect((await api.read(id))?.handout?.key).toMatch(/Menu 2\.pdf$/);

  await editScreen.page.goto('/content-editor/example');
  const row = editScreen.page
    .getByRole('row')
    .or(editScreen.page.getByRole('listitem'))
    .filter({ hasText: name });
  await expect(row).toContainText('Yes');
  await expect(row).toContainText('6:30 PM');

  await editScreen.open(id);
  await editScreen.handout
    .getByRole('button', { name: 'Remove Handout' })
    .click();
  await expect(editScreen.handout).toContainText('No file yet');
  await expect(
    editScreen.handout.getByRole('button', { name: /^Choose/ })
  ).toBeFocused();
  await editScreen.showOnWebsite.uncheck();
  await editScreen.startTime.fill('');
  await editScreen.saveButton.click();
  await expect(editScreen.saved).toBeVisible();
  expect(await api.read(id)).toMatchObject({
    isPublished: false,
    startTime: null,
    handout: null,
  });
});

test('works with the keyboard alone', async ({ api, editScreen }, testInfo) => {
  const { id } = await api.create({ name: 'Easter breakfast' });
  await editScreen.open(id);
  const { keyboard } = editScreen.page;

  await editScreen.name.focus();
  await keyboard.press('Tab');
  await expect(editScreen.showOnWebsite).toBeFocused();
  await keyboard.press('Space');
  await expect(editScreen.showOnWebsite).toBeChecked();

  await keyboard.press('Tab');
  await expect(editScreen.startTime).toBeFocused();
  await keyboard.type('0630PM');
  await expect(editScreen.startTime).toHaveValue('18:30');

  const chooseButton = editScreen.handout.getByRole('button', {
    name: /^Choose/,
  });
  while (!(await chooseButton.evaluate((el) => el.matches(':focus')))) {
    await keyboard.press('Tab');
  }
  await editScreen.page.screenshot({
    path: testInfo.outputPath('keyboard-focus.png'),
  });
  const fileWindow = editScreen.page.waitForEvent('filechooser');
  await keyboard.press('Enter');
  await (await fileWindow).setFiles(pdf('Menu.pdf'));

  await editScreen.saveButton.focus();
  await keyboard.press('Enter');
  await expect(editScreen.saved).toBeVisible();
  await expect(editScreen.saveButton).toBeFocused();
  expect(await api.read(id)).toMatchObject({
    isPublished: true,
    startTime: '18:30',
  });
});

test('asks to finish a half-typed time', async ({ api, editScreen }) => {
  const { id } = await api.create({ name: 'Vespers', startTime: '18:30' });
  await editScreen.open(id);

  await editScreen.startTime.focus();
  await editScreen.page.keyboard.press('Delete');
  await editScreen.saveButton.click();

  await expect(editScreen.startTime).toHaveAccessibleDescription(
    'Finish filling this in, or clear it.'
  );
  expect((await api.read(id))?.startTime).toBe('18:30');
});

test('refuses the wrong kind of file', async ({ api, editScreen }) => {
  const { id } = await api.create({ name: 'Vespers' });
  await editScreen.open(id);

  const fileWindow = editScreen.page.waitForEvent('filechooser');
  await editScreen.handout.getByRole('button', { name: /^Choose/ }).click();
  await (
    await fileWindow
  ).setFiles({
    name: 'Notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Notes'),
  });

  await expect(editScreen.handout.getByRole('alert')).toHaveText(
    'That kind of file can’t be used here. Choose a PDF.'
  );
  await expect(editScreen.handout).toContainText('No file yet');
});
