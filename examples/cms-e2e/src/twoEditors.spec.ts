import { EditScreen, expect, signIn, test } from './admin';

test('refuses the second of two saves and keeps what was typed', async ({
  api,
  browser,
  contextOptions,
  editScreen: bob,
}, testInfo) => {
  const { id } = await api.create({ name: 'Sunday service' });
  const aliceContext = await browser.newContext(contextOptions);
  const alicePage = await aliceContext.newPage();
  await signIn(alicePage);
  const alice = new EditScreen(alicePage);

  await alice.open(id);
  await bob.open(id);

  await alice.startTime.fill('09:30');
  await alice.saveButton.click();
  await expect(alice.saved).toBeVisible();

  await bob.name.fill('Sunday worship');
  await bob.saveButton.click();
  await expect(bob.problem).toContainText(
    'This example was changed after you opened it.'
  );
  await expect(bob.name).toHaveValue('Sunday worship');
  await bob.page.screenshot({
    path: testInfo.outputPath('two-editors-refused.png'),
  });
  expect(await api.read(id)).toMatchObject({
    name: 'Sunday service',
    startTime: '09:30',
  });

  // Saving again without looking is refused again.
  await expect(bob.saveButton).not.toHaveAttribute('aria-disabled', 'true');
  await bob.saveButton.click();
  await expect(bob.saveButton).not.toHaveAttribute('aria-disabled', 'true');
  expect((await api.read(id))?.name).toBe('Sunday service');

  const newTab = bob.page.context().waitForEvent('page');
  await bob.problem.getByRole('link', { name: /in a new tab/ }).click();
  const latest = new EditScreen(await newTab);
  await expect(latest.startTime).toHaveValue('09:30');
  await expect(bob.name).toHaveValue('Sunday worship');

  await bob.problem
    .getByRole('button', { name: 'Discard my changes and load it here' })
    .click();
  await expect(bob.startTime).toHaveValue('09:30');
  await expect(bob.name).toHaveValue('Sunday service');
  await bob.name.fill('Sunday worship');
  await bob.saveButton.click();
  await expect(bob.saved).toBeVisible();
  expect(await api.read(id)).toMatchObject({
    name: 'Sunday worship',
    startTime: '09:30',
  });
  await aliceContext.close();
});

test('lets one person save several times in a row', async ({
  api,
  editScreen,
}) => {
  const { id } = await api.create({ name: 'Sunday service' });
  await editScreen.open(id);

  for (const name of ['Sunday worship', 'Morning worship']) {
    await editScreen.name.fill(name);
    await expect(editScreen.saved).toBeHidden();
    await expect(editScreen.saveButton).not.toHaveAttribute(
      'aria-disabled',
      'true'
    );
    await editScreen.saveButton.click();
    await expect(editScreen.saved).toBeVisible();
    expect((await api.read(id))?.name).toBe(name);
  }
});

test('says when the record was deleted', async ({ api, editScreen }) => {
  const { id } = await api.create({ name: 'Sunday service' });
  await editScreen.open(id);
  await api.remove(id);

  await editScreen.name.fill('Sunday worship');
  await editScreen.saveButton.click();

  await expect(editScreen.problem).toContainText(
    'This example was deleted after you opened it.'
  );
  await expect(editScreen.name).toHaveValue('Sunday worship');
});
