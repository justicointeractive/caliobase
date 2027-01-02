import { EditScreen, expect, test } from './admin';
import {
  findAccessibilityProblems,
  findCoveredText,
  findHardToTouch,
  findTooWide,
  waitForAnimations,
} from './measure';
import { openScreen, screens } from './phoneScreens';

for (const screen of screens) {
  test(`${screen.name} works on a phone`, async ({ page, api }, testInfo) => {
    await openScreen(screen, { page, api, editScreen: new EditScreen(page) });
    await page.screenshot({ path: testInfo.outputPath(`${screen.name}.png`) });

    expect
      .soft(await findTooWide(page, screen.hasWideContent), 'too wide')
      .toEqual([]);
    expect.soft(await findHardToTouch(page), 'hard to touch').toEqual([]);
    expect.soft(await findCoveredText(page), 'covered').toEqual([]);
    expect
      .soft(await findAccessibilityProblems(page), 'accessibility')
      .toEqual([]);
  });
}

test('a measurement waits until the page stops moving', async ({ page }) => {
  await page.setContent(`
    <style>
      body { margin: 0 }
      div { width: 100px; height: 20px; transition: transform 500ms }
      .away { transform: translateX(-100px) }
      .spinner { animation: spin 1s linear infinite }
      @keyframes spin { to { transform: rotate(360deg) } }
    </style>
    <div class="spinner"></div>
    <div class="away" id="menu"></div>
    <div class="away" id="canceled"></div>
  `);
  await page.evaluate(() => {
    requestAnimationFrame(() => {
      for (const element of Array.from(document.querySelectorAll('.away'))) {
        element.classList.remove('away');
      }
      setTimeout(() => document.getElementById('canceled')?.remove(), 100);
    });
  });

  await waitForAnimations(page);

  const box = await page.locator('#menu').boundingBox();
  expect(box?.x).toBe(0);
});
