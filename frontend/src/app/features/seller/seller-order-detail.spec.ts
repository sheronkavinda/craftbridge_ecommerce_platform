import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AccountApiService } from '../account/account-api.service';
import { SellerApi } from './seller-api.service';
import { SellerOrder } from './seller.models';
import { SellerOrderDetail } from './seller-order-detail';

describe('SellerOrderDetail', () => {
  let fixture: ComponentFixture<SellerOrderDetail>;
  let mockSellerApi: jasmine.SpyObj<SellerApi>;

  const processingOrder: SellerOrder = {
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
    address_snapshot: {
      full_name: 'Olivia Reed',
      address_line1: '123 Maplewood Drive',
      city: 'Austin',
      state: 'TX',
      postal_code: '78701',
      country_code: 'US',
    },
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
  };

  beforeEach(async () => {
    mockSellerApi = jasmine.createSpyObj<SellerApi>('SellerApi', ['order', 'updateFulfillment']);

    await TestBed.configureTestingModule({
      imports: [SellerOrderDetail],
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
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: convertToParamMap({ id: '101' }),
            },
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SellerOrderDetail);
  });

  it('disables Mark as shipped until tracking number is provided, then submits PATCH fulfillment', () => {
    mockSellerApi.order.and.returnValue(of({ item: processingOrder }));
    mockSellerApi.updateFulfillment.and.returnValue(of({ message: 'Fulfillment updated' }));

    fixture.detectChanges();

    const btn = fixture.nativeElement.querySelector(
      '[data-testid="mark-shipped-btn"]',
    ) as HTMLButtonElement;
    expect(btn.disabled).toBeTrue();

    fixture.componentInstance.shipmentForm.controls.tracking_number.setValue('LK123456789');
    fixture.detectChanges();
    expect(btn.disabled).toBeFalse();

    btn.click();
    expect(mockSellerApi.updateFulfillment).toHaveBeenCalledWith(101, {
      status: 'shipped',
      carrier: 'Sri Lanka Post',
      tracking_number: 'LK123456789',
      note: undefined,
    });
  });

  it('keeps Mark as shipped disabled when order is already shipped', () => {
    mockSellerApi.order.and.returnValue(
      of({
        item: {
          ...processingOrder,
          status: 'shipped',
          carrier: 'Sri Lanka Post',
          tracking_number: 'LK123456789',
        },
      }),
    );

    fixture.detectChanges();

    const btn = fixture.nativeElement.querySelector(
      '[data-testid="mark-shipped-btn"]',
    ) as HTMLButtonElement;
    expect(btn.disabled).toBeTrue();
    expect(
      fixture.nativeElement.querySelector('[data-testid="mark-delivered-btn"]'),
    ).toBeTruthy();
  });

  it('displays backend error banner when updateFulfillment fails with 409', () => {
    mockSellerApi.order.and.returnValue(of({ item: processingOrder }));
    mockSellerApi.updateFulfillment.and.returnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 409,
            error: { error: 'Invalid fulfillment transition' },
          }),
      ),
    );

    fixture.detectChanges();
    fixture.componentInstance.shipmentForm.controls.tracking_number.setValue('LK123456789');
    fixture.detectChanges();

    const btn = fixture.nativeElement.querySelector(
      '[data-testid="mark-shipped-btn"]',
    ) as HTMLButtonElement;
    btn.click();
    fixture.detectChanges();

    const errBanner = fixture.nativeElement.querySelector(
      '[data-testid="fulfillment-error-banner"]',
    ) as HTMLElement;
    expect(errBanner.textContent).toContain('Invalid fulfillment transition');
  });
});
