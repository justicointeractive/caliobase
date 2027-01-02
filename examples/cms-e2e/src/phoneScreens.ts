import { Page } from '@playwright/test';
import { randomUUID } from 'crypto';
import { EditScreen, ExampleApi, expect } from './admin';
import { send } from './api';
import { waitForAnimations } from './measure';
import { createInvitation, createMember } from './members';
import { expireSession, signIn, token } from './session';

export const longTitle =
  'Wednesday evening community supper and choir rehearsal in the fellowship hall';

type Setup = { page: Page; api: ExampleApi; editScreen: EditScreen };

type Screen = {
  name: string;
  signedOut?: boolean;
  /** Holds something of a site's own that is wider than a phone. */
  hasWideContent?: boolean;
  open: (setup: Setup) => Promise<void>;
};

/** A made-up picture of a hall, twice as wide as it is high. */
export const picture = {
  name: 'Hall.svg',
  mimeType: 'image/svg+xml',
  buffer: Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="800" height="400" fill="#c7d2fe"/><path d="M200 220 400 90l200 130v130H200z" fill="#4338ca"/></svg>'
  ),
};

/** Every screen of the admin, in the order a person meets them. */
export const screens: Screen[] = [
  {
    name: 'sign-in',
    signedOut: true,
    open: async ({ page }) => {
      await page.goto('/');
      await page.getByLabel('Password').waitFor();
    },
  },
  {
    name: 'sign-in-failed',
    signedOut: true,
    open: async ({ page }) => {
      await page.route('**/api/auth/user/login', (route) =>
        route.fulfill({
          status: 401,
          json: { statusCode: 401, message: 'passwords do not match' },
        })
      );
      await page.goto('/');
      await page.getByLabel('Email').fill('jane.doe@example.com');
      await page.getByLabel('Password').fill('not-the-password');
      await page.getByRole('button', { name: 'Log In', exact: true }).click();
      await page.getByText('That email or password isn’t right.').waitFor();
      await page.waitForTimeout(900);
    },
  },
  {
    name: 'create-account',
    signedOut: true,
    open: async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: 'Create new account' }).click();
      await page.getByLabel('First Name').waitFor();
    },
  },
  {
    name: 'first-setup',
    signedOut: true,
    open: async ({ page }) => {
      await page.route('**/api/root', async (route) => {
        const response = await route.fetch();
        await route.fulfill({
          json: { ...(await response.json()), hasRootMember: false },
        });
      });
      await page.goto('/');
      await page.getByText('Initial Setup').waitFor();
    },
  },
  {
    name: 'invitation-signed-out',
    signedOut: true,
    open: async ({ page }) => {
      await page.goto(`/invitation?token=${await createInvitation('writer')}`);
      await page.getByText('You have been invited to join').waitFor();
    },
  },
  {
    name: 'invitation',
    open: async ({ page }) => {
      await page.goto(`/invitation?token=${await createInvitation('writer')}`);
      await page.getByText('You have been invited to join').waitFor();
    },
  },
  {
    name: 'invitation-used',
    open: async ({ page }) => {
      await page.goto('/invitation?token=used');
      await page.getByText('Invalid Token').waitFor();
    },
  },
  {
    name: 'home',
    open: async ({ page }) => {
      await page.goto('/');
      await page.getByRole('link', { name: 'Examples' }).waitFor({
        state: 'attached',
      });
    },
  },
  {
    name: 'menu',
    hasWideContent: true,
    open: async ({ page, editScreen }) => {
      await page.goto('/content-editor/topic');
      await page.getByRole('button', { name: 'Open menu' }).waitFor();
      await editScreen.openMenu();
      await page.getByRole('link', { name: 'Examples' }).waitFor();
    },
  },
  {
    name: 'list',
    open: async ({ page, api }) => {
      for (const name of [longTitle, 'Potluck', 'Bible study']) {
        await api.create({ name, isPublished: true, startTime: '18:30' });
      }
      await page.goto('/content-editor/example');
      await page.getByText('Potluck').first().waitFor();
    },
  },
  {
    name: 'list-empty',
    open: async ({ page }) => {
      await page.route('**/api/example?*', (route) =>
        route.fulfill({ json: { items: [], count: 0 } })
      );
      await page.goto('/content-editor/example');
      await page.getByText('No Examples yet').waitFor();
    },
  },
  {
    name: 'list-with-site-controls',
    hasWideContent: true,
    open: async ({ page }) => {
      await send('POST', 'topic', token(), { name: longTitle });
      await page.goto('/content-editor/topic');
      await page.getByText(longTitle).first().waitFor();
    },
  },
  {
    name: 'record-new',
    open: async ({ page, editScreen }) => {
      await page.goto('/content-editor/example/create');
      await editScreen.content.first().waitFor();
    },
  },
  {
    name: 'record',
    open: async (setup) => {
      await openFilledRecord(setup);
    },
  },
  {
    name: 'record-page-editor',
    open: async (setup) => {
      const { page, editScreen } = setup;
      await openFilledRecord(setup);
      await editScreen.content.first().click();
      await page.getByText(/^Everyone is welcome/).waitFor();
      await page.locator('.ce-toolbar__plus').click();
      await page.waitForTimeout(300);
    },
  },
  {
    name: 'record-not-saved',
    open: async ({ api, editScreen }) => {
      const { id } = await api.create({ name: 'Potluck' });
      await editScreen.open(id);
      await editScreen.name.fill('Po');
      await editScreen.saveButton.click();
      await editScreen.problem.waitFor();
      await editScreen.page.waitForTimeout(900);
    },
  },
  {
    name: 'record-link-search',
    open: async ({ page, api, editScreen }) => {
      await send('POST', 'topic', token(), { name: longTitle });
      const { id } = await api.create({ name: 'Concert' });
      await editScreen.open(id);
      await page.getByRole('button', { name: /^Topic/ }).click();
      await page.getByPlaceholder('Search...').fill('wednesday');
      await page.getByRole('option', { name: longTitle }).first().waitFor();
      await page.waitForTimeout(300);
    },
  },
  {
    name: 'record-delete',
    open: async ({ api, editScreen }) => {
      const { id } = await api.create({ name: 'Potluck' });
      await editScreen.open(id);
      await editScreen.deleteButton.click();
      await editScreen.deleteDialog.waitFor();
    },
  },
  {
    name: 'record-leave',
    open: async ({ page, api, editScreen }) => {
      const { id } = await api.create({ name: 'Potluck' });
      await editScreen.open(id);
      await editScreen.name.fill('Fall potluck');
      await editScreen.openMenu();
      await page.getByRole('link', { name: 'Topics' }).click();
      await editScreen.leaveDialog.waitFor();
      await page.waitForTimeout(300);
    },
  },
  {
    name: 'record-sign-in-again',
    open: async ({ page, api, editScreen }) => {
      const { id } = await api.create({ name: 'Potluck' });
      await editScreen.open(id);
      await expireSession(page);
      await editScreen.name.fill('Fall potluck');
      await editScreen.saveButton.click();
      await page.getByRole('button', { name: 'Sign in again' }).click();
      await page.getByRole('dialog').waitFor();
      await page.waitForTimeout(900);
    },
  },
  {
    name: 'record-missing',
    open: async ({ page }) => {
      await page.goto('/content-editor/example/missing');
      await page.getByText(/can’t be found/).waitFor();
    },
  },
  {
    name: 'users',
    open: async ({ page }) => {
      await createMember('writer');
      await page.goto('/users');
      await page.getByText('owner').first().waitFor();
    },
  },
  {
    name: 'user',
    open: async ({ page }) => {
      const { organizationId, userId } = await createMember('writer');
      await page.goto(`/users/${organizationId}:${userId}`);
      await page.getByText('manager', { exact: true }).waitFor();
    },
  },
  {
    name: 'user-invite',
    open: async ({ page }) => {
      await page.goto('/users');
      await page.getByRole('button', { name: 'Create Invitation' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByText('writer', { exact: true }).click();
      await dialog
        .getByRole('button', { name: 'Create Invitation Link' })
        .click();
      await dialog.getByText(/invitation\?token=/).waitFor();
    },
  },
  {
    name: 'machine-tokens',
    open: async ({ page }) => {
      for (const name of ['Website reader', 'Newsletter and calendar sync']) {
        await send('POST', 'machine-auth/tokens', token(), {
          name,
          roles: ['guest', 'writer'],
        });
      }
      await page.goto('/machine-tokens');
      await page.getByText('Website reader').first().waitFor();
    },
  },
  {
    name: 'machine-token-new',
    open: async ({ page }) => {
      await page.goto('/machine-tokens');
      await page.getByRole('button', { name: 'Create Machine Token' }).click();
      await page.getByRole('dialog').waitFor();
    },
  },
  {
    name: 'machine-token-created',
    open: async ({ page }) => {
      await page.goto('/machine-tokens');
      await page.getByRole('button', { name: 'Create Machine Token' }).click();
      await page.getByLabel('Token name').fill('Website reader');
      await page.getByRole('button', { name: 'Create Token' }).click();
      await page.getByText('Machine token created').waitFor();
    },
  },
  {
    name: 'sign-in-outsider',
    signedOut: true,
    open: async ({ page }) => {
      const person = {
        email: `outsider+${randomUUID()}@example.com`,
        password: 'made-up-password-3',
      };
      await send('POST', 'auth/user/create', undefined, {
        ...person,
        profile: { firstName: 'Alice', lastName: 'Smith' },
      });
      await page.goto('/');
      await page.getByLabel('Email').fill(person.email);
      await page.getByLabel('Password').fill(person.password);
      await page.getByRole('button', { name: 'Log In', exact: true }).click();
      await page.getByText('isn’t part of this website').waitFor();
      await page.waitForTimeout(900);
    },
  },
  {
    name: 'new-password',
    signedOut: true,
    open: async ({ page }) => {
      await page.goto('/forgotPassword?token=used');
      await page.getByLabel('New password').fill('made-up-password-3');
      await refuse(page, '**/password/resetWithToken', 401, 'invalid token');
      await page.getByRole('button', { name: 'Save new password' }).click();
      await page.getByText('This link doesn’t work any more.').waitFor();
      await page.waitForTimeout(900);
    },
  },
  {
    name: 'invitation-refused',
    open: async ({ page }) => {
      await page.goto(`/invitation?token=${await createInvitation('writer')}`);
      await refuse(page, '**/invitation/*/claim', 404, 'Not Found');
      await page.getByRole('button', { name: 'Accept this' }).click();
      await page.getByText('has expired or was already used').waitFor();
      await page.waitForTimeout(900);
    },
  },
  {
    name: 'list-not-opened',
    open: async ({ page }) => {
      await page.route('**/api/topic?*', (route) => route.abort());
      await page.goto('/content-editor/topic');
      await page.getByRole('button', { name: 'Try again' }).waitFor();
    },
  },
  {
    name: 'record-not-opened',
    open: async ({ page, api }) => {
      const { id } = await api.create({ name: 'Potluck' });
      await page.route(`**/api/example/${id}`, (route) => route.abort());
      await page.goto(`/content-editor/example/${id}`);
      await page.getByRole('button', { name: 'Try again' }).waitFor();
    },
  },
  {
    name: 'record-link-deleted',
    open: async ({ api, editScreen }) => {
      const { id } = await api.create({ name: 'Plant sale' });
      await editScreen.open(id);
      await refuse(
        editScreen.page,
        `**/api/example/${id}`,
        404,
        "'topic' does not match a record",
        'PATCH'
      );
      await editScreen.name.fill('Spring plant sale');
      await editScreen.saveButton.click();
      await editScreen.problem.waitFor();
      await editScreen.page.waitForTimeout(900);
    },
  },
  {
    name: 'record-already-used',
    open: async ({ page, editScreen }) => {
      const webAddress = `choir-${randomUUID()}`;
      await send('POST', 'topic', token(), { name: 'Choir', webAddress });
      const { item } = await send<{ item: { id: string } }>(
        'POST',
        'topic',
        token(),
        { name: 'Youth choir' }
      );
      await editScreen.openTopic(item.id);
      await page.getByLabel('Web address').fill(webAddress);
      await editScreen.saveButton.click();
      await expect(editScreen.problem).toContainText('already used');
      await page.waitForTimeout(900);
    },
  },
  {
    name: 'record-not-allowed',
    signedOut: true,
    open: async ({ page, api, editScreen }) => {
      const { id } = await api.create({ name: 'Plant sale' });
      await signIn(page, (await createMember('guest')).token);
      await editScreen.open(id);
      await editScreen.name.fill('Spring plant sale');
      await editScreen.saveButton.click();
      await expect(editScreen.problem).toContainText('isn’t allowed');
      await page.waitForTimeout(900);
    },
  },
  {
    name: 'users-not-allowed',
    signedOut: true,
    open: async ({ page }) => {
      await signIn(page, (await createMember('guest')).token);
      await page.goto('/users');
      await page.getByText('isn’t allowed to see').waitFor();
    },
  },
  {
    name: 'users-not-opened',
    open: async ({ page }) => {
      await page.route('**/api/organization/member', (route) => route.abort());
      await page.goto('/users');
      await page.getByRole('button', { name: 'Try again' }).waitFor();
    },
  },
  {
    name: 'user-not-opened',
    open: async ({ page }) => {
      const { organizationId, userId } = await createMember('writer');
      await page.route('**/api/organization/member/*', (route) =>
        route.abort()
      );
      await page.goto(`/users/${organizationId}:${userId}`);
      await page.getByRole('button', { name: 'Try again' }).waitFor();
    },
  },
  {
    name: 'user-invite-refused',
    open: async ({ page }) => {
      await refuse(page, '**/organization/invitation', 400, 'roles', 'POST');
      await page.goto('/users');
      await page.getByRole('button', { name: 'Create Invitation' }).click();
      const dialog = page.getByRole('dialog');
      await dialog
        .getByRole('button', { name: 'Create Invitation Link' })
        .click();
      await dialog.getByText('Choose at least one role').waitFor();
      await page.waitForTimeout(900);
    },
  },
  {
    name: 'machine-tokens-not-allowed',
    signedOut: true,
    open: async ({ page }) => {
      await signIn(page, (await createMember('guest')).token);
      await page.goto('/machine-tokens');
      await page.getByText('isn’t allowed to see').waitFor();
    },
  },
  {
    name: 'machine-token-not-created',
    open: async ({ page }) => {
      await page.goto('/machine-tokens');
      await refuse(page, '**/machine-auth/tokens', 500, 'Error', 'POST');
      await page.getByRole('button', { name: 'Create Machine Token' }).click();
      await page.getByLabel('Token name').fill('Website reader');
      await page.getByRole('button', { name: 'Create Token' }).click();
      await page.getByText('Something went wrong').waitFor();
    },
  },
  {
    name: 'machine-token-not-revoked',
    open: async ({ page }) => {
      await send('POST', 'machine-auth/tokens', token(), {
        name: 'Newsletter and calendar sync',
        roles: ['guest'],
      });
      await page.goto('/machine-tokens');
      await page.route('**/machine-auth/tokens/*', (route) => route.abort());
      page.once('dialog', (dialog) => dialog.accept());
      await page.getByRole('button', { name: 'Revoke' }).first().click();
      await page.getByText('wasn’t revoked').waitFor();
    },
  },
  {
    name: 'site-screen',
    hasWideContent: true,
    open: async ({ page }) => {
      await page.goto('/attendance');
      await page.getByRole('table').waitFor();
    },
  },
  {
    name: 'field-types',
    open: async ({ page }) => {
      await page.goto('/field-types');
      await page.getByLabel('Nickname').waitFor();
    },
  },
];

/** Answers the way the API does when it refuses something. */
async function refuse(
  page: Page,
  url: string,
  status: number,
  message: string,
  method?: string
) {
  await page.route(url, (route) =>
    method && route.request().method() !== method
      ? route.fallback()
      : route.fulfill({ status, json: { statusCode: status, message } })
  );
}

async function openFilledRecord({ page, api, editScreen }: Setup) {
  const { id } = await api.create({
    name: longTitle,
    isPublished: true,
    startTime: '18:30',
    blocks: {
      blocks: [
        {
          type: 'paragraph',
          data: {
            text: 'Everyone is welcome. Supper starts at 6:30, and rehearsal follows in the sanctuary.',
          },
        },
      ],
    },
  });
  await editScreen.open(id);
  const fileWindow = page.waitForEvent('filechooser');
  await page
    .getByRole('group', { name: 'Image' })
    .getByRole('button')
    .first()
    .click();
  await (await fileWindow).setFiles(picture);
  await page.getByAltText('Preview of Image').waitFor();
}

export async function openScreen(screen: Screen, setup: Setup) {
  if (!screen.signedOut) {
    await signIn(setup.page);
  }
  await screen.open(setup);
  await waitForAnimations(setup.page);
}
