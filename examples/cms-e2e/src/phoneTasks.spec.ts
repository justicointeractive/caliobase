import { Locator, Page } from '@playwright/test';
import { randomUUID } from 'crypto';
import { expect, test } from './admin';
import { send } from './api';
import { findTooWide, waitForAnimations } from './measure';
import { createInvitation, createMember } from './members';
import { picture } from './phoneScreens';
import { token } from './session';

// Each of these is done by touch alone.

test('signs in and opens a list from the start page', async ({ page }) => {
  const person = await createMember('writer');
  await page.goto('/');
  await page.getByLabel('Email').fill(person.email);
  await page.getByLabel('Password').fill(person.password);
  await page.getByRole('button', { name: 'Log In', exact: true }).tap();

  await page.getByRole('link', { name: 'Examples' }).tap();
  await expect(page).toHaveURL(/\/content-editor\/example$/);
});

test('resets a password', async ({ page }) => {
  const requests: { path: string; body: unknown }[] = [];
  await page.route('**/api/auth/user/password/*', async (route) => {
    const request = route.request();
    requests.push({
      path: request.url().split('/').pop() ?? '',
      body: request.postDataJSON(),
    });
    await route.fulfill({ status: 201, json: { success: true } });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Forgot Password' }).tap();
  await expect(page.getByRole('alert')).toContainText(
    'Type your email address first.'
  );
  await page.getByLabel('Email').fill('jane.doe@example.com');
  await page.getByRole('button', { name: 'Forgot Password' }).tap();
  await expect(page.getByText('Check your email')).toBeVisible();

  await page.goto('/forgotPassword?token=from-the-email');
  await page.getByLabel('New password').fill('made-up-password-3');
  await page.getByRole('button', { name: 'Save new password' }).tap();
  await expect(page.getByText('Your password is changed')).toBeVisible();
  await page.getByRole('link', { name: 'Log in' }).tap();
  await expect(page.getByLabel('Password')).toBeVisible();

  expect(requests).toEqual([
    { path: 'emailResetToken', body: { email: 'jane.doe@example.com' } },
    {
      path: 'resetWithToken',
      body: { token: 'from-the-email', password: 'made-up-password-3' },
    },
  ]);
});

test('says when a password link no longer works', async ({ page }) => {
  await page.goto(`/forgotPassword?token=${randomUUID()}`);
  await page.getByLabel('New password').fill('made-up-password-3');
  await page.getByRole('button', { name: 'Save new password' }).tap();
  await expect(page.getByRole('alert')).toContainText(
    'This link doesn’t work any more.'
  );
});

test('opens and closes the menu', async ({ editScreen: { page } }) => {
  await page.goto('/content-editor/topic');
  const users = page.getByRole('link', { name: 'Users' });
  await expect(users).toBeHidden();

  await page.getByRole('button', { name: 'Open menu' }).tap();
  const signOut = page.getByRole('button', { name: 'Sign out' });
  await expect(signOut).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: 'Close menu' }).tap();
  await expect(users).toBeHidden();

  await page.getByRole('button', { name: 'Open menu' }).tap();
  await page.keyboard.press('Escape');
  await expect(users).toBeHidden();
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeFocused();

  await page.getByRole('button', { name: 'Open menu' }).tap();
  await users.scrollIntoViewIfNeeded();
  await users.tap();
  await expect(page).toHaveURL(/\/users$/);
  await expect(users).toBeHidden();
});

test('finds a record, changes it and saves from anywhere on the page', async ({
  api,
  editScreen,
}) => {
  const { page } = editScreen;
  const name = `Supper and choir rehearsal ${randomUUID()}`;
  const blocks = Array.from({ length: 12 }, (_, index) => ({
    type: 'paragraph',
    data: { text: `Part ${index + 1} of the announcement.` },
  }));
  const { id } = await api.create({ name, blocks: { blocks } });

  await page.goto('/content-editor/example');
  await page.getByRole('button', { name }).tap();
  await editScreen.content.last().scrollIntoViewIfNeeded();
  await editScreen.content.last().tap();
  await page.keyboard.press('End');

  // An open keyboard leaves about this much of the page.
  const size = page.viewportSize() ?? { width: 390, height: 844 };
  await page.setViewportSize({
    width: size.width,
    height: Math.max(190, size.height - 330),
  });
  await page.keyboard.type(' Bring a dish.');
  await expect(editScreen.saveButton).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('Bring a dish.')).toBeInViewport();
  expect(await readTopElements(editScreen.saveButton)).toEqual([
    true,
    true,
    true,
  ]);
  await expectNotCovered(page.getByText('Bring a dish.'));
  await editScreen.saveButton.tap();
  await expect(editScreen.saved).toBeVisible();

  const stored = await api.read(id);
  expect(stored?.blocks?.blocks.at(-1)?.data.text).toContain('Bring a dish.');
});

