import { expect, test } from '@playwright/test';

test('open circuit tabs expose overflow controls and keep the active tab visible', async ({ page }) => {
  await page.goto('/');

  await page.getByRole('button', { name: 'PLC', exact: true }).click();
  await expect(page.getByTestId('plc-document-tab-bar')).toBeVisible();
  await page.getByRole('button', { name: '2D', exact: true }).click();

  const newCircuitTab = page.getByTitle('New MechaSim circuit tab');
  for (let tabCount = 1; tabCount < 8; tabCount += 1) {
    await newCircuitTab.click();
  }

  const tabs = page.getByRole('tab');
  const viewport = page.getByTestId('circuit-tabs-viewport');
  await expect(tabs).toHaveCount(8);
  await expect(page.getByTestId('scroll-circuit-tabs-right')).toBeVisible();

  await page.getByTestId('scroll-circuit-tabs-right').click();
  await expect.poll(() => viewport.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await expect(page.getByTestId('scroll-circuit-tabs-left')).toBeVisible();

  await tabs.first().focus();
  await page.keyboard.press('End');
  const lastTab = tabs.last();
  await expect(lastTab).toHaveAttribute('aria-selected', 'true');
  await expect(lastTab).toBeFocused();

  const lastTabVisibility = await lastTab.evaluate((tab) => {
    const tabRect = tab.getBoundingClientRect();
    const viewportRect = tab.parentElement?.parentElement?.getBoundingClientRect();
    return {
      visible: Boolean(
        viewportRect && tabRect.left >= viewportRect.left && tabRect.right <= viewportRect.right
      ),
      tab: { left: tabRect.left, right: tabRect.right },
      viewport: viewportRect && { left: viewportRect.left, right: viewportRect.right },
      scroll: tab.parentElement?.parentElement && {
        left: tab.parentElement.parentElement.scrollLeft,
        width: tab.parentElement.parentElement.scrollWidth,
        clientWidth: tab.parentElement.parentElement.clientWidth,
      },
    };
  });
  expect(lastTabVisibility.visible, JSON.stringify(lastTabVisibility)).toBe(true);
});
