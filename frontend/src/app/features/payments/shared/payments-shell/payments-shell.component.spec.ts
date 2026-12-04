import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../../../core/auth/auth.service';
import { CartCountService } from '../../../../core/cart/cart-count.service';
import { PaymentsShellComponent } from './payments-shell.component';

describe('PaymentsShellComponent', () => {
  let fixture: ComponentFixture<PaymentsShellComponent>;
  const count = signal<number | null>(2);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PaymentsShellComponent],
      providers: [provideRouter([]),
        { provide: AuthService, useValue: { isLoggedIn: () => true, role: () => 'buyer' } },
        { provide: CartCountService, useValue: { count, refresh: () => {} } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(PaymentsShellComponent);
    fixture.detectChanges();
  });

  it('uses the shared header with real navigation and cart count', () => {
    const header = fixture.nativeElement.querySelector('app-header') as HTMLElement;
    expect(header).toBeTruthy();
    expect(header.textContent).toContain('CraftBridge');
    expect(header.querySelector('a[href="/shop"]')).toBeTruthy();
    expect(header.querySelector('a[href="/wishlist"]')).toBeTruthy();
    expect(header.querySelector('a[href="/cart"]')?.getAttribute('aria-label')).toContain('2 items');
  });

  it('renders the footer trust bar', () => {
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Authentic Sri Lankan Handmade');
    expect(text).toContain('U.S. Only Shipping');
    expect(text).toContain('Secure Payments');
    expect(text).toContain('Payment status and receipts');
    expect(text).toContain('Support Artisan Communities');
  });
});
