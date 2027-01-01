import { EditScreen, expect, test } from './admin';
import { send } from './api';
import { createMember } from './members';
import { expireSession, signIn, token } from './session';

const listUrl = /\/content-editor\/example$/;

async function createTopic(name: string) {
  const body = { name };
  const { item } = await send<{ item: { id: string } }>(
    'POST',
    'topic',
    token(),
    body
  );
  return item;
}

test('keeps the page when the connection is lost', async ({
  api,
  context,
  editScreen,
}, testInfo) => {
  const { id } = await api.create({ name: 'Bake sale' });
  await editScreen.open(id);
  await editScreen.name.fill('Spring bake sale');

  await context.setOffline(true);
  await editScreen.delete();
  await expect(editScreen.deleteDialog).toBeHidden();
  await expect(editScreen.problem).toContainText(
    'This example may not have been deleted'
  );
  await expect(editScreen.problem).toBeFocused();
  await expect(editScreen.name).toHaveValue('Spring bake sale');
  await editScreen.page.screenshot({
    path: testInfo.outputPath('delete-connection-lost.png'),
  });

  await context.setOffline(false);
  await editScreen.delete();
  await expect(editScreen.page).toHaveURL(listUrl);
  await expect(editScreen.leaveDialog).toBeHidden();
  expect(await api.read(id)).toBeNull();
});

