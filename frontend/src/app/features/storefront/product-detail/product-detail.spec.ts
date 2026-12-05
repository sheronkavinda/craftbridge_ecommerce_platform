import { provideHttpClient } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { CartCountService } from '../../../core/cart/cart-count.service';
import { PublicReviews, ReviewApi } from '../services/review-api';
import { StorefrontApi } from '../services/storefront-api';
import { WishlistApi } from '../services/wishlist-api';
import { ProductDetail } from './product-detail';

describe('ProductDetail reviews', () => {
  let fixture: ComponentFixture<ProductDetail>;
  let reviewApi: jasmine.SpyObj<ReviewApi>;

  beforeEach(async () => {
    reviewApi = jasmine.createSpyObj<ReviewApi>('ReviewApi', ['list']);
    const catalog = jasmine.createSpyObj<StorefrontApi>('StorefrontApi', ['getProductById', 'getProductImages']);
    catalog.getProductById.and.returnValue(of({ product: {
      id: 501, title: 'Handwoven bowl', price_cents: 1000, currency: 'USD',
      shop_name: 'Test shop', available_qty: 3, description: 'Handmade bowl',
    } }));
    catalog.getProductImages.and.returnValue(of({ items: [] }));
    const routeMap = convertToParamMap({ id: '501' });
    await TestBed.configureTestingModule({
      imports: [ProductDetail],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        { provide: StorefrontApi, useValue: catalog },
        { provide: ReviewApi, useValue: reviewApi },
        { provide: WishlistApi, useValue: {} },
        { provide: AuthService, useValue: { isLoggedIn: () => false } },
        { provide: CartCountService, useValue: { count: signal<number | null>(null), refresh: () => {} } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: routeMap }, paramMap: of(routeMap) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ProductDetail);
  });

  it('shows loading then the visible review average, count, and text', () => {
    const pending = new Subject<PublicReviews>();
    reviewApi.list.and.returnValue(pending);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Loading reviews');
    pending.next({ average_rating: 5, review_count: 1, items: [{
      id: 9, rating: 5, title: 'Wonderful bowl', text: 'Beautifully made and packed.',
      created_at: '2026-12-05T00:00:00Z',
    }] });
    pending.complete();
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect((fixture.nativeElement as HTMLElement).querySelector('.reviews-average')?.textContent).toContain('5out of 5');
    expect((fixture.nativeElement as HTMLElement).querySelector('.reviews-count strong')?.textContent).toBe('1');
    expect((fixture.nativeElement as HTMLElement).querySelector('.reviews-count span')?.textContent).toBe('review');
    expect(text).toContain('Wonderful bowl');
    expect(text).toContain('Beautifully made and packed.');
    expect(text).not.toContain('buyer@example.test');
  });

  it('shows four filled stars, one outline star, and an exact decimal average', () => {
    reviewApi.list.and.returnValue(of({ average_rating: 4.5, review_count: 2, items: [
      { id: 10, rating: 4, title: 'Lovely finish', text: 'A lovely handmade piece.', created_at: '2026-12-05T00:00:00Z' },
      { id: 9, rating: 5, title: 'Excellent', text: 'Beautifully made and packed.', created_at: '2026-12-04T00:00:00Z' },
    ] }));
    fixture.detectChanges();
    const view = fixture.nativeElement as HTMLElement;
    const card = view.querySelector('.review-card') as HTMLElement;
    expect(card.querySelectorAll('.review-star')).toHaveSize(5);
    expect(card.querySelectorAll('.review-star--filled')).toHaveSize(4);
    expect(card.querySelectorAll('.review-star--outline')).toHaveSize(1);
    expect(card.querySelector('.review-rating')?.getAttribute('aria-label')).toBe('4 out of 5 stars');
    expect(card.querySelector('.review-stars')?.getAttribute('aria-hidden')).toBe('true');
    expect(view.querySelector('.reviews-average')?.textContent).toContain('4.5');
    expect(view.querySelector('.reviews-count strong')?.textContent).toBe('2');
    expect(view.querySelector('.reviews-count span')?.textContent).toBe('reviews');
  });

  it('shows an empty state when no reviews are visible', () => {
    reviewApi.list.and.returnValue(of({ average_rating: 0, review_count: 0, items: [] }));
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No reviews yet.');
  });

  it('shows an error and retries review loading', () => {
    reviewApi.list.and.returnValues(
      throwError(() => new Error('network')),
      of({ average_rating: 0, review_count: 0, items: [] }),
    );
    fixture.detectChanges();
    const view = fixture.nativeElement as HTMLElement;
    expect(view.querySelector('[role="alert"]')?.textContent).toContain('Could not load reviews');
    (Array.from(view.querySelectorAll('button')).find(button => button.textContent?.includes('Retry reviews')) as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(view.textContent).toContain('No reviews yet.');
    expect(reviewApi.list).toHaveBeenCalledTimes(2);
  });
});
