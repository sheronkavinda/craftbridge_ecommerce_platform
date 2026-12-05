import { expect, test } from '@playwright/test';

for (const { provider, role } of [
  { provider: 'local_mock', role: 'buyer' },
  { provider: 'local_mock', role: 'seller' }, // AuthService prefers seller when an account has both roles.
  { provider: 'payhere_sandbox', role: 'buyer' },
] as const) {
  test(`checkout click opens ${provider} payment with stored role ${role} without a document submit`, async ({ page }) => {
    let checkoutPosts = 0;
    let initiationPosts = 0;
    const documents: string[] = [];
    page.on('request', request => {
      if (request.resourceType() === 'document') documents.push(request.url());
    });
    await page.addInitScript((storedRole) => {
      localStorage.setItem('access_token', 'browser-test-token');
      localStorage.setItem('auth_expires_at', String(Date.now() + 60_000));
      localStorage.setItem('user_role', storedRole);
    }, role);
    await page.route('http://localhost:8080/api/v1/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const respond = (body: unknown) => route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
        body: JSON.stringify(body),
      });
      if (path === '/api/v1/me/cart') return respond({
        items: [{ id: 1, product_id: 101, shop_id: 10, shop_name: 'Shop', title: 'Vase',
          quantity: 1, unit_price_cents: 6000, line_total_cents: 6000,
          available_qty: 2, is_available: true }], subtotal_cents: 6000, currency: 'USD',
      });
      if (path === '/api/v1/me/addresses') return respond({ addresses: [{
        id: 5, label: 'Home', full_name: 'Buyer', phone: '', address_line1: '1 Main St',
        address_line2: '', city: 'Austin', state: 'TX', postal_code: '78701', country_code: 'US', is_default: true,
      }] });
      if (path === '/api/v1/checkout' && request.method() === 'POST') {
        checkoutPosts++;
        expect(request.headers()['idempotency-key']).toBeTruthy();
        return respond({ message: 'Pending order created', order: { id: 42 } });
      }
      if (path === '/api/v1/orders/42/payments' && request.method() === 'POST') {
        initiationPosts++;
        return respond({ data: { attempt_id: 'att-browser-test', provider, status: 'PENDING',
          checkout: { checkout_url: provider === 'local_mock' ? '/payments/test/att-browser-test' : 'https://sandbox.payhere.lk/pay/checkout',
            method: provider === 'local_mock' ? 'GET' : 'POST', fields: { amount: '60.00', currency: 'USD' } } } });
      }
      if (path === '/api/v1/me/payments/att-browser-test') return respond({ data: {
        id: 'att-browser-test', order_id: '42', order_number: 'CB-42', status: 'PENDING',
        amount_cents: 6000, amount: '60.00', currency: 'USD', provider, created_at: new Date().toISOString(),
      } });
      return respond({ items: [] });
    });

    await page.goto('/checkout');
    await page.getByTestId('return-policy-checkbox').check();
    await page.getByTestId('customs-checkbox').check();
    const button = page.getByTestId('continue-to-payhere-checkout-btn');
    await expect(button).toBeEnabled();
    expect(await button.getAttribute('type')).toBe('button');
    expect(await button.evaluate(el => el.closest('form'))).toBeNull();
    await button.click();

    if (provider === 'local_mock') {
      await expect(page).toHaveURL(/\/payments\/test\/att-browser-test$/);
      await expect(page.getByRole('heading', { name: 'Test Payment' })).toBeVisible();
    } else {
      await expect(page).toHaveURL(/\/payments\/redirect\/42$/);
      await expect(page.getByTestId('continue-to-payhere-btn')).toBeVisible();
    }
    expect(checkoutPosts).toBe(1);
    expect(initiationPosts).toBe(1);
    expect(documents).toHaveLength(1);
  });
}
