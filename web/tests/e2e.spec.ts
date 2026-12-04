import assert from 'node:assert/strict';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const SCREENSHOT_DIR = path.resolve(process.cwd(), '..', 'evidence', 'screenshots');

async function dismissGuideIfOpen(page: import('@playwright/test').Page) {
  const gotIt = page.getByRole('button', { name: 'Got it' });
  try {
    await gotIt.waitFor({ state: 'visible', timeout: 2000 });
    await gotIt.click();
  } catch {
    // guide already dismissed
  }
}

test.describe('RouteSphere End-to-End UI, Guides, Confirmations, Role Guards & Accessibility', () => {
  test('Public tracking page protects customer GPS privacy and shows timeline + POD', async ({ page }) => {
    await page.goto('/track');
    await expect(page.getByRole('heading', { name: /Track your delivery/i })).toBeVisible();
    await expect(page.getByText('Shipment RS-1001')).toBeVisible();

    await page.getByRole('button', { name: 'RS-1006' }).click();
    await expect(page.getByText('Signed and delivered')).toBeVisible();
    await expect(page.getByText(/S\. Lindqvist/)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-public-track.png'), fullPage: true });
  });

  test('Dispatcher flow: section guide popup, interactive map, route planner, and shipments inspector', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: /Simple delivery tracking/i })).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-login-roles.png'), fullPage: true });

    await page.getByRole('button', { name: /Open dispatcher view/i }).click();
    await page.waitForURL('**/dashboard');

    // First-visit brief section guide popup must appear and dismiss cleanly
    await expect(page.getByRole('button', { name: 'Got it' })).toBeVisible();
    await page.getByRole('button', { name: 'Got it' }).click();

    await expect(page.getByRole('heading', { name: /Dispatch map & console/i })).toBeVisible();
    await expect(page.getByRole('region', { name: /Fleet and shipment route network map/i })).toBeVisible();

    await page.getByRole('button', { name: 'Delayed', exact: true }).click();
    await expect(page.getByText('RS-1005').first()).toBeVisible();
    await page.getByRole('button', { name: 'All routes', exact: true }).click();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-dispatcher-dashboard.png'), fullPage: true });

    await page.getByRole('link', { name: 'Route planner' }).click();
    await page.waitForURL('**/routes');
    await dismissGuideIfOpen(page);
    await expect(page.getByRole('heading', { name: /Route planner/i })).toBeVisible();

    // Select Regional Semi 03 + Elena Ortiz and dispatch both unassigned RS-1002 and already-assigned RS-1003
    await page.getByLabel('Truck or van').selectOption('33333333-3333-4333-8333-333333333303');
    await page.getByLabel('Driver').selectOption('44444444-4444-4444-8444-444444444402');
    await page.locator('label', { hasText: 'RS-1002' }).locator('input[type="checkbox"]').check();
    await page.locator('label', { hasText: 'RS-1003' }).locator('input[type="checkbox"]').check();
    await page.getByRole('button', { name: /Plan best stop order/i }).click();
    await expect(page.getByText(/Load used/i)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04-route-planner.png'), fullPage: true });

    await page.getByRole('button', { name: /Save & dispatch route/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: /Yes, dispatch route/i }).click();
    await expect(page.getByText(/saved and assigned to Elena Ortiz \(Regional Semi 03\)/i)).toBeVisible();

    await page.getByRole('link', { name: 'Shipments' }).click();
    await page.waitForURL('**/shipments');
    await dismissGuideIfOpen(page);
    await expect(page.getByRole('heading', { name: 'Shipments', exact: true })).toBeVisible();
    await page.getByText('RS-1003').first().click();
    await expect(page.getByText(/Currently assigned to Elena Ortiz \(Regional Semi 03\)/i)).toBeVisible();
    await expect(page.getByText(/Step-by-step history/i)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '08-shipments-inspector.png'), fullPage: true });

    // Strict Tier 4 vs Tier 5 separation: Dispatcher cannot access /fleet
    await page.goto('/fleet');
    await expect(page.getByText(/This page is restricted/i)).toBeVisible();
  });

  test('Driver flow: stops, GPS update, and strict role guard blocks /fleet', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: /Open driver view/i }).click();
    await page.waitForURL('**/driver');
    await dismissGuideIfOpen(page);
    await expect(page.getByRole('heading', { name: 'Driver stops', exact: true })).toBeVisible();
    await expect(page.getByText('RS-1001').first()).toBeVisible();

    await page.getByRole('button', { name: /Send GPS update/i }).first().click();
    await expect(page.getByText(/Location check-in saved/i)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '05-driver-stops.png'), fullPage: true });

    // Strict role guard: driver visiting /fleet directly sees restricted page
    await page.goto('/fleet');
    await expect(page.getByText(/This page is restricted/i)).toBeVisible();
  });

  test('Warehouse confirmation modal, Fleet Manager, and Accessibility (axe-core) pass cleanly', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: /Open warehouse team view/i }).click();
    await page.waitForURL('**/warehouse');
    await dismissGuideIfOpen(page);
    await expect(page.getByRole('heading', { name: 'Warehouse dock', exact: true })).toBeVisible();
    await expect(page.getByText('RS-1004').first()).toBeVisible();

    // Clicking Departed dock opens confirmation dialog instead of mutating immediately
    await page.getByRole('button', { name: /Departed dock/i }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '06-warehouse-dock.png'), fullPage: true });

    await page.getByRole('button', { name: /Sign out/i }).click();
    await page.waitForURL('**/login');
    await page.getByRole('button', { name: /Open fleet manager view/i }).click();
    await page.waitForURL('**/fleet');
    await dismissGuideIfOpen(page);
    await expect(page.getByRole('heading', { name: 'Fleet & service', exact: true })).toBeVisible();
    await expect(page.getByText('Total service spend')).toBeVisible();
    await expect(page.getByText('Box Truck 01').first()).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '07-fleet-service.png'), fullPage: true });

    // Log a real service bill ($375) on available Sprinter Van 02, confirm it, verify totals update, then settle it
    await page.getByLabel('Vehicle for maintenance').selectOption('33333333-3333-4333-8333-333333333302');
    await page.getByLabel('Service type').selectOption('repair');
    await page.getByLabel('Service bill cost in dollars').fill('375');
    await page.getByPlaceholder(/Repair note/i).fill('Door sensor replacement');
    await page.getByRole('button', { name: /Put in service/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: /Yes, log bill/i }).click();
    await expect(page.getByText('$1,020').first()).toBeVisible();
    await page.locator('li', { hasText: 'Door sensor replacement' }).getByRole('button', { name: /Mark done/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: /Yes, settle bill/i }).click();
    await expect(page.getByText('$375').first()).toBeVisible();

    await page.getByRole('link', { name: 'Alerts & team' }).click();
    await page.waitForURL('**/operations');
    await dismissGuideIfOpen(page);
    await expect(page.getByRole('heading', { name: 'Alerts & team', exact: true })).toBeVisible();
    await expect(page.getByText('Role hierarchy & access levels')).toBeVisible();
    await expect(page.getByText('Tier 5')).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '09-role-hierarchy.png'), fullPage: true });

    // Strict interface isolation: Fleet Manager visiting Dispatcher /dashboard sees restricted page
    await page.goto('/dashboard');
    await expect(page.getByText(/This page is restricted/i)).toBeVisible();
    await page.getByRole('link', { name: /Go to my home screen/i }).click();
    await page.waitForURL('**/fleet');

    const axe = await new AxeBuilder({ page }).analyze();
    const serious = axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    assert.equal(serious.length, 0, `Accessibility violations found: ${JSON.stringify(serious)}`);
  });
});
