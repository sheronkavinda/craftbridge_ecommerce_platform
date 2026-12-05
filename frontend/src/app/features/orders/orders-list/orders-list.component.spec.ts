import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AccountApiService } from '../../account/account-api.service';
import { CartCountService } from '../../../core/cart/cart-count.service';
import { OrdersApiError, OrdersApiService } from '../orders-api.service';
import { OrdersListComponent } from './orders-list.component';

describe('OrdersListComponent', () => {
  let fixture: ComponentFixture<OrdersListComponent>;
  let mockOrdersApi: jasmine.SpyObj<OrdersApiService>;

  beforeEach(async () => {
    mockOrdersApi = jasmine.createSpyObj<OrdersApiService>('OrdersApiService', ['listOrders']);

    await TestBed.configureTestingModule({
      imports: [OrdersListComponent],
      providers: [
        provideRouter([]),
        { provide: CartCountService, useValue: { count: signal<number | null>(null), refresh: () => {} } },
        { provide: OrdersApiService, useValue: mockOrdersApi },
        {
          provide: AccountApiService,
          useValue: {
            me: () =>
              of({ id: 1, name: 'Nimali Perera', email: 'nimali@example.com', roles: ['buyer'] }),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(OrdersListComponent);
  });

  it('renders orders list with status chips and view link', () => {
    mockOrdersApi.listOrders.and.returnValue(
      of([
        {
          id: 42,
          grand_total_cents: 11500,
          payment_status: 'paid',
          status: 'processing',
          created_at: '2026-11-27T10:00:00Z',
        },
      ]),
    );

    fixture.detectChanges();

    const row = fixture.nativeElement.querySelector('[data-testid="orders-table-row"]') as HTMLElement;
    expect(row.textContent).toContain('Order #42');
    expect(row.textContent).toContain('$115.00 USD');
    expect(row.textContent).toContain('Processing');
    expect(row.textContent).toContain('Paid');
  });

  it('renders empty state when buyer has no orders', () => {
    mockOrdersApi.listOrders.and.returnValue(of([]));

    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="orders-empty"]')).toBeTruthy();
  });

  it('renders error alert when loading orders fails', () => {
    mockOrdersApi.listOrders.and.returnValue(
      throwError(() => new OrdersApiError(500, 'Internal server error')),
    );

    fixture.detectChanges();

    const errEl = fixture.nativeElement.querySelector('[data-testid="orders-error"]') as HTMLElement;
    expect(errEl.textContent).toContain('Internal server error');
  });
});
