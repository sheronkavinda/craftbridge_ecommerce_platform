import { expect, test, type Page } from '@playwright/test';

const API_BASE = '**/api/v1';
const ORDER_ID = 4317;
const ORDER_DATE = '2026-11-13T10:00:00Z';

async function signInAs(page: Page, role: 'admin' | 'buyer'): Promise<void> {
  await page.addInitScript((userRole) => {
    localStorage.setItem('access_token', `e2e-${userRole}-token`);
    localStorage.setItem('user_id', userRole === 'admin' ? '84' : '85');
    localStorage.setItem('user_name', userRole === 'admin' ? 'Test Admin' : 'Test Buyer');
    localStorage.setItem('user_role', userRole);
  }, role);
  await page.route(`${API_BASE}/auth/me`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      json: {
        id: role === 'admin' ? 84 : 85,
        name: role === 'admin' ? 'Test Admin' : 'Test Buyer',
        email: `${role}@example.test`,
        roles: [role],
      },
    });
  });
}

async function mockOrderDetail(page: Page): Promise<void> {
  await page.route(new RegExp(`/api/v1/admin/orders/${ORDER_ID}(?:\\?.*)?$`), async (route) => {
    expect(route.request().method()).toBe('GET');
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      json: {
        data: {
          id: ORDER_ID,
          status: 'completed',
          payment_status: 'paid',
          subtotal_cents: 11_345,
          shipping_total_cents: 1_000,
          grand_total_cents: 12_345,
          currency: 'USD',
          created_at: ORDER_DATE,
          seller_orders: [{
            id: 9281,
            shop_id: 701,
            shop_name: 'Harbor Looms',
            status: 'completed',
            subtotal_cents: 11_345,
            shipping_cents: 1_000,
            shipment_status: 'delivered',
            carrier: 'Sri Lanka Post',
            tracking_reference: 'E2E-TRACK-4317',
            items: [{
              id: 52,
              product_id: 904,
              title: 'Handwoven Wall Hanging',
              unit_price_cents: 11_345,
              quantity: 1,
              line_total_cents: 11_345,
            }],
          }],
          payment: {
            provider_reference: 'E2E-PAY-4317',
            captured_amount_cents: 12_345,
            completed_refund_total_cents: 12_345,
            net_captured_cents: 0,
            remaining_refundable_cents: 0,
            refunds: [{
              id: 'e2e-refund-4317',
              amount_cents: 12_345,
              status: 'COMPLETED',
              reason: 'ITEM_DAMAGED',
              date: '2026-11-14T12:00:00Z',
            }],
          },
        },
      },
    });
  });
}

