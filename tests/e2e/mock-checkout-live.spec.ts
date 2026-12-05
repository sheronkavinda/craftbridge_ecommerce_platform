import { expect, request, test } from '@playwright/test';

test('one live checkout click creates one order and opens Test Payment', async ({ page }) => {
  test.skip(process.env['LIVE_MOCK_CHECKOUT'] !== '1', 'Requires an explicitly selected local mock API and migrated database');
  const api = await request.newContext({ baseURL: 'http://localhost:8080' });
  let token = '';
  let orderId: number | null = null;
  try {
    const productsResponse = await api.get('/api/v1/products?page=1&page_size=5');
    expect(productsResponse.ok()).toBeTruthy();
    const products = (await productsResponse.json()).items as Array<{ id: number; available_qty: number }>;
    const product = products.find(item => item.available_qty > 0);
    expect(product).toBeTruthy();

    const unique = crypto.randomUUID();
    const registration = await api.post('/api/v1/auth/register', { data: {
      name: 'Checkout browser test', email: `checkout-${unique}@example.invalid`, password: `Test-${unique}`,
    } });
    expect(registration.status()).toBe(201);
    const auth = await registration.json() as { access_token: string };
    token = auth.access_token;
    const headers = { Authorization: `Bearer ${token}` };
    const cart = await api.post('/api/v1/me/cart/items', { headers, data: { product_id: product!.id, quantity: 1 } });
    expect(cart.status()).toBe(201);
    const address = await api.post('/api/v1/me/addresses', { headers, data: {
      label: 'Test', full_name: 'Checkout browser test', phone: '', address_line1: '1 Main St',
      address_line2: '', city: 'Austin', state: 'TX', postal_code: '78701', country_code: 'US', is_default: true,
    } });
    expect(address.status()).toBe(201);

    await page.addInitScript((buyerToken) => {
      localStorage.setItem('access_token', buyerToken);
      localStorage.setItem('auth_expires_at', String(Date.now() + 60_000));
      localStorage.setItem('user_role', 'buyer');
    }, token);
    let checkoutPosts = 0;
    let initiationPosts = 0;
    page.on('request', req => {
      const path = new URL(req.url()).pathname;
      if (req.method() === 'POST' && path === '/api/v1/checkout') checkoutPosts++;
      if (req.method() === 'POST' && /\/api\/v1\/orders\/\d+\/payments$/.test(path)) initiationPosts++;
    });
    page.on('response', async res => {
      if (res.request().method() === 'POST' && new URL(res.url()).pathname === '/api/v1/checkout' && res.ok()) {
        const body = await res.json() as { order: { id: number } };
        orderId = body.order.id;
      }
    });
    await page.goto('/checkout');
    await page.getByTestId('return-policy-checkbox').check();
    await page.getByTestId('customs-checkbox').check();
    await page.getByTestId('continue-to-payhere-checkout-btn').click();
    await expect(page).toHaveURL(/\/payments\/test\/att-[^/]+$/);
    await expect(page.getByRole('heading', { name: 'Test Payment' })).toBeVisible();
    expect(checkoutPosts).toBe(1);
    expect(initiationPosts).toBe(1);
    expect(orderId).not.toBeNull();
    const ordersResponse = await api.get('/api/v1/me/orders', { headers });
    expect(ordersResponse.ok()).toBeTruthy();
    const orders = (await ordersResponse.json()).items as Array<{ id: number }>;
    expect(orders.filter(item => item.id === orderId)).toHaveLength(1);
  } finally {
    if (token && orderId !== null) {
      await api.post(`/api/v1/me/orders/${orderId}/cancel`, { headers: { Authorization: `Bearer ${token}` } });
    }
    await api.dispose();
  }
});
