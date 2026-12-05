import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AccountApiService } from '../../../account/account-api.service';
import { SellerShellComponent } from './seller-shell.component';

describe('SellerShellComponent', () => {
  let fixture: ComponentFixture<SellerShellComponent>;
  let mockAccountApi: jasmine.SpyObj<AccountApiService>;

  beforeEach(async () => {
    localStorage.clear();
    mockAccountApi = jasmine.createSpyObj<AccountApiService>('AccountApiService', ['me']);
    mockAccountApi.me.and.returnValue(
      of({
        id: 202,
        name: 'Amaya Crafts',
        email: 'amaya@example.com',
        roles: ['seller'],
      }),
    );

    await TestBed.configureTestingModule({
      imports: [SellerShellComponent],
      providers: [
        provideRouter([]),
        { provide: AccountApiService, useValue: mockAccountApi },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SellerShellComponent);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('renders the seller navigation items with Earnings active and displays the real seller identity', () => {
    fixture.detectChanges();

    const navEls = Array.from(
      fixture.nativeElement.querySelectorAll('[data-testid="seller-nav-item"]'),
    ) as HTMLElement[];
    expect(navEls.length).toBe(8);

    const activeEl = fixture.nativeElement.querySelector(
      '[data-testid="seller-nav-item"][data-nav-id="earnings"]',
    ) as HTMLAnchorElement;
    expect(activeEl.getAttribute('aria-current')).toBe('page');
    expect(activeEl.className).toContain('bg-terracotta');

    const identityText = (
      fixture.nativeElement.querySelector('[data-testid="seller-identity"]') as HTMLElement
    ).textContent;
    expect(identityText).toContain('Amaya Crafts');
    expect(identityText).not.toContain('Kasun Pottery');
    expect(fixture.componentInstance.initials()).toBe('AC');
    expect(identityText).toContain('Seller · Sri Lanka');
  });

  it('links each available destination and uses buttons for unavailable sections', () => {
    fixture.detectChanges();
    const sidebar: HTMLElement = fixture.nativeElement.querySelector('[data-testid="seller-sidebar"]');
    const href = (id: string) => sidebar.querySelector<HTMLAnchorElement>(
      '[data-nav-id="' + id + '"]',
    )?.getAttribute('href');

    expect(href('dashboard')).toBe('/seller/dashboard');
    expect(href('products')).toBe('/seller/dashboard#catalog-title');
    expect(href('orders')).toBe('/seller/orders');
    expect(href('earnings')).toBe('/payments/seller-earnings');
    expect(href('shop-settings')).toBe('/seller/dashboard#shop-settings');
    expect(href('account-settings')).toBe('/account/profile');
    expect(sidebar.querySelector('a[href="#"]')).toBeNull();
    expect(sidebar.querySelector('button[data-nav-id="messages"]')).toBeTruthy();
    expect(sidebar.querySelector('button[data-nav-id="reviews"]')).toBeTruthy();
  });

  it('announces unavailable sections without navigating, including in the mobile menu', () => {
    fixture.detectChanges();
    const router = TestBed.inject(Router);
    const currentUrl = router.url;
    const messages: HTMLButtonElement = fixture.nativeElement.querySelector(
      '[data-testid="seller-sidebar"] button[data-nav-id="messages"]',
    );
    messages.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="status"]').textContent.trim())
      .toBe('Messages coming soon');
    expect(router.url).toBe(currentUrl);

    fixture.nativeElement.querySelector('[data-testid="seller-mobile-menu-btn"]').click();
    fixture.detectChanges();
    const mobile: HTMLElement = fixture.nativeElement.querySelector('[data-testid="seller-mobile-nav"]');
    expect(mobile.querySelector('a[href="#"]')).toBeNull();
    expect(mobile.querySelector<HTMLButtonElement>('button[data-nav-id="reviews"]')).toBeTruthy();
    mobile.querySelector<HTMLButtonElement>('button[data-nav-id="reviews"]')!.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="status"]').textContent.trim())
      .toBe('Reviews coming soon');
    expect(fixture.nativeElement.querySelector('[data-testid="seller-mobile-nav"]')).toBeNull();
    expect(router.url).toBe(currentUrl);
  });

  it('highlights dashboard sections and scrolls to Products on a repeat click', () => {
    const router = TestBed.inject(Router);
    spyOnProperty(router, 'url', 'get').and.returnValue('/seller/dashboard#catalog-title');
    const dashboardFixture = TestBed.createComponent(SellerShellComponent);
    dashboardFixture.detectChanges();
    const products: HTMLAnchorElement = dashboardFixture.nativeElement.querySelector(
      '[data-testid="seller-sidebar"] [data-nav-id="products"]',
    );
    expect(products.getAttribute('aria-current')).toBe('page');

    const target = document.createElement('h2');
    target.id = 'catalog-title';
    document.body.appendChild(target);
    const scroll = spyOn(target, 'scrollIntoView');
    products.click();
    expect(scroll).toHaveBeenCalledWith({ block: 'start' });
    target.remove();
  });

  it('falls back to localStorage user_name when profile lookup fails', () => {
    localStorage.setItem('user_name', 'Lanka Woodworks');
    mockAccountApi.me.and.returnValue(throwError(() => new Error('offline')));

    const fallbackFixture = TestBed.createComponent(SellerShellComponent);
    fallbackFixture.detectChanges();

    const nameEl = fallbackFixture.nativeElement.querySelector(
      '[data-testid="seller-name"]',
    ) as HTMLElement;
    expect(nameEl.textContent?.trim()).toBe('Lanka Woodworks');
    expect(fallbackFixture.componentInstance.initials()).toBe('LW');
  });

  it('toggles the mobile seller navigation menu when the menu button is clicked', () => {
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="seller-mobile-nav"]')).toBeNull();

    const btn = fixture.nativeElement.querySelector(
      '[data-testid="seller-mobile-menu-btn"]',
    ) as HTMLButtonElement;
    btn.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="seller-mobile-nav"]')).toBeTruthy();
  });
});