test.describe('Member 06 — Admin orders and reports', () => {
  test('filters Admin Orders by payment status and preserves the filter after opening an order', async ({ page }) => {
    await signInAs(page, 'admin');
    const requestedStatuses: string[] = [];
    await page.route(/\/api\/v1\/admin\/orders(?:\?.*)?$/, async (route) => {
      const status = new URL(route.request().url()).searchParams.get('payment_status') ?? '';
      requestedStatuses.push(status);
      const paidOrder = {
        id: ORDER_ID,
        status: 'completed',
        payment_status: 'paid',
        grand_total_cents: 12_345,
        currency: 'USD',
        created_at: ORDER_DATE,
        seller_order_count: 1,
      };
      const failedOrder = {
        id: 4318,
        status: 'cancelled',
        payment_status: 'failed',
        grand_total_cents: 2_500,
        currency: 'USD',
        created_at: ORDER_DATE,
        seller_order_count: 1,
      };
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        json: { data: { items: status === 'paid' ? [paidOrder] : [paidOrder, failedOrder], total: status === 'paid' ? 1 : 2, limit: 20, offset: 0 } },
      });
    });
    await mockOrderDetail(page);

    await page.goto('/admin/orders');
    await expect(page.getByRole('heading', { name: 'Orders' })).toBeVisible();
    await expect(page.getByRole('link', { name: '#4318' })).toBeVisible();
    await page.getByRole('combobox', { name: 'Payment status' }).selectOption('paid');
    await expect(page).toHaveURL(/\/admin\/orders\?.*payment_status=paid/);
    await expect(page.getByRole('link', { name: '#4317' })).toBeVisible();
    await expect(page.getByRole('link', { name: '#4318' })).toHaveCount(0);
    expect(requestedStatuses).toContain('paid');

    await page.getByRole('link', { name: '#4317' }).click();
    await expect(page.getByRole('heading', { name: 'Order #4317' })).toBeVisible();
    await page.getByRole('link', { name: 'Back to Orders' }).click();
    await expect(page).toHaveURL(/\/admin\/orders\?.*payment_status=paid/);
    await expect(page.getByRole('combobox', { name: 'Payment status' })).toHaveValue('paid');
    await expect(page.getByRole('link', { name: '#4317' })).toBeVisible();
    await expect(page.getByRole('link', { name: '#4318' })).toHaveCount(0);
    expect(requestedStatuses.at(-1)).toBe('paid');
  });

  test('shows a fully refunded order with its seller suborder and completed refund history', async ({ page }) => {
    await signInAs(page, 'admin');
    await mockOrderDetail(page);

    await page.goto(`/admin/orders/${ORDER_ID}`);
    await expect(page.getByRole('heading', { name: 'Order #4317' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Harbor Looms' })).toBeVisible();
    await expect(page.getByRole('row', { name: /Handwoven Wall Hanging/ })).toContainText('$113.45 USD');

    const payment = page.getByRole('region', { name: 'Payment and refunds' });
    await expect(payment.getByText('Captured', { exact: true }).locator('..')).toContainText('$123.45 USD');
    await expect(payment.getByText('Completed refunds', { exact: true }).locator('..')).toContainText('$123.45 USD');
    await expect(payment.getByText('Net captured', { exact: true }).locator('..')).toContainText('$0.00 USD');
    await expect(payment.getByText('Remaining refundable', { exact: true }).locator('..')).toContainText('$0.00 USD');
    const refundHistory = page.getByRole('table', { name: 'Refund history for order #4317' });
    await expect(refundHistory.getByRole('row', { name: /Completed/ })).toContainText('$123.45 USD');
    await expect(refundHistory).toContainText('Item damaged');
  });

  test('renders USD report arithmetic and exports numeric USD CSV amounts', async ({ page }) => {
    await signInAs(page, 'admin');
    const gross = 292;
    const refunds = 50;
    const net = 242;
    expect(gross - refunds).toBe(net);
    await page.route(new RegExp('/api/v1/reports/revenue(?:\\?.*)?$'), async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        json: { data: { gross_verified_payments: gross, total_refunds: refunds, net_revenue: net, verified_payment_count: 1, refund_count: 1, generated_at: ORDER_DATE } },
      });
    });
    await page.route(new RegExp('/api/v1/reports/revenue/daily(?:\\?.*)?$'), async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        json: { data: [{ date: '2026-11-13', verified_payments: gross, refunds, net_revenue: net }] },
      });
    });
    await page.route(new RegExp('/api/v1/reports/sellers(?:\\?.*)?$'), async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        json: { data: [{ seller_id: 'e2e-seller-701', store_name: 'Harbor Looms', order_count: 1, verified_payments: gross, refunds, net_revenue: net }] },
      });
    });

    await page.goto('/admin/reports');
    await expect(page.getByRole('heading', { name: 'Reports' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Gross verified payments' }).locator('../..')).toContainText('$292.00 USD');
    await expect(page.getByRole('heading', { name: 'Completed refunds' }).locator('../..')).toContainText('$50.00 USD');
    await expect(page.getByRole('heading', { name: 'Net revenue' }).locator('../..')).toContainText('$242.00 USD');
    await expect(page.getByRole('table', { name: 'Seller sales performance' })).toContainText('$242.00 USD');

    await page.evaluate(() => {
      const captured = window as Window & { e2eCsvBlobs?: Blob[] };
      captured.e2eCsvBlobs = [];
      const original = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (value: Blob | MediaSource): string => {
        if (value instanceof Blob) captured.e2eCsvBlobs?.push(value);
        return original(value);
      };
    });
    await page.getByRole('button', { name: 'Export daily revenue breakdown as CSV' }).click();
    const dailyCsv = await page.evaluate(async () => {
      const captured = window as Window & { e2eCsvBlobs?: Blob[] };
      return captured.e2eCsvBlobs?.[0]?.text();
    });
    expect(dailyCsv?.replace(/^\uFEFF/, '').trim().split(/\r?\n/)).toEqual([
      'date,verified_payments_usd,refunds_usd,net_revenue_usd',
      '2026-11-13,292,50,242',
    ]);

    await page.getByRole('button', { name: 'Export seller sales report as CSV' }).click();
    const sellerCsv = await page.evaluate(async () => {
      const captured = window as Window & { e2eCsvBlobs?: Blob[] };
      return captured.e2eCsvBlobs?.[1]?.text();
    });
    expect(sellerCsv?.replace(/^\uFEFF/, '').trim().split(/\r?\n/)).toEqual([
      'seller_id,store_name,order_count,verified_payments_usd,refunds_usd,net_revenue_usd',
      'e2e-seller-701,Harbor Looms,1,292,50,242',
    ]);
  });

  test('redirects a signed-in buyer away from Admin Orders', async ({ page }) => {
    await signInAs(page, 'buyer');
    let adminOrdersRequested = false;
    await page.route(/\/api\/v1\/admin\/orders(?:\?.*)?$/, async (route) => {
      adminOrdersRequested = true;
      await route.fulfill({ status: 403, contentType: 'application/json', json: { error: 'Forbidden' } });
    });

    await page.goto('/admin/orders');
    await expect(page).toHaveURL(/\/login$/);
    expect(adminOrdersRequested).toBe(false);
  });
});
