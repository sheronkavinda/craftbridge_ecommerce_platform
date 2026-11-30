import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { OrdersApiError, OrdersApiService } from './orders-api.service';

describe('OrdersApiService', () => {
  let service: OrdersApiService;
  let httpMock: HttpTestingController;
  const baseUrl = environment.apiBaseUrl.replace(/\/+$/, '');

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(OrdersApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('loads cart and normalizes null items to an empty array', () => {
    service.getCart().subscribe((cart) => {
      expect(cart.items).toEqual([]);
      expect(cart.subtotal_cents).toBe(0);
      expect(cart.currency).toBe('USD');
    });

    const req = httpMock.expectOne(`${baseUrl}/me/cart`);
    expect(req.request.method).toBe('GET');
    req.flush({ items: null, subtotal_cents: 0, currency: 'USD' });
  });

  it('updates and removes cart items using PATCH and DELETE', () => {
    service.updateCartItemQuantity(11, 3).subscribe((res) => {
      expect(res.message).toBe('Quantity updated');
    });
    const patchReq = httpMock.expectOne(`${baseUrl}/me/cart/items/11`);
    expect(patchReq.request.method).toBe('PATCH');
    expect(patchReq.request.body).toEqual({ quantity: 3 });
    patchReq.flush({ message: 'Quantity updated' });

    service.removeCartItem(11).subscribe((res) => {
      expect(res.message).toBe('Item removed');
    });
    const delReq = httpMock.expectOne(`${baseUrl}/me/cart/items/11`);
    expect(delReq.request.method).toBe('DELETE');
    delReq.flush({ message: 'Item removed' });
  });

  it('lists and creates buyer addresses with the real envelopes', () => {
    service.listAddresses().subscribe((addresses) => {
      expect(addresses.length).toBe(1);
      expect(addresses[0].id).toBe(5);
    });
    const getReq = httpMock.expectOne(`${baseUrl}/me/addresses`);
    expect(getReq.request.method).toBe('GET');
    getReq.flush({
      addresses: [
        {
          id: 5,
          label: 'Home',
          full_name: 'Nimali Perera',
          phone: '555-0100',
          address_line1: '123 Maple Ave',
          address_line2: 'Apt 4B',
          city: 'Austin',
          state: 'TX',
          postal_code: '78701',
          country_code: 'US',
          is_default: true,
        },
      ],
    });

    service
      .createAddress({
        label: 'Home',
        full_name: 'Nimali Perera',
        phone: '555-0100',
        address_line1: '123 Maple Ave',
        address_line2: '',
        city: 'Austin',
        state: 'TX',
        postal_code: '78701',
        country_code: 'US',
        is_default: false,
      })
      .subscribe((created) => {
        expect(created.id).toBe(6);
      });
    const postReq = httpMock.expectOne(`${baseUrl}/me/addresses`);
    expect(postReq.request.method).toBe('POST');
    postReq.flush({
      id: 6,
      label: 'Home',
      full_name: 'Nimali Perera',
      phone: '555-0100',
      address_line1: '123 Maple Ave',
      address_line2: '',
      city: 'Austin',
      state: 'TX',
      postal_code: '78701',
      country_code: 'US',
      is_default: false,
    });
  });

  it('posts checkout with Idempotency-Key header and unwraps { message, order }', () => {
    service.checkout(5, 'idem-uuid-123').subscribe((res) => {
      expect(res.message).toBe('Pending order created');
      expect(res.order.id).toBe(42);
    });

    const req = httpMock.expectOne(`${baseUrl}/checkout`);
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('Idempotency-Key')).toBe('idem-uuid-123');
    expect(req.request.body).toEqual({ address_id: 5 });
    req.flush({
      message: 'Pending order created',
      order: {
        id: 42,
        buyer_id: 7,
        address_id: 5,
        address_snapshot: null,
        subtotal_cents: 6000,
        shipping_total_cents: 800,
        grand_total_cents: 6800,
        currency: 'USD',
        payment_status: 'pending',
        status: 'pending_payment',
        expires_at: '2026-11-27T11:30:00Z',
        created_at: '2026-11-27T11:00:00Z',
        seller_orders: [],
      },
    });
  });

  it('unwraps listOrders, getOrder, cancelOrder, and getTracking envelopes', () => {
    service.listOrders().subscribe((items) => {
      expect(items.length).toBe(1);
      expect(items[0].id).toBe(42);
    });
    const listReq = httpMock.expectOne(`${baseUrl}/me/orders`);
    expect(listReq.request.method).toBe('GET');
    listReq.flush({
      items: [
        {
          id: 42,
          grand_total_cents: 6800,
          payment_status: 'paid',
          status: 'processing',
          created_at: '2026-11-27T11:00:00Z',
        },
      ],
    });

    service.getOrder(42).subscribe((order) => {
      expect(order.id).toBe(42);
      expect(order.grand_total_cents).toBe(6800);
    });
    const getReq = httpMock.expectOne(`${baseUrl}/me/orders/42`);
    expect(getReq.request.method).toBe('GET');
    getReq.flush({
      order: {
        id: 42,
        buyer_id: 7,
        address_id: 5,
        address_snapshot: null,
        subtotal_cents: 6000,
        shipping_total_cents: 800,
        grand_total_cents: 6800,
        currency: 'USD',
        payment_status: 'paid',
        status: 'processing',
        expires_at: '2026-11-27T11:30:00Z',
        created_at: '2026-11-27T11:00:00Z',
        seller_orders: [],
      },
    });

    service.cancelOrder(42).subscribe((res) => {
      expect(res.message).toBe('Order cancelled');
    });
    const cancelReq = httpMock.expectOne(`${baseUrl}/me/orders/42/cancel`);
    expect(cancelReq.request.method).toBe('POST');
    cancelReq.flush({ message: 'Order cancelled' });

    service.getTracking(42).subscribe((shipments) => {
      expect(shipments.length).toBe(1);
      expect(shipments[0].shop_name).toBe('Serendib Studio');
    });
    const trackReq = httpMock.expectOne(`${baseUrl}/me/orders/42/tracking`);
    expect(trackReq.request.method).toBe('GET');
    trackReq.flush({
      shipments: [
        {
          seller_order_id: 100,
          shop_name: 'Serendib Studio',
          fulfillment_status: 'processing',
          carrier: null,
          tracking_number: null,
          events: [],
        },
      ],
    });
  });

  it('extracts backend error message into OrdersApiError', () => {
    let captured: OrdersApiError | null = null;
    service.checkout(5, 'idem-1').subscribe({
      error: (err: unknown) => {
        captured = err as OrdersApiError;
      },
    });

    const req = httpMock.expectOne(`${baseUrl}/checkout`);
    req.flush(
      { error: 'Shipping is unavailable for the selected destination' },
      { status: 422, statusText: 'Unprocessable Entity' },
    );

    expect(captured).toBeTruthy();
    expect(captured!.status).toBe(422);
    expect(captured!.message).toBe('Shipping is unavailable for the selected destination');
  });
});
