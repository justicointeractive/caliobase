import { createPrivateKey } from 'crypto';
import { SignJWT } from 'jose';
import { expect, pdf, test, token } from './admin';
import { secretary } from './people';

const exampleRequests = '**/api/example/**';

test('explains a rejected value beside its field', async ({
  api,
  editScreen,
}, testInfo) => {
  const { id } = await api.create({ name: 'Harvest supper' });
  await editScreen.open(id);

  await editScreen.name.fill('Ha');
  await editScreen.startTime.fill('18:30');
  await editScreen.saveButton.click();

  await expect(editScreen.problem).toContainText('Your changes weren’t saved');
  await expect(editScreen.problem).toBeFocused();
  await expect(editScreen.name).toHaveAccessibleDescription(
    'Name must be at least 3 characters'
  );
  await expect(editScreen.name).toHaveValue('Ha');
  await expect(editScreen.startTime).toHaveValue('18:30');
  await editScreen.page.screenshot({
    path: testInfo.outputPath('rejected-value.png'),
  });

  await editScreen.problem.getByRole('button', { name: /^Name:/ }).click();
  await expect(editScreen.name).toBeFocused();
  await editScreen.name.fill('Harvest lunch');
  await expect(editScreen.name).toHaveAccessibleDescription('');
  await editScreen.saveButton.click();

  await expect(editScreen.saved).toBeVisible();
  await expect(editScreen.problem).toBeHidden();
  await editScreen.page.screenshot({ path: testInfo.outputPath('saved.png') });
  expect(await api.read(id)).toMatchObject({
    name: 'Harvest lunch',
    startTime: '18:30',
  });
});

test('keeps everything when the connection is lost', async ({
  api,
  context,
  editScreen,
}, testInfo) => {
  const { id } = await api.create({ name: 'Harvest supper' });
  await editScreen.open(id);
  await editScreen.name.fill('Harvest lunch');
  await editScreen.content.first().click();
  await editScreen.page.keyboard.type('Bring a dish to share.');

  await context.setOffline(true);
  await editScreen.saveButton.click();

  await expect(editScreen.problem).toContainText('The connection was lost.');
  await expect(editScreen.name).toHaveValue('Harvest lunch');
  await expect(editScreen.content.first()).toHaveText('Bring a dish to share.');
  await editScreen.page.screenshot({
    path: testInfo.outputPath('connection-lost.png'),
  });

  await context.setOffline(false);
  await expect(editScreen.saveButton).not.toHaveAttribute(
    'aria-disabled',
    'true'
  );
  await editScreen.saveButton.click();

  await expect(editScreen.saved).toBeVisible();
  const stored = await api.read(id);
  expect(stored?.name).toBe('Harvest lunch');
  expect(stored?.blocks?.blocks[0].data.text).toBe('Bring a dish to share.');
});

test('finishes a save that arrived although its reply was lost', async ({
  api,
  editScreen,
}) => {
  const { id } = await api.create({ name: 'Harvest supper' });
  await editScreen.open(id);
  await editScreen.name.fill('Harvest lunch');
  await editScreen.startTime.fill('12:15');

  await editScreen.page.route(
    exampleRequests,
    async (route) => {
      await route.fetch();
      await route.abort('connectionreset');
    },
    { times: 1 }
  );
  await editScreen.saveButton.click();
  await expect(editScreen.problem).toContainText('may not have been saved');

  await expect(editScreen.saveButton).not.toHaveAttribute(
    'aria-disabled',
    'true'
  );
  await editScreen.saveButton.click();
  await expect(editScreen.saved).toBeVisible();

  await editScreen.name.fill('Harvest dinner');
  await editScreen.saveButton.click();
  await expect(editScreen.saved).toBeVisible();
  expect((await api.read(id))?.name).toBe('Harvest dinner');
});

