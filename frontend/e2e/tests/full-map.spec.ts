import { test, expect } from '@playwright/test';

test.describe('Full Map', () => {
  test('root redirects to full map', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL('/map');
  });

  test('loads map and timeline controls', async ({ page }) => {
    await page.goto('/map');

    await expect(page.locator('.map-page')).toBeVisible();
    await page.waitForSelector('.leaflet-container', { timeout: 15_000 });
    await expect(page.locator('.leaflet-container')).toBeVisible();

    await expect(page.locator('select.metric-select')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Layer' })).toBeChecked();
    await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
    await expect(page.getByRole('slider', { name: 'Date' })).toBeVisible();
  });

  test('timeline opens on the newest frame and steps back', async ({ page }) => {
    await page.goto('/map');
    const slider = page.getByRole('slider', { name: 'Date' });
    await expect(slider).toBeVisible({ timeout: 15_000 });

    // The newest frame is the last position on the track.
    const max = await slider.getAttribute('max');
    await expect(slider).toHaveValue(max ?? '');

    const dateLabel = page.locator('.time-slider-date-text');
    const before = ((await dateLabel.textContent()) ?? '').trim();
    await page.getByRole('button', { name: 'Previous' }).click();
    await expect(dateLabel).not.toHaveText(before);
  });

  test('timeline playback advances the selected date', async ({ page }) => {
    await page.goto('/map');
    await expect(page.getByRole('slider', { name: 'Date' })).toBeVisible({ timeout: 15_000 });

    // Hide the layer so playback is not waiting on tiles.
    await page.locator('label.switch').click();
    await expect(page.getByRole('checkbox', { name: 'Layer' })).not.toBeChecked();

    const dateLabel = page.locator('.time-slider-date-text');
    const before = ((await dateLabel.textContent()) ?? '').trim();
    await page.getByRole('button', { name: 'Play' }).click();
    await expect(dateLabel).not.toHaveText(before, { timeout: 5_000 });
  });
});
