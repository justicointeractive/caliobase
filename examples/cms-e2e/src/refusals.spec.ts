import { randomUUID } from 'crypto';
import { EditScreen, expect, pdf, test } from './admin';
import { send } from './api';
import { createMember } from './members';
import { signIn, token } from './session';

async function createTopic(values: { name: string; webAddress?: string }) {
  const { item } = await send<{ item: { id: string } }>(
    'POST',
    'topic',
    token(),
    values
  );
  return item;
}

test('says when something that was chosen has been deleted', async ({
  api,
  editScreen,
}, testInfo) => {
  const topic = await createTopic({ name: 'Gardening' });
  const { id } = await api.create({ name: 'Plant sale', topic });
  await editScreen.open(id);
  await editScreen.name.fill('Spring plant sale');
  await api.update(id, { topic: null });
  await send('DELETE', `topic/${topic.id}`, token());
  // The other person's change is accepted first, so that only the topic is wrong.
  await editScreen.page.route('**/api/example/**', async (route) => {
    const { 'if-match': _, ...headers } = route.request().headers();
    await route.continue({ headers });
  });

  await editScreen.saveButton.click();

  await expect(editScreen.problem).toContainText(
    'Something that this example links to can’t be found any more.'
  );
  await expect(
    editScreen.problem.getByRole('button', {
      name: 'Topic: This can’t be found any more. Choose something else.',
    })
  ).toBeVisible();
  await expect(editScreen.name).toHaveValue('Spring plant sale');
  await editScreen.page.screenshot({
    path: testInfo.outputPath('linked-record-deleted.png'),
  });
});

test('says when a value is already used', async ({ editScreen }, testInfo) => {
  const webAddress = `choir-${testInfo.project.name}`;
  await createTopic({ name: 'Choir', webAddress });
  const { id } = await createTopic({ name: 'Youth choir' });
  await editScreen.openTopic(id);
  const field = editScreen.page.getByLabel('Web address');

  await field.fill(webAddress);
  await editScreen.saveButton.click();

  await expect(editScreen.problem).toContainText('it’s already used');
  await expect(field).toHaveValue(webAddress);
  await editScreen.page.screenshot({
    path: testInfo.outputPath('already-used.png'),
  });

  await field.fill(`youth-${webAddress}`);
  await editScreen.saveButton.click();
  await expect(editScreen.saved).toBeVisible();
});

test('says what a guest may not do', async ({ api, page }, testInfo) => {
  const { id } = await api.create({ name: 'Plant sale' });
  const guest = await createMember('guest');
  await signIn(page, guest.token);
  const editScreen = new EditScreen(page);
  await editScreen.open(id);
  await editScreen.name.fill('Spring plant sale');

  await editScreen.saveButton.click();
  await expect(editScreen.problem).toContainText(
    'Your account isn’t allowed to make this change.'
  );
  await expect(editScreen.name).toHaveValue('Spring plant sale');

  const fileWindow = page.waitForEvent('filechooser');
  await editScreen.handout.getByRole('button', { name: /^Choose/ }).click();
  await (await fileWindow).setFiles(pdf('Menu.pdf'));
  await editScreen.saveButton.click();
  await expect(editScreen.handout).toHaveAccessibleDescription(
    /Your account isn’t allowed to add files\./
  );
  expect((await api.read(id))?.name).toBe('Plant sale');

  for (const [path, text] of [
    ['users', 'isn’t allowed to see this website’s users'],
    ['machine-tokens', 'isn’t allowed to see machine tokens'],
  ]) {
    await page.goto(`/${path}`);
    await expect(page.getByRole('alert')).toContainText(text);
    await page.screenshot({ path: testInfo.outputPath(`${path}.png`) });
  }
});

test('says when a list could not be opened', async ({ editScreen }) => {
  const { page } = editScreen;
  const topics = '**/api/topic?*';
  await page.route(topics, (route) => route.abort());
  await page.goto('/content-editor/topic');

  await expect(page.getByRole('alert')).toContainText(
    'The connection was lost.'
  );
  await page.unroute(topics);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('alert')).toBeHidden();
});

test('says why signing in failed', async ({ page }, testInfo) => {
  const person = {
    email: `outsider-${testInfo.project.name}@example.com`,
    password: 'made-up-password-3',
  };
  await send('POST', 'auth/user/create', undefined, {
    ...person,
    profile: { firstName: 'Alice', lastName: 'Smith' },
  });
  await page.goto('/');
  const logIn = async (email: string, password: string) => {
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Log In', exact: true }).click();
  };

  await logIn('', '');
  await expect(
    page.getByText(
      'Check your email address and your password, then try again.'
    )
  ).toBeVisible();
  await logIn(person.email, 'not-the-password');
  await expect(
    page.getByText('That email or password isn’t right.')
  ).toBeVisible();
  await logIn(person.email, person.password);
  await expect(
    page.getByText('Your account isn’t part of this website.')
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('sign-in.png') });
});

test('says when an invitation was already used', async ({ page }) => {
  const invitation = await send<{ token: string }>(
    'POST',
    'organization/invitation',
    token(),
    { roles: ['guest'] }
  );
  const member = await createMember('guest');
  await signIn(page, member.token);
  await page.goto(`/invitation?token=${invitation.token}`);
  const accept = page.getByRole('button', { name: 'Accept this invitation' });
  await accept.waitFor();
  const other = await send<{ accessToken: string }>(
    'POST',
    'auth/user/create',
    undefined,
    {
      email: `bob.smith+${randomUUID()}@example.com`,
      password: 'made-up-password-4',
      profile: { firstName: 'Bob', lastName: 'Smith' },
    }
  );
  await send(
    'POST',
    `organization/invitation/${invitation.token}/claim`,
    other.accessToken
  );

  await accept.click();

  await expect(
    page.getByText('This invitation has expired or was already used.')
  ).toBeVisible();
});
