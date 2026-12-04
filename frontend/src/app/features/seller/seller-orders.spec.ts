import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AccountApiService } from '../account/account-api.service';
import { SellerApi } from './seller-api.service';
import { SellerOrder } from './seller.models';
import { SellerOrders } from './seller-orders';

describe('SellerOrders', () => {
  let fixture: ComponentFixture<SellerOrders>;
  let mockSellerApi: jasmine.SpyObj<SellerApi>;

  const sampleOrders: SellerOrder[] = [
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
      items: [
        {
          id: 1,
          product_id: 55,
          title: 'Handcrafted Ceramic Serving Bowl',
          unit_price_cents: 6000,
          quantity: 1,
          line_total_cents: 6000,
        },
      ],
      events: [],
    },
    {
      id: 102,
      order_id: 43,
      shop_id: 10,
      shop_name: 'Serendib Studio',
      subtotal_cents: 4000,
      shipping_cents: 700,
      currency: 'USD',
      status: 'shipped',
      payment_status: 'paid',
      buyer_name: 'Marcus Chen',
      created_at: '2026-11-30T10:00:00Z',
      address_snapshot: null,
      items: [],
      events: [],
    },
  ];

  beforeEach(async () => {
    mockSellerApi = jasmine.createSpyObj<SellerApi>('SellerApi', ['orders']);

    await TestBed.configureTestingModule({
      imports: [SellerOrders],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: SellerApi, useValue: mockSellerApi },
        {
          provide: AccountApiService,
          useValue: {
            me: () =>
              of({ id: 5, name: 'Serendib Studio', email: 'serendib@example.com', roles: ['seller'] }),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SellerOrders);
  });

  it('renders rows and filters by fulfillment status tab', () => {
    mockSellerApi.orders.and.returnValue(of({ items: sampleOrders }));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelectorAll('[data-testid="seller-order-row"]').length).toBe(2);

    const shippedTab = fixture.nativeElement.querySelector(
      '[data-testid="seller-orders-filter-tab"][data-filter-value="shipped"]',
    ) as HTMLButtonElement;
    shippedTab.click();
    fixture.detectChanges();

    const rows = fixture.nativeElement.querySelectorAll('[data-testid="seller-order-row"]');
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain('Marcus Chen');
  });

  it('renders Refunded and Partially refunded chips and excludes fully refunded orders from Processing tab', () => {
    mockSellerApi.orders.and.returnValue(
      of({
        items: [
          { ...sampleOrders[0], refunded_cents: 6800 },
          { ...sampleOrders[1], status: 'processing', refunded_cents: 1000 },
        ],
      }),
    );
    fixture.detectChanges();

    const rowsAll = fixture.nativeElement.querySelectorAll('[data-testid="seller-order-row"]');
    expect(rowsAll.length).toBe(2);
    expect(rowsAll[0].textContent).toContain('Refunded');
    expect(rowsAll[1].textContent).toContain('Partially refunded');

    const processingTab = fixture.nativeElement.querySelector(
      '[data-testid="seller-orders-filter-tab"][data-filter-value="processing"]',
    ) as HTMLButtonElement;
    expect(processingTab.textContent).toContain('1');
    processingTab.click();
    fixture.detectChanges();

    const rowsProcessing = fixture.nativeElement.querySelectorAll('[data-testid="seller-order-row"]');
    expect(rowsProcessing.length).toBe(1);
    expect(rowsProcessing[0].textContent).toContain('Marcus Chen');
  });

  it('renders empty state when there are no paid orders', () => {
    mockSellerApi.orders.and.returnValue(of({ items: [] }));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="seller-orders-empty"]')).toBeTruthy();
  });

  it('renders error alert when loading fails', () => {
    mockSellerApi.orders.and.returnValue(throwError(() => new Error('Service unavailable')));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="seller-orders-error"]')).toBeTruthy();
  });
});