test('the header follows the part of the page that an iPhone shows', async ({
  api,
  editScreen,
}) => {
  const { page } = editScreen;
  // An iPhone moves the page up behind its edge instead of making it shorter.
  await page.addInitScript(() => {
    const viewport = new EventTarget();
    Object.assign(viewport, { offsetTop: 0, scale: 1, height: 400 });
    Object.defineProperty(window, 'visualViewport', { value: viewport });
  });
  const { id } = await api.create({ name: 'Potluck' });
  await editScreen.open(id);
  const readTop = async () => (await editScreen.saveButton.boundingBox())?.y;
  const before = (await readTop()) ?? 0;

  await page.evaluate(() => {
    window.scrollTo(0, 300);
    Object.assign(window.visualViewport ?? {}, { offsetTop: 90 });
    window.visualViewport?.dispatchEvent(new Event('scroll'));
  });
  await expect.poll(readTop).toBeCloseTo(before + 90, 0);

  await page.evaluate(() => {
    Object.assign(window.visualViewport ?? {}, { offsetTop: 90, scale: 2 });
    window.visualViewport?.dispatchEvent(new Event('resize'));
  });
  await expect.poll(readTop).toBeCloseTo(before, 0);
});

test('the page editor’s list of blocks lies above the page', async ({
  api,
  editScreen,
}) => {
  const { page } = editScreen;
  const { id } = await api.create({
    name: 'Supper',
    blocks: { blocks: [{ type: 'paragraph', data: { text: 'Welcome.' } }] },
  });
  await editScreen.open(id);
  await editScreen.content.first().tap();
  await page.locator('.ce-toolbar__plus').tap();

  const item = page.locator('[data-item-name]', { hasText: 'Heading' });
  await item.scrollIntoViewIfNeeded();
  await expect.poll(() => readTopElements(item)).toEqual([true, true, true]);
  await item.tap();
  await expect(item).toBeHidden();
});

test('adds, replaces and removes a picture', async ({ api, editScreen }) => {
  const { page } = editScreen;
  const { id } = await api.create({ name: 'Supper' });
  await editScreen.open(id);
  const image = page.getByRole('group', { name: 'Image' });

  const choose = async (button: Locator) => {
    const fileWindow = page.waitForEvent('filechooser');
    await button.tap();
    await (await fileWindow).setFiles(picture);
    await expect(page.getByAltText('Preview of Image')).toBeVisible();
  };
  await choose(image.getByRole('button'));
  await choose(image.getByRole('button', { name: 'Replace Image' }));
  await editScreen.saveButton.tap();
  await expect(editScreen.saved).toBeVisible();

  await editScreen.open(id);
  await expect(page.getByAltText('Preview of Image')).toBeVisible();
  await image.getByRole('button', { name: 'Remove Image' }).tap();
  await expect(page.getByAltText('Preview of Image')).toBeHidden();
});

test('links a record, and closes the search without choosing', async ({
  api,
  editScreen,
}) => {
  const { page } = editScreen;
  const name = `Choir ${randomUUID()}`;
  await send('POST', 'topic', token(), { name });
  const { id } = await api.create({ name: 'Concert' });
  await editScreen.open(id);
  const topic = page.getByRole('button', { name: /^Topic/ });
  const search = page.getByPlaceholder('Search...');

  await topic.tap();
  await expect(search).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: 'Close search' }).tap();
  await expect(search).toBeHidden();

  await topic.tap();
  await search.fill(name);
  const option = page.getByRole('option', { name, exact: true });
  await expect(option).toBeInViewport({ ratio: 1 });
  await option.tap();
  await expect(search).toBeHidden();
  await expect(topic).toContainText(name);
  await editScreen.saveButton.tap();
  await expect(editScreen.saved).toBeVisible();
});

test('deletes a record', async ({ api, editScreen }) => {
  const { page } = editScreen;
  const { id } = await api.create({ name: 'Canceled supper' });
  await editScreen.open(id);
  await editScreen.deleteButton.scrollIntoViewIfNeeded();
  await editScreen.deleteButton.tap();
  await editScreen.deleteDialog.getByRole('button', { name: 'Cancel' }).tap();
  await expect(editScreen.deleteDialog).toBeHidden();

  await editScreen.deleteButton.tap();
  await editScreen.deleteDialog.getByRole('button', { name: 'Delete' }).tap();
  await expect(page).toHaveURL(/\/content-editor\/example$/);
  expect(await api.read(id)).toBeNull();
});