test('deletes after signing in again', async ({ api, page }) => {
  const { id } = await api.create({ name: 'Bake sale' });
  // Password sign-ins are limited for each person, so this one is new.
  const writer = await createMember('writer');
  await signIn(page, writer.token);
  const editScreen = new EditScreen(page);
  await editScreen.open(id);
  await editScreen.name.fill('Spring bake sale');
  await expireSession(page, writer.token);

  await editScreen.delete();
  await expect(editScreen.problem).toContainText('You’ve been signed out.');
  await editScreen.problem
    .getByRole('button', { name: 'Sign in again' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Sign in again' });
  await dialog.getByLabel('Password').fill(writer.password);
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();

  await expect(editScreen.problem).toContainText(
    'This example hasn’t been deleted yet.'
  );
  await expect(editScreen.name).toHaveValue('Spring bake sale');
  expect(await api.read(id)).not.toBeNull();
  await editScreen.delete();
  await expect(page).toHaveURL(listUrl);
  expect(await api.read(id)).toBeNull();
});

test('says when the person may not delete a record', async ({ page }) => {
  const topic = await createTopic('Music');
  const guest = await createMember('guest');
  await signIn(page, guest.token);
  const editScreen = new EditScreen(page);
  await editScreen.openTopic(topic.id);

  await editScreen.delete();

  await expect(editScreen.problem).toContainText('This topic wasn’t deleted');
  await expect(editScreen.problem).toContainText(
    'Your account isn’t allowed to delete it.'
  );
});

test('says when other records still use a record', async ({
  api,
  editScreen,
}, testInfo) => {
  const topic = await createTopic('Music');
  const { id } = await api.create({ name: 'Concert', topic });
  await editScreen.openTopic(topic.id);
  await editScreen.name.fill('Church music');

  await editScreen.delete();

  await expect(editScreen.problem).toContainText(
    'Something else on this website still uses it.'
  );
  await expect(editScreen.name).toHaveValue('Church music');
  await editScreen.page.screenshot({
    path: testInfo.outputPath('delete-in-use.png'),
  });

  await api.remove(id);
  await editScreen.delete();
  await expect(editScreen.page).toHaveURL(/\/content-editor\/topic$/);
});

test('keeps the page after a server error', async ({ api, editScreen }) => {
  const { id } = await api.create({ name: 'Bake sale' });
  await editScreen.open(id);
  await editScreen.name.fill('Spring bake sale');
  await editScreen.page.route(
    '**/api/example/**',
    (route) =>
      route.fulfill({
        status: 500,
        json: { statusCode: 500, message: 'Internal server error' },
      }),
    { times: 1 }
  );

  await editScreen.delete();

  await expect(editScreen.problem).toContainText('This example wasn’t deleted');
  await expect(editScreen.problem).toContainText(
    'Something went wrong on the website’s side.'
  );
  await expect(editScreen.name).toHaveValue('Spring bake sale');
});

test('says when the record was already deleted', async ({
  api,
  editScreen,
}) => {
  const { id } = await api.create({ name: 'Bake sale' });
  await editScreen.open(id);
  await editScreen.name.fill('Spring bake sale');
  await api.remove(id);

  await editScreen.delete();
  await expect(editScreen.problem).toContainText(
    'This example was already deleted'
  );
  await expect(editScreen.name).toHaveValue('Spring bake sale');
});

test('says when a record without a version was already deleted', async ({
  editScreen,
}) => {
  const topic = await createTopic('Music');
  await editScreen.openTopic(topic.id);
  await send('DELETE', `topic/${topic.id}`, token());

  await editScreen.delete();

  await expect(editScreen.problem).toContainText(
    'This topic was already deleted'
  );
});

test('does not delete what someone else just changed', async ({
  api,
  editScreen,
}, testInfo) => {
  const { id } = await api.create({ name: 'Bake sale' });
  await editScreen.open(id);
  await api.update(id, { name: 'Bake sale, now in May' });

  await editScreen.delete();
  await expect(editScreen.problem).toContainText(
    'Someone changed it after you opened it.'
  );
  await editScreen.page.screenshot({
    path: testInfo.outputPath('delete-changed.png'),
  });
  expect(await api.read(id)).not.toBeNull();

  // Trying again without looking is refused again.
  await editScreen.delete();
  await expect(editScreen.deleteDialog).toBeHidden();
  expect(await api.read(id)).not.toBeNull();

  // Nothing was typed, so there are no changes to discard.
  const load = editScreen.problem.getByRole('button', {
    name: /load it here/i,
  });
  await expect(load).toHaveText('Load it here');
  await editScreen.name.fill('Spring bake sale');
  await expect(load).toHaveText('Discard my changes and load it here');
  await editScreen.name.fill('Bake sale');
  await expect(load).toHaveText('Load it here');
  await editScreen.content.first().click();
  await editScreen.page.keyboard.type('Cookies');
  await expect(load).toHaveText('Discard my changes and load it here');

  await load.click();
  await expect(editScreen.name).toHaveValue('Bake sale, now in May');
  await editScreen.delete();
  await expect(editScreen.page).toHaveURL(listUrl);
  expect(await api.read(id)).toBeNull();
});

test('deletes a record that the same person just saved', async ({
  api,
  editScreen,
}) => {
  const { id } = await api.create({ name: 'Bake sale' });
  await editScreen.open(id);
  await editScreen.name.fill('Spring bake sale');
  await editScreen.saveButton.click();
  await expect(editScreen.saved).toBeVisible();

  await editScreen.delete();

  await expect(editScreen.page).toHaveURL(listUrl);
  expect(await api.read(id)).toBeNull();
});

test('keeps its question open until the delete has finished', async ({
  api,
  editScreen,
}) => {
  const { id } = await api.create({ name: 'Bake sale' });
  await editScreen.open(id);

  await editScreen.deleteButton.click();
  await editScreen.page.keyboard.press('Escape');
  await expect(editScreen.deleteDialog).toBeHidden();
  expect(await api.read(id)).not.toBeNull();

  let finish: () => void = () => undefined;
  const untilFinished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await editScreen.page.route('**/api/example/**', async (route) => {
    await untilFinished;
    await route.continue();
  });
  await editScreen.delete();
  await editScreen.page.keyboard.press('Escape');
  await expect(editScreen.deleteDialog).toBeVisible();

  finish();
  await expect(editScreen.page).toHaveURL(listUrl);
});
