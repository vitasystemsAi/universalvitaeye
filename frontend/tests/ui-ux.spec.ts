import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const RGB = {
  navy: 'rgb(11, 29, 58)',
  elevated: 'rgb(19, 43, 82)',
  cream: 'rgb(247, 242, 226)',
  parrot: 'rgb(119, 214, 38)',
  parrotHover: 'rgb(92, 184, 22)',
  greenText: 'rgb(46, 125, 27)',
  ink: 'rgb(15, 23, 42)',
};

async function paint(page: Page, selector: string) {
  return page.locator(selector).first().evaluate((el) => getComputedStyle(el).backgroundColor);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('vitastay_theme', 'light');
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('sign-in renders the pinned color tokens', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/auth/login');

  await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible();
  expect(await paint(page, '[data-surface="canvas"]')).toBe(RGB.navy);
  expect(await paint(page, '[data-surface="elevated"]')).toBe(RGB.elevated);
  expect(await paint(page, '[data-surface="cream"]')).toBe(RGB.cream);

  const tokens = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return {
      navy: style.getPropertyValue('--vs-navy').trim().toLowerCase(),
      elevated: style.getPropertyValue('--vs-elevated').trim().toLowerCase(),
      cream: style.getPropertyValue('--vs-cream').trim().toLowerCase(),
      parrot: style.getPropertyValue('--vs-parrot').trim().toLowerCase(),
      parrotHover: style.getPropertyValue('--vs-parrot-hover').trim().toLowerCase(),
      greenText: style.getPropertyValue('--vs-green-text').trim().toLowerCase(),
      ink: style.getPropertyValue('--vs-text-on-light').trim().toLowerCase(),
    };
  });
  expect(tokens).toEqual({
    navy: '#0b1d3a',
    elevated: '#132b52',
    cream: '#f7f2e2',
    parrot: '#77d626',
    parrotHover: '#5cb816',
    greenText: '#2e7d1b',
    ink: '#0f172a',
  });

  const cta = page.getByRole('button', { name: 'Sign In' });
  await expect(cta).toHaveCSS('background-color', RGB.parrot);
  await expect(cta).toHaveCSS('color', RGB.ink);
  await cta.hover();
  await expect(cta).toHaveCSS('background-color', RGB.parrotHover);

  const forgot = page.getByRole('link', { name: 'Forgot password?' });
  await expect(forgot).toHaveCSS('color', RGB.greenText);
});

test('sign-in has no WCAG 2.1 AA contrast or ARIA violations', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/auth/login');
  await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible();

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();

  const blocking = results.violations.filter((violation) =>
    violation.id === 'color-contrast' || violation.id.startsWith('aria-'),
  );
  expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
});

test('keyboard focus shows the parrot ring', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/auth/login');
  await page.mouse.move(0, 0);
  await page.getByRole('button', { name: 'Sign In' }).focus();
  await expect(page.getByRole('button', { name: 'Sign In' })).toBeFocused();

  const ring = await page.getByRole('button', { name: 'Sign In' }).evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      style: style.outlineStyle,
      width: style.outlineWidth,
      color: style.outlineColor,
    };
  });
  expect(ring.style).toBe('solid');
  expect(ring.width).toBe('2px');
  expect(ring.color).toBe(RGB.parrot);
});

test('desktop and mobile sign-in do not overflow or cover controls', async ({ page }) => {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 768, height: 1024 },
    { width: 375, height: 812 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/auth/login');
    await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible();

    const frame = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(frame.scrollWidth).toBeLessThanOrEqual(frame.clientWidth);

    const overlaps = await page.evaluate(() => {
      const nodes = [...document.querySelectorAll('a, button, input')].filter((el) => {
        const box = el.getBoundingClientRect();
        return box.width > 2 && box.height > 2;
      });
      const hits: string[] = [];
      for (let i = 0; i < nodes.length; i += 1) {
        for (let j = i + 1; j < nodes.length; j += 1) {
          if (nodes[i].contains(nodes[j]) || nodes[j].contains(nodes[i])) continue;
          const a = nodes[i].getBoundingClientRect();
          const b = nodes[j].getBoundingClientRect();
          const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (overlapX > 4 && overlapY > 4) {
            hits.push(`${nodes[i].tagName}:${nodes[i].textContent?.trim()} | ${nodes[j].tagName}:${nodes[j].textContent?.trim()}`);
          }
        }
      }
      return hits;
    });
    expect(overlaps).toEqual([]);
  }
});

test('sign-in screenshots at desktop and mobile', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/auth/login');
  await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible();
  await expect(page).toHaveScreenshot('login-desktop.png', { animations: 'disabled', caret: 'hide', fullPage: true });

  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible();
  await expect(page).toHaveScreenshot('login-mobile.png', { animations: 'disabled', caret: 'hide', fullPage: true });
});
