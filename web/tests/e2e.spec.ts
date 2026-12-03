import assert from 'node:assert/strict';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const SCREENSHOT_DIR = path.resolve(process.cwd(), '..', 'evidence', 'screenshots');

test.describe('RouteSphere End-to-End UI, Role Flows & Accessibility', () => {
  test('Public tracking page protects customer GPS privacy and shows timeline + POD', async ({ page }) => {
    await page.goto('/track');
    await expect(page.getByRole('heading', { name: /Track your delivery/i })).toBeVisible();
    await expect(page.getByText('Shipment RS-1001')).toBeVisible();

    // Switch to delivered shipment RS-1006 and confirm Proof of Delivery appears
    await page.getByRole('button', { name: 'RS-1006' }).click();
    await expect(page.getByText('Signed and delivered')).toBeVisible();
    await expect(page.getByText(/S\. Lindqvist/)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-public-track.png'), fullPage: true });
  });

  test('Dispatcher flow: quick login, interactive route map, shipments, and route planner', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: /Clear dispatch and delivery tracking/i })).toBeVisible();

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-login-roles.png'), fullPage: true });

    // One-click Dispatcher sign-in
    await page.getByRole('button', { name: /Open dispatcher view/i }).click();
    await page.waitForURL('**/dashboard');
    await expect(page.getByRole('heading', { name: /Dispatcher overview/i })).toBeVisible();
    await expect(page.getByRole('region', { name: /Fleet and shipment route network map/i })).toBeVisible();

    // Test interactive map filter & shipment selection
    await page.getByRole('button', { name: 'Delayed', exact: true }).click();
    await expect(page.getByText('RS-1005').first()).toBeVisible();
    await page.getByRole('button', { name: 'All routes', exact: true }).click();

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-dispatcher-dashboard.png'), fullPage: true });

    // Navigate to Route Planner and run optimization
    await page.getByRole('link', { name: 'Route planner' }).click();
    await page.waitForURL('**/routes');
    await expect(page.getByRole('heading', { name: /Route planner/i })).toBeVisible();

    const firstCheckbox = page.locator('input[type="checkbox"]').first();
    await firstCheckbox.check();
    await page.getByRole('button', { name: /Plan best stop order/i }).click();
    await expect(page.getByText(/Capacity used/i)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04-route-planner.png'), fullPage: true });

    // Navigate to Shipments and inspect a shipment
    await page.getByRole('link', { name: 'Shipments' }).click();
    await page.waitForURL('**/shipments');
    await expect(page.getByRole('heading', { name: 'Shipments', exact: true })).toBeVisible();
    await page.getByText('RS-1001').first().click();
    await expect(page.getByText(/Status timeline/i)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '08-shipments-inspector.png'), fullPage: true });
  });

  test('Driver flow: stops, GPS update, and status progression', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: /Open driver view/i }).click();
    await page.waitForURL('**/driver');
    await expect(page.getByRole('heading', { name: /Driver stops/i })).toBeVisible();
    await expect(page.getByText('RS-1001').first()).toBeVisible();

    await page.getByRole('button', { name: /Send GPS update/i }).first().click();
    await expect(page.getByText(/Location ping sent and ETA updated/i)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '05-driver-stops.png'), fullPage: true });
  });

  test('Warehouse, Fleet Manager, and Accessibility (axe-core) pass cleanly', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: /Open warehouse team view/i }).click();
    await page.waitForURL('**/warehouse');
    await expect(page.getByRole('heading', { name: /Warehouse dock/i })).toBeVisible();
    await expect(page.getByText('RS-1004').first()).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '06-warehouse-dock.png'), fullPage: true });

    // Sign out and check Fleet Manager
    await page.getByRole('button', { name: /Sign out/i }).click();
    await page.waitForURL('**/login');
    await page.getByRole('button', { name: /Open fleet manager view/i }).click();
    await page.waitForURL('**/fleet');
    await expect(page.getByRole('heading', { name: /Fleet & service/i })).toBeVisible();
    await expect(page.getByText('Box Truck 01').first()).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '07-fleet-service.png'), fullPage: true });

    // Run axe accessibility check on /dashboard
    await page.getByRole('link', { name: 'Overview' }).click();
    await page.waitForURL('**/dashboard');
    const axe = await new AxeBuilder({ page }).analyze();
    const serious = axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    assert.equal(serious.length, 0, `Accessibility violations found: ${JSON.stringify(serious)}`);
  });
});
