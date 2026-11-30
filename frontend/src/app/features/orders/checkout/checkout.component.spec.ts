import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { OrdersApiError, OrdersApiService } from '../orders-api.service';
import { BuyerAddress, CartSummary } from '../orders.models';
import { CheckoutComponent } from './checkout.component';

describe('CheckoutComponent', () => {
  let fixture: ComponentFixture<CheckoutComponent>;
  let mockOrdersApi: jasmine.SpyObj<OrdersApiService>;
  let router: Router;

  const sampleCart: CartSummary = {
    items: [
      {
        id: 1,
        product_id: 101,
        shop_id: 10,
        shop_name: 'Sun & Soil Crafts',
        title: 'Hand-Carved Wooden Elephant',
        quantity: 1,
        unit_price_cents: 6000,
        line_total_cents: 6000,
        available_qty: 4,
        is_available: true,
      },
    ],
    subtotal_cents: 6000,
    currency: 'USD',
  };

  const sampleAddresses: BuyerAddress[] = [
    {
      id: 5,
      label: 'Home',
      full_name: 'Olivia Reed',
      phone: '+1 (512) 555-0187',
      address_line1: '123 Barton Springs Rd',
      address_line2: 'Apt 4B',
      city: 'Austin',
      state: 'TX',
      postal_code: '78701',
      country_code: 'US',
      is_default: true,
    },
  ];

  beforeEach(async () => {
    mockOrdersApi = jasmine.createSpyObj<OrdersApiService>('OrdersApiService', [
      'getCart',
      'listAddresses',
      'createAddress',
      'checkout',
    ]);

    await TestBed.configureTestingModule({
      imports: [CheckoutComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: OrdersApiService, useValue: mockOrdersApi },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CheckoutComponent);
    router = TestBed.inject(Router);
  });

  it('redirects to /cart when cart is empty', () => {
    mockOrdersApi.getCart.and.returnValue(of({ items: [], subtotal_cents: 0, currency: 'USD' }));
    mockOrdersApi.listAddresses.and.returnValue(of(sampleAddresses));
    const navSpy = spyOn(router, 'navigate');

    fixture.detectChanges();

    expect(navSpy).toHaveBeenCalledWith(['/cart']);
  });

  it('requires both checkboxes to be ticked before enabling Continue to PayHere, then calls checkout with Idempotency-Key and navigates to /payments/redirect/:id', () => {
    mockOrdersApi.getCart.and.returnValue(of(sampleCart));
    mockOrdersApi.listAddresses.and.returnValue(of(sampleAddresses));
    mockOrdersApi.checkout.and.returnValue(
      of({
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
      }),
    );
    const navSpy = spyOn(router, 'navigate');

    fixture.detectChanges();

    const submitBtn = fixture.nativeElement.querySelector(
      '[data-testid="continue-to-payhere-checkout-btn"]',
    ) as HTMLButtonElement;
    expect(submitBtn.disabled).toBeTrue();

    const policyCb = fixture.nativeElement.querySelector(
      '[data-testid="return-policy-checkbox"]',
    ) as HTMLInputElement;
    const customsCb = fixture.nativeElement.querySelector(
      '[data-testid="customs-checkbox"]',
    ) as HTMLInputElement;

    policyCb.click();
    fixture.detectChanges();
    expect(submitBtn.disabled).toBeTrue();

    customsCb.click();
    fixture.detectChanges();
    expect(submitBtn.disabled).toBeFalse();

    submitBtn.click();

    expect(mockOrdersApi.checkout).toHaveBeenCalledTimes(1);
    const [addrArg, keyArg] = mockOrdersApi.checkout.calls.mostRecent().args;
    expect(addrArg).toBe(5);
    expect(keyArg.length).toBeGreaterThanOrEqual(10);
    expect(navSpy).toHaveBeenCalledWith(['/payments/redirect', '42']);
  });

  it('reuses the same Idempotency-Key on retry and displays backend error message', () => {
    mockOrdersApi.getCart.and.returnValue(of(sampleCart));
    mockOrdersApi.listAddresses.and.returnValue(of(sampleAddresses));
    mockOrdersApi.checkout.and.returnValue(
      throwError(
        () => new OrdersApiError(422, 'Shipping is unavailable for the selected destination'),
      ),
    );

    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector('[data-testid="return-policy-checkbox"]') as HTMLInputElement
    ).click();
    (
      fixture.nativeElement.querySelector('[data-testid="customs-checkbox"]') as HTMLInputElement
    ).click();
    fixture.detectChanges();

    const submitBtn = fixture.nativeElement.querySelector(
      '[data-testid="continue-to-payhere-checkout-btn"]',
    ) as HTMLButtonElement;

    submitBtn.click();
    fixture.detectChanges();

    const alert = fixture.nativeElement.querySelector(
      '[data-testid="checkout-error-alert"]',
    ) as HTMLElement;
    expect(alert.textContent).toContain('Shipping is unavailable for the selected destination');

    submitBtn.click();
    expect(mockOrdersApi.checkout).toHaveBeenCalledTimes(2);
    const firstKey = mockOrdersApi.checkout.calls.argsFor(0)[1];
    const secondKey = mockOrdersApi.checkout.calls.argsFor(1)[1];
    expect(firstKey).toBe(secondKey);
  });
});
