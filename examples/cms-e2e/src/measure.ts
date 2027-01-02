import AxeBuilder from '@axe-core/playwright';
import { Page } from '@playwright/test';

/**
 * Waits until nothing on the page moves any more, apart from endless animations
 * such as a spinner. A fixed wait can be too short, because a busy browser
 * sometimes draws nothing for longer than that.
 */
export async function waitForAnimations(page: Page) {
  await page.evaluate(async () => {
    // One that is about to start may need a frame or two.
    for (let stillFrames = 0; stillFrames < 3; stillFrames++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const moving = document
        .getAnimations()
        .filter(
          ({ playState, effect }) =>
            playState === 'running' &&
            effect?.getComputedTiming().endTime !== Infinity
        );
      if (moving.length > 0) {
        // A canceled one rejects, and is over as well.
        await Promise.all(
          moving.map(({ finished }) => finished.catch(() => undefined))
        );
        stillFrames = -1;
      }
    }
  });
}

/**
 * What would make a person scroll sideways. A box of its own that scrolls is
 * fine for a site's wide content, but only when `allowScrollingBoxes` is set.
 */
export async function findTooWide(page: Page, allowScrollingBoxes = false) {
  return await page.evaluate((allowBoxes) => {
    const width = document.documentElement.clientWidth;
    const isScroller = (element: Element) =>
      /auto|scroll/.test(getComputedStyle(element).overflowX) &&
      element.scrollWidth > element.clientWidth + 1;
    const describe = (element: Element) =>
      element.outerHTML.replace(/\s+/g, ' ').slice(0, 140);

    const isCutOff = (element: Element) => {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) {
        return false;
      }
      const isOutside = box.right > width + 1 || box.left < -1;
      for (
        let parent: Element | null = element;
        isOutside && parent;
        parent = parent.parentElement
      ) {
        const style = getComputedStyle(parent);
        if (
          style.visibility === 'hidden' ||
          (parent !== element &&
            (isScroller(parent) || style.overflowX === 'hidden'))
        ) {
          return false;
        }
      }
      return isOutside;
    };

    // `.ct` is a hint that Editor.js shows beside a button for a mouse.
    const elements = Array.from(
      document.body.querySelectorAll('*:not(.ct, .ct *)')
    );
    return [
      ...(document.documentElement.scrollWidth > width + 1 ||
      window.innerWidth > width + 1
        ? [`the page is ${document.documentElement.scrollWidth}px wide`]
        : []),
      ...(allowBoxes ? [] : elements.filter(isScroller).map(describe)),
      ...elements.filter(isCutOff).map(describe),
    ];
  }, allowScrollingBoxes);
}

/** Buttons and fields that are hard to hit, or that make an iPhone zoom in. */
export async function findHardToTouch(page: Page) {
  return await page.evaluate(() => {
    const findArea = (element: Element): DOMRect => {
      const areas = [element.getBoundingClientRect()];
      // A tap on a label works as well as one on its box.
      for (const label of Array.from(
        (element as HTMLInputElement).labels ?? []
      )) {
        areas.push(label.getBoundingClientRect());
        if (
          getComputedStyle(label, '::after').position === 'absolute' &&
          label.offsetParent
        ) {
          areas.push(label.offsetParent.getBoundingClientRect());
        }
      }
      return areas.reduce((largest, area) =>
        area.width * area.height > largest.width * largest.height
          ? area
          : largest
      );
    };
    const name = (element: Element) =>
      `${element.tagName.toLowerCase()} "${(
        element.getAttribute('aria-label') ||
        element.textContent ||
        element.getAttribute('placeholder') ||
        element.className
      )
        .trim()
        .slice(0, 50)}"`;
    const isVisible = (element: Element) =>
      element.checkVisibility({
        checkOpacity: true,
        checkVisibilityCSS: true,
      });

    const controls = Array.from(
      document.querySelectorAll(
        'button, a[href], input, select, textarea, [role="button"], [role="option"], [data-item-name]'
      )
    ).filter(
      (element) => isVisible(element) && !(element as HTMLInputElement).disabled
    );
    const problems: string[] = [];
    for (const element of controls) {
      const { width, height } = findArea(element);
      const isInText =
        element.tagName === 'A' &&
        getComputedStyle(element).display === 'inline';
      if (width > 0 && !isInText && (width < 43.5 || height < 43.5)) {
        problems.push(
          `${name(element)} is ${Math.round(width)} by ${Math.round(height)}`
        );
      }
    }
    for (const element of Array.from(
      document.querySelectorAll(
        'input:not([type=checkbox]):not([type=file]), select, textarea, [contenteditable="true"]'
      )
    ).filter(isVisible)) {
      const size = parseFloat(getComputedStyle(element).fontSize);
      if (size < 16) {
        problems.push(`${name(element)} has ${size}px text`);
      }
    }
    return [...new Set(problems)];
  });
}

/**
 * Fields whose big label lies over something that the field shows. Some always
 * show something: an empty date says `mm/dd/yyyy`.
 */
export async function findCoveredText(page: Page) {
  return await page.evaluate(() => {
    const alwaysShow =
      /^(date|datetime-local|time|month|week|color|range|file)$/;
    const showsSomething = (field: Element) =>
      field instanceof HTMLButtonElement
        ? Array.from(field.querySelectorAll('div')).some((part) =>
            Array.from(part.childNodes).some(
              (node) => node.nodeType === 3 && node.textContent?.trim()
            )
          )
        : alwaysShow.test((field as HTMLInputElement).type) ||
          (field as HTMLInputElement).value !== '';

    return Array.from(document.querySelectorAll('span[aria-hidden]')).flatMap(
      (label) => {
        const field = label.parentElement?.querySelector(
          ':scope > div > :is(input, textarea, button)'
        );
        if (
          !field ||
          !showsSomething(field) ||
          getComputedStyle(label).opacity === '0'
        ) {
          return [];
        }
        // The small label is above the text, in the field's padding.
        const box = label.getBoundingClientRect();
        const text =
          field.getBoundingClientRect().top +
          parseFloat(getComputedStyle(field).paddingTop);
        return box.top + box.height / 2 > text
          ? [`${label.textContent} covers its field`]
          : [];
      }
    );
  });
}

export async function findAccessibilityProblems(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    // Editor.js moves through its list with the arrow keys instead.
    .exclude('.ce-popover__items')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  return violations.flatMap(({ id, nodes }) =>
    nodes.map(({ target }) => `${id}: ${target.join(' ')}`)
  );
}
