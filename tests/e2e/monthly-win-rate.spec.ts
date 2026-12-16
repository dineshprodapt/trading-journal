import { test, expect } from '@playwright/test';

test('monthly win rate defaults to current month and independently summarizes selected months', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-16T10:00:00+05:30'));
  await page.addInitScript(() => localStorage.setItem('trading-journal-demo-v1', JSON.stringify([
    ['2026-12-01', 100], ['2026-12-02', 200], ['2026-12-03', -100], ['2026-12-04', 0],
    ['2026-11-01', -100], ['2026-10-01', 0],
  ].map(([date, pnl]) => ({ date, pnl, startingCapital: null, notes: '', tradeCount: 1, revision: 1 })))));
  await page.goto('/journal');
  const card = page.getByRole('region', { name: 'Monthly win rate', exact: true });
  const month = page.getByLabel('Monthly win rate month', { exact: true });
  await expect(month).toHaveValue('2026-12');
  await expect(card.getByRole('heading')).toHaveText('66.7%');
  await expect(card).toContainText('2 profit · 1 loss · 1 flat');
  await page.getByLabel('Period', { exact: true }).selectOption('2026-11');
  await expect(card.getByRole('heading')).toHaveText('66.7%');
  await month.selectOption('2026-11');
  await expect(card.getByRole('heading')).toHaveText('0.0%');
  await expect(card).toContainText('0 profit · 1 loss · 0 flat');
  await month.selectOption('2026-10');
  await expect(card.getByRole('heading')).toHaveText('—');
  await expect(card).toContainText('0 profit · 0 loss · 1 flat');
  await month.selectOption('2027-01');
  await expect(card.getByRole('heading')).toHaveText('—');
  await expect(card).toContainText('No entries this month');
  for (const width of [1500, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(month).toBeVisible();
    const overflow = await card.evaluate(el => ({ left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right, viewport: innerWidth, width: el.clientWidth, content: el.scrollWidth }));
    expect(overflow.left).toBeGreaterThanOrEqual(0);
    expect(overflow.right).toBeLessThanOrEqual(overflow.viewport);
    expect(overflow.content).toBeLessThanOrEqual(overflow.width);
  }
});
