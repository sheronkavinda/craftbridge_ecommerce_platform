import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { OrdersApiError, OrdersApiService } from '../orders/orders-api.service';
import { CartSummary } from '../orders/orders.models';
import { CartPage } from './cart-page';

describe('CartPage', () => {
  let fixture: ComponentFixture<CartPage>;
  let mockOrdersApi: jasmine.SpyObj<OrdersApiService>;
  let router: Router;

  const sampleCart: CartSummary = {
    items: [
      {
        id: 1,
        product_id: 101,
        shop_id: 10,
        shop_name: 'Serendib Studio',
        title: 'Handwoven Palm Basket',
        quantity: 1,
        unit_price_cents: 6000,
        line_total_cents: 6000,
        available_qty: 5,
        is_available: true,
      },
      {
        id: 2,
        product_id: 102,
        shop_id: 20,
        shop_name: 'Ceylon Clay',
        title: 'Ceramic Mug Set',
        quantity: 2,
        unit_price_cents: 2000,
        line_total_cents: 4000,
        available_qty: 12,
        is_available: true,
      },
    ],
    subtotal_cents: 10000,
    currency: 'USD',
  };

  beforeEach(async () => {
    mockOrdersApi = jasmine.createSpyObj<OrdersApiService>('OrdersApiService', [
      'getCart',
      'updateCartItemQuantity',
      'removeCartItem',
    ]);

    await TestBed.configureTestingModule({
      imports: [CartPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: OrdersApiService, useValue: mockOrdersApi },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CartPage);
    router = TestBed.inject(Router);
  });

  it('groups items by shop, renders subtotal, and navigates to /checkout', () => {
    mockOrdersApi.getCart.and.returnValue(of(sampleCart));
    const navSpy = spyOn(router, 'navigate');

    fixture.detectChanges();

    const groups = fixture.nativeElement.querySelectorAll('[data-testid="cart-shop-group"]');
    expect(groups.length).toBe(2);
    expect(
      (fixture.nativeElement.querySelector('[data-testid="cart-subtotal"]') as HTMLElement).textContent,
    ).toContain('$100.00 USD');

    const checkoutBtn = fixture.nativeElement.querySelector(
      '[data-testid="proceed-to-checkout-btn"]',
    ) as HTMLButtonElement;
    expect(checkoutBtn.disabled).toBeFalse();
    checkoutBtn.click();
    expect(navSpy).toHaveBeenCalledWith(['/checkout']);
  });

  it('updates item quantity via PATCH and refreshes cart', () => {
    mockOrdersApi.getCart.and.returnValue(of(sampleCart));
    mockOrdersApi.updateCartItemQuantity.and.returnValue(of({ message: 'Quantity updated' }));

    fixture.detectChanges();

    const incBtns = fixture.nativeElement.querySelectorAll(
      '[data-testid="cart-qty-increase"]',
    ) as NodeListOf<HTMLButtonElement>;
    incBtns[0].click();

    expect(mockOrdersApi.updateCartItemQuantity).toHaveBeenCalledWith(1, 2);
  });

  it('disables Proceed to Checkout when an item is unavailable', () => {
    mockOrdersApi.getCart.and.returnValue(
      of({
        items: [
          {
            ...sampleCart.items![0],
            is_available: false,
            available_qty: 0,
          },
        ],
        subtotal_cents: 6000,
        currency: 'USD',
      }),
    );

    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="cart-item-unavailable"]'),
    ).toBeTruthy();
    const checkoutBtn = fixture.nativeElement.querySelector(
      '[data-testid="proceed-to-checkout-btn"]',
    ) as HTMLButtonElement;
    expect(checkoutBtn.disabled).toBeTrue();
  });

  it('renders empty state and 401 sign-in link appropriately', () => {
    mockOrdersApi.getCart.and.returnValue(
      throwError(() => new OrdersApiError(401, 'Authentication required')),
    );

    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="cart-signin-link"]')).toBeTruthy();
  });
});