test('turning the phone keeps what was typed', async ({ api, editScreen }) => {
  const { page } = editScreen;
  const { id } = await api.create({ name: 'Potluck' });
  await editScreen.open(id);
  await editScreen.name.fill('Fall potluck');

  for (const size of [
    { width: 844, height: 390 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await expect(editScreen.name).toHaveValue('Fall potluck');
    await expect(editScreen.saveButton).toBeInViewport({ ratio: 1 });
    await waitForAnimations(page);
    expect(await findTooWide(page)).toEqual([]);
  }
});

test('invites someone, who accepts', async ({
  editScreen: { page },
  browser,
}) => {
  await page.goto('/users');
  await page.getByRole('button', { name: 'Create Invitation' }).tap();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('writer', { exact: true }).tap();
  await dialog.getByRole('button', { name: 'Create Invitation Link' }).tap();
  const link = await dialog.getByText(/invitation\?token=/).innerText();
  await dialog.getByRole('button', { name: 'Close' }).tap();
  await expect(dialog).toBeHidden();

  const email = `john.doe+${randomUUID()}@example.com`;
  const context = await browser.newContext({
    viewport: page.viewportSize(),
    hasTouch: true,
    isMobile: true,
  });
  const guest = await context.newPage();
  await guest.goto(link);
  await guest.getByLabel('First Name').fill('John');
  await guest.getByLabel('Last Name').fill('Doe');
  await guest.getByLabel('Email').fill(email);
  await guest.getByLabel('Password').fill('made-up-password-2');
  await guest
    .getByRole('button', { name: 'Create Account', exact: true })
    .tap();
  await expect(guest.getByRole('button', { name: 'Open menu' })).toBeVisible();
  await context.close();

  await page.reload();
  await expect(page.getByRole('button', { name: email })).toBeVisible();
});

test('accepts an invitation while signed in', async ({
  editScreen: { page },
}) => {
  await page.goto(`/invitation?token=${await createInvitation('writer')}`);
  await expect(
    page.getByRole('button', { name: 'Accept this invitation' })
  ).toBeInViewport({ ratio: 1 });
});

test('changes what a person may do', async ({ editScreen }) => {
  const { page } = editScreen;
  const member = await createMember('writer');
  await page.goto('/users');
  await page.getByRole('button', { name: member.email }).tap();
  await page.getByText('manager', { exact: true }).tap();
  await expect(page.getByLabel('manager')).toBeChecked();
  await editScreen.saveButton.tap();
  await expect(page).toHaveURL(/\/users$/);
  expect(await member.readRoles()).toEqual(['writer', 'manager']);
});

test('creates and revokes a machine token', async ({
  editScreen: { page },
}, testInfo) => {
  const name = `Newsletter ${testInfo.project.name} ${randomUUID()}`;
  await page.goto('/machine-tokens');
  await page.getByRole('button', { name: 'Create Machine Token' }).tap();
  await page.getByLabel('Token name').fill(name);
  await page.getByRole('button', { name: 'Create Token' }).tap();
  await page.getByRole('button', { name: 'Done', exact: true }).tap();

  const item = page
    .getByRole('listitem')
    .or(page.getByRole('row'))
    .filter({ hasText: name });
  await expect(item).toContainText('Active');
  page.once('dialog', (dialog) => dialog.accept());
  await item.getByRole('button', { name: 'Revoke' }).tap();
  await expect(item).toContainText('Revoked');
});

test('a dialog of a site can be closed', async ({ editScreen: { page } }) => {
  await page.goto('/test-dialog');
  await page.getByRole('button', { name: 'Open Dialog' }).tap();
  await page.getByRole('button', { name: 'Close Dialog' }).tap();
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('a site’s wide content scrolls in its own box', async ({
  editScreen: { page },
}) => {
  await page.goto('/attendance');
  const box = page.getByRole('region', {
    name: 'Volunteers and visitors by week',
  });
  const cell = page.getByRole('columnheader', { name: 'Week 12' });
  await expect(cell).not.toBeInViewport();
  await box.evaluate((element) => element.scrollTo({ left: 2000 }));
  await cell.scrollIntoViewIfNeeded();
  await expect(cell).toBeInViewport();
  expect(await readPageWidth(page)).toBe(page.viewportSize()?.width);

  const lastDate = page.getByLabel('To', { exact: true });
  await lastDate.scrollIntoViewIfNeeded();
  await expect(lastDate).toBeInViewport({ ratio: 1 });
});

/** Whether nothing else lies over the left, middle and right of an element. */
async function readTopElements(element: Locator) {
  return await element.evaluate((node) => {
    const { left, top, width, height } = node.getBoundingClientRect();
    return [0.1, 0.5, 0.9].map((part) =>
      node.contains(
        document.elementFromPoint(left + width * part, top + height / 2)
      )
    );
  });
}

async function readPageWidth(page: Page) {
  return await page.evaluate(() => document.documentElement.scrollWidth);
}

/** The header must not lie over what the person is typing. */
async function expectNotCovered(text: Locator) {
  const isOnTop = await text.evaluate((element) => {
    const { left, bottom } = element.getBoundingClientRect();
    const lastLine = Math.min(bottom, window.innerHeight) - 12;
    return element.contains(document.elementFromPoint(left + 4, lastLine));
  });
  expect(isOnTop).toBe(true);
}
