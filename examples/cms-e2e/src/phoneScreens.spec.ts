import { EditScreen, expect, test } from './admin';
import {
  findAccessibilityProblems,
  findHardToTouch,
  findTooWide,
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
    expect
      .soft(await findAccessibilityProblems(page), 'accessibility')
      .toEqual([]);
  });
}