test('signs in again without losing the page', async ({
  api,
  editScreen,
}, testInfo) => {
  const { id } = await api.create({ name: 'Harvest supper' });
  await editScreen.open(id);
  await editScreen.name.fill('Harvest lunch');

  const expiredToken = await createExpiredToken();
  await editScreen.page.route(exampleRequests, async (route) => {
    const headers = route.request().headers();
    const isOldSession = headers['authorization'] === `Bearer ${token()}`;
    await route.continue({
      headers: isOldSession
        ? { ...headers, authorization: `Bearer ${expiredToken}` }
        : headers,
    });
  });
  await editScreen.saveButton.click();
  await expect(editScreen.problem).toContainText('You’ve been signed out.');

  await editScreen.problem
    .getByRole('button', { name: 'Sign in again' })
    .click();
  const dialog = editScreen.page.getByRole('dialog', { name: 'Sign in again' });
  await expect(dialog.getByLabel('Email')).toHaveValue(secretary.email);

  await dialog.getByLabel('Password').fill('not-the-password');
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText(
    'That password isn’t right. Try again.'
  );
  await editScreen.page.screenshot({
    path: testInfo.outputPath('sign-in-again.png'),
  });

  await dialog.getByLabel('Password').fill(secretary.password);
  await expect(
    dialog.getByRole('button', { name: 'Sign in', exact: true })
  ).not.toHaveAttribute('aria-disabled', 'true');
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();

  await expect(editScreen.problem).toContainText('You’re signed in again');
  await expect(editScreen.problem).toBeFocused();
  await expect(editScreen.name).toHaveValue('Harvest lunch');
  await editScreen.saveButton.click();
  await expect(editScreen.saved).toBeVisible();
  expect((await api.read(id))?.name).toBe('Harvest lunch');
});

test('opens the sign-in page when an old session has expired', async ({
  page,
}) => {
  await page.addInitScript((jwt) => {
    localStorage.setItem('jwt', jwt);
  }, await createExpiredToken());
  await page.goto('/content-editor/example');

  await expect(
    page.getByRole('button', { name: 'Log In', exact: true })
  ).toBeVisible();
});

test('keeps everything after a server error', async ({
  api,
  editScreen,
}, testInfo) => {
  const { id } = await api.create({ name: 'Harvest supper' });
  await editScreen.open(id);
  await editScreen.name.fill('Harvest lunch');

  await editScreen.page.route(
    exampleRequests,
    (route) =>
      route.fulfill({
        status: 500,
        json: { statusCode: 500, message: 'Internal server error' },
      }),
    { times: 1 }
  );
  await editScreen.saveButton.click();

  await expect(editScreen.problem).toContainText(
    'Something went wrong on the website’s side.'
  );
  await expect(editScreen.name).toHaveValue('Harvest lunch');
  await editScreen.page.screenshot({
    path: testInfo.outputPath('server-error.png'),
  });
});

test('tries a failed upload again', async ({ api, editScreen }) => {
  const { id } = await api.create({ name: 'Harvest supper' });
  await editScreen.open(id);
  const fileWindow = editScreen.page.waitForEvent('filechooser');
  await editScreen.handout.getByRole('button', { name: /^Choose/ }).click();
  await (await fileWindow).setFiles(pdf('Menu.pdf'));

  await editScreen.page.route(
    (url) => url.port === '9000',
    (route) => route.abort(),
    { times: 1 }
  );
  await editScreen.saveButton.click();
  await expect(editScreen.handout).toHaveAccessibleDescription(
    /This couldn’t be uploaded/
  );
  await expect(editScreen.handout).toContainText('Menu.pdf');

  await expect(editScreen.saveButton).not.toHaveAttribute(
    'aria-disabled',
    'true'
  );
  await editScreen.saveButton.click();
  await expect(editScreen.saved).toBeVisible();
  expect((await api.read(id))?.handout?.key).toMatch(/Menu\.pdf$/);
});

/** Signs a token the way the API does, but one that ended an hour ago. */
async function createExpiredToken() {
  const [, payload] = token().split('.');
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
  const key = Buffer.from(process.env['JWT_PRIVATE_KEY'] ?? '', 'base64');
  return await new SignJWT({ ...claims })
    .setProtectedHeader({ alg: 'RS256' })
    .setExpirationTime(Math.floor(Date.now() / 1000) - 3600)
    .sign(createPrivateKey(key));
}
