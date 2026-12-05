import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AccountApiService } from '../../account/account-api.service';
import { CartCountService } from '../../../core/cart/cart-count.service';
import { PaymentsApiService } from '../../payments/payments-api.service';
import { FILE_SAVER } from '../../payments/shared/browser-actions.tokens';
import { OrdersApiService } from '../orders-api.service';
import { Order, TrackingInfo } from '../orders.models';
import { CONFIRM_CANCEL_ORDER, OrderDetailComponent } from './order-detail.component';

describe('OrderDetailComponent', () => {
  let fixture: ComponentFixture<OrderDetailComponent>;
  let mockOrdersApi: jasmine.SpyObj<OrdersApiService>;
  let mockPaymentsApi: jasmine.SpyObj<PaymentsApiService>;
  let fileSaverSpy: jasmine.Spy<(blob: Blob, filename: string) => void>;

  const baseOrder: Order = {
    id: 42,
    buyer_id: 7,
    address_id: 5,
    address_snapshot: {
      full_name: 'Emily Carter',
      phone: '+1 555-0100',
      address_line1: '123 Maple Avenue',
      address_line2: 'Apt 4B',
      city: 'Brooklyn',
      state: 'NY',
      postal_code: '11211',
      country_code: 'US',
    },
    subtotal_cents: 10000,
    shipping_total_cents: 1500,
    grand_total_cents: 11500,
    currency: 'USD',
    payment_status: 'paid',
    status: 'processing',
    expires_at: '2099-11-27T12:00:00Z',
    created_at: '2026-11-27T10:00:00Z',
    seller_orders: [
      {
        id: 101,
        shop_id: 10,
        shop_name: 'Serendib Studio',
        subtotal_cents: 6000,
        shipping_cents: 800,
        status: 'shipped',
        items: [
          {
            id: 1,
            product_id: 501,
            title: 'Handwoven Seagrass Basket',
            unit_price_cents: 6000,
            quantity: 1,
            line_total_cents: 6000,
          },
        ],
      },
      {
        id: 102,
        shop_id: 20,
        shop_name: 'Ceylon Clay',
        subtotal_cents: 4000,
        shipping_cents: 700,
        status: 'processing',
        items: [
          {
            id: 2,
            product_id: 502,
            title: 'Handcrafted Ceramic Mug Set',
            unit_price_cents: 4000,
            quantity: 1,
            line_total_cents: 4000,
          },
        ],
      },
    ],
  };

  const sampleTracking: TrackingInfo[] = [
    {
      seller_order_id: 101,
      shop_name: 'Serendib Studio',
      fulfillment_status: 'shipped',
      carrier: 'Sri Lanka Post',
      tracking_number: 'LK123456789',
      events: [
        { status: 'processing', note: 'Packing', created_at: '2026-11-27T10:30:00Z' },
        { status: 'shipped', note: 'Dispatched', created_at: '2026-11-27T11:00:00Z' },
      ],
    },
    {
      seller_order_id: 102,
      shop_name: 'Ceylon Clay',
      fulfillment_status: 'processing',
      carrier: null,
      tracking_number: null,
      events: [],
    },
  ];

  beforeEach(async () => {
    mockOrdersApi = jasmine.createSpyObj<OrdersApiService>('OrdersApiService', [
      'getOrder',
      'getTracking',
      'cancelOrder',
    ]);
    mockPaymentsApi = jasmine.createSpyObj<PaymentsApiService>('PaymentsApiService', [
      'downloadReceipt',
    ]);
    fileSaverSpy = jasmine.createSpy('FILE_SAVER');

    await TestBed.configureTestingModule({
      imports: [OrderDetailComponent],
      providers: [
        provideRouter([]),
        { provide: CartCountService, useValue: { count: signal<number | null>(null), refresh: () => {} } },
        { provide: OrdersApiService, useValue: mockOrdersApi },
        { provide: PaymentsApiService, useValue: mockPaymentsApi },
        { provide: FILE_SAVER, useValue: fileSaverSpy },
        { provide: CONFIRM_CANCEL_ORDER, useValue: () => true },
        {
          provide: AccountApiService,
          useValue: {
            me: () =>
              of({ id: 7, name: 'Emily Carter', email: 'emily@example.com', roles: ['buyer'] }),
          },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: convertToParamMap({ id: '42' }),
            },
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(OrderDetailComponent);
  });

  it('renders shipment cards, tracking details, pending tracking notice, and downloads receipt for paid orders', () => {
    mockOrdersApi.getOrder.and.returnValue(of(baseOrder));
    mockOrdersApi.getTracking.and.returnValue(of(sampleTracking));
    const blob = new Blob(['<html>receipt</html>'], { type: 'text/html' });
    mockPaymentsApi.downloadReceipt.and.returnValue(
      of({ blob, filename: 'receipt-RCP-42.html' }),
    );

    fixture.detectChanges();

    expect(
      (fixture.nativeElement.querySelector('[data-testid="order-detail-heading"]') as HTMLElement)
        .textContent,
    ).toContain('Order #42');
    expect(fixture.nativeElement.querySelectorAll('[data-testid="shipment-card"]').length).toBe(2);
    expect(
      (fixture.nativeElement.querySelector('[data-testid="tracking-details"]') as HTMLElement)
        .textContent,
    ).toContain('LK123456789');
    expect(
      (fixture.nativeElement.querySelector('[data-testid="tracking-pending-notice"]') as HTMLElement)
        .textContent,
    ).toContain('Tracking information will be available once your order ships');
    expect(fixture.nativeElement.querySelector('[data-testid="cancel-order-btn"]')).toBeNull();

    const downloadBtn = fixture.nativeElement.querySelector(
      '[data-testid="download-receipt-btn"]',
    ) as HTMLButtonElement;
    downloadBtn.click();
    expect(mockPaymentsApi.downloadReceipt).toHaveBeenCalledWith('42');
    expect(fileSaverSpy).toHaveBeenCalledWith(blob, 'receipt-RCP-42.html');
  });

  it('shows Pay now and Cancel order for pending_payment orders and reloads after cancellation', () => {
    const pendingOrder: Order = {
      ...baseOrder,
      payment_status: 'pending',
      status: 'pending_payment',
    };
    mockOrdersApi.getOrder.and.returnValue(of(pendingOrder));
    mockOrdersApi.getTracking.and.returnValue(of([]));
    mockOrdersApi.cancelOrder.and.returnValue(of({ message: 'Order cancelled' }));

    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="download-receipt-btn"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-testid="pay-now-link"]')).toBeTruthy();

    const cancelBtn = fixture.nativeElement.querySelector(
      '[data-testid="cancel-order-btn"]',
    ) as HTMLButtonElement;
    cancelBtn.click();

    expect(mockOrdersApi.cancelOrder).toHaveBeenCalledWith(42);
    expect(mockOrdersApi.getOrder).toHaveBeenCalledTimes(2);
  });

  it('offers a review link only for items in their own delivered seller suborder', () => {
    mockOrdersApi.getOrder.and.returnValue(of({
      ...baseOrder,
      seller_orders: [
        { ...baseOrder.seller_orders[0], status: 'delivered' },
        { ...baseOrder.seller_orders[1], status: 'processing' },
      ],
    }));
    mockOrdersApi.getTracking.and.returnValue(of([]));

    fixture.detectChanges();

    const cards = fixture.nativeElement.querySelectorAll('[data-testid="shipment-card"]') as NodeListOf<HTMLElement>;
    const link = cards[0].querySelector('a[href*="/review"]') as HTMLAnchorElement;
    expect(link.textContent).toContain('Write a review');
    expect(link.getAttribute('href')).toContain('/products/501/review?order_item_id=1');
    expect(cards[1].querySelector('a[href*="/review"]')).toBeNull();
  });
});
