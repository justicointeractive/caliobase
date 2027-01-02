import { Locator, Page, test as base } from '@playwright/test';
import { send } from './api';
import { signIn, token } from './session';

type ExampleValues = {
  name: string;
  topic?: { id: string } | null;
  isPublished?: boolean;
  startTime?: string | null;
  blocks?: object;
};

type StoredExample = Omit<ExampleValues, 'blocks'> & {
  id: string;
  version: number;
  blocks: { blocks: { data: { text: string } }[] } | null;
  handout: { key: string; cdnUrl: string } | null;
};

/** Reads and changes records the way another person or program would. */
export class ExampleApi {
  private readonly createdIds: string[] = [];

  constructor(private readonly token: string) {}

  async create(values: ExampleValues) {
    const { item } = await this.send<{ item: StoredExample }>('POST', '', {
      blocks: { blocks: [] },
      ...values,
    });
    this.createdIds.push(item.id);
    return item;
  }

  async read(id: string) {
    const { item } = await this.send<{ item: StoredExample | null }>(
      'GET',
      `/${id}`
    );
    return item;
  }

  async update(id: string, values: Partial<ExampleValues>) {
    await this.send('PATCH', `/${id}`, values);
  }

  async remove(id: string) {
    await this.send('DELETE', `/${id}`);
  }

  /** Keeps the list on one page for the tests that look for a record there. */
  async removeCreated() {
    for (const id of this.createdIds) {
      if (await this.read(id)) {
        await this.remove(id);
      }
    }
  }

  private async send<T>(method: string, path: string, body?: object) {
    return await send<T>(method, `example${path}`, this.token, body);
  }
}

/** The edit screen, by the names a person sees. */
export class EditScreen {
  readonly name: Locator;
  readonly startTime: Locator;
  readonly showOnWebsite: Locator;
  readonly handout: Locator;
  readonly content: Locator;
  readonly saveButton: Locator;
  readonly saved: Locator;
  readonly problem: Locator;
  readonly leaveDialog: Locator;
  readonly deleteButton: Locator;
  readonly deleteDialog: Locator;

  constructor(readonly page: Page) {
    this.name = page.getByLabel('Name', { exact: true });
    this.startTime = page.getByLabel('Start time');
    this.showOnWebsite = page.getByLabel('Show on the website');
    this.handout = page.getByRole('group', { name: 'Handout' });
    this.content = page.locator('.codex-editor [contenteditable="true"]');
    this.saveButton = page.getByRole('button', { name: 'Save', exact: true });
    this.saved = page.getByRole('status').filter({ hasText: 'Saved' });
    this.problem = page.getByRole('alert');
    this.leaveDialog = page.getByRole('dialog', {
      name: 'Leave without saving?',
    });
    this.deleteButton = page.getByRole('button', { name: 'Delete' });
    this.deleteDialog = page.getByRole('dialog', {
      name: 'Are you sure you want to do this?',
    });
  }

  async open(id: string) {
    await this.page.goto(`/content-editor/example/${id}`);
    await this.name.waitFor();
    await this.content.first().waitFor();
  }

  async openFromList(name: string) {
    await this.page.goto('/content-editor/example');
    // A list is a table on a computer and cards on a phone.
    await this.page
      .getByRole('cell', { name, exact: true })
      .or(this.page.getByRole('button', { name, exact: true }))
      .click();
    await this.name.waitFor();
    await this.content.first().waitFor();
  }

  async openTopic(id: string) {
    await this.page.goto(`/content-editor/topic/${id}`);
    await this.name.waitFor();
  }

  /** Presses Delete, then confirms. */
  async delete() {
    await this.deleteButton.click();
    await this.deleteDialog.getByRole('button', { name: 'Delete' }).click();
  }

  async openMenu() {
    const menuButton = this.page.getByRole('button', { name: 'Open menu' });
    if (await menuButton.isVisible()) {
      await menuButton.click();
    }
  }
}

export const test = base.extend<{ api: ExampleApi; editScreen: EditScreen }>({
  // eslint-disable-next-line no-empty-pattern
  api: async ({}, use) => {
    const api = new ExampleApi(token());
    await use(api);
    await api.removeCreated();
  },
  editScreen: async ({ page }, use) => {
    await signIn(page);
    await use(new EditScreen(page));
  },
});

export { expect } from '@playwright/test';

/** A made-up one-page PDF. */
export function pdf(name: string) {
  return {
    name,
    mimeType: 'application/pdf',
    buffer: Buffer.from(
      [
        '%PDF-1.4',
        '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj',
        '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj',
        '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj',
        'trailer<</Root 1 0 R>>',
        '%%EOF',
      ].join('\n')
    ),
  };
}
