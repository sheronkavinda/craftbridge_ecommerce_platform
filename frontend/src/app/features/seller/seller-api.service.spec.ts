import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { SellerApi } from './seller-api.service';

describe('SellerApi (orders & fulfillment)', () => {
  let api: SellerApi;
  let httpMock: HttpTestingController;
  const base = environment.apiBaseUrl.replace(/\/+$/, '');

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(SellerApi);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('lists seller orders from GET /seller/orders', () => {
    api.orders().subscribe((res) => {
      expect(res.items.length).toBe(1);
      expect(res.items[0].id).toBe(101);
      expect(res.items[0].buyer_name).toBe('Olivia Reed');
    });

    const req = httpMock.expectOne(`${base}/seller/orders`);
    expect(req.request.method).toBe('GET');
    req.flush({
      items: [
        {
          id: 101,
          order_id: 42,
          shop_id: 10,
          shop_name: 'Serendib Studio',
          subtotal_cents: 6000,
          shipping_cents: 800,
          currency: 'USD',
          status: 'processing',
          payment_status: 'paid',
          buyer_name: 'Olivia Reed',
          created_at: '2026-12-01T10:00:00Z',
          address_snapshot: null,
          items: [],
          events: [],
        },
      ],
    });
  });

  it('loads a single seller order from GET /seller/orders/:id', () => {
    api.order(101).subscribe((res) => {
      expect(res.item.id).toBe(101);
      expect(res.item.shop_name).toBe('Serendib Studio');
    });

    const req = httpMock.expectOne(`${base}/seller/orders/101`);
    expect(req.request.method).toBe('GET');
    req.flush({
      item: {
        id: 101,
        order_id: 42,
        shop_id: 10,
        shop_name: 'Serendib Studio',
        subtotal_cents: 6000,
        shipping_cents: 800,
        currency: 'USD',
        status: 'processing',
        payment_status: 'paid',
        buyer_name: 'Olivia Reed',
        created_at: '2026-12-01T10:00:00Z',
        address_snapshot: null,
        items: [],
        events: [],
      },
    });
  });

  it('submits fulfillment update via PATCH /seller/orders/:id/fulfillment', () => {
    api
      .updateFulfillment(101, {
        status: 'shipped',
        carrier: 'Sri Lanka Post',
        tracking_number: 'LK123456789',
      })
      .subscribe((res) => {
        expect(res.message).toBe('Fulfillment updated');
      });

    const req = httpMock.expectOne(`${base}/seller/orders/101/fulfillment`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({
      status: 'shipped',
      carrier: 'Sri Lanka Post',
      tracking_number: 'LK123456789',
    });
    req.flush({ message: 'Fulfillment updated' });
  });
});
