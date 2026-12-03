import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../../environments/environment';
import { Categories } from './categories';

describe('Categories', () => {
  let fixture: ComponentFixture<Categories>;
  let http: HttpTestingController;
  const base = environment.apiBaseUrl.replace(/\/+$/, '');

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Categories],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(Categories);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('displays active categories with published product counts and a pottery cover', () => {
    fixture.detectChanges();
    http.expectOne(`${base}/categories`).flush({ items: [
      { id: 1, name: 'Jewelry', slug: 'jewelry', description: 'Jewelry', is_active: true },
      { id: 6, name: 'Pottery', slug: 'pottery', description: 'Ceramics', is_active: true },
      { id: 7, name: 'Inactive', slug: 'inactive', description: '', is_active: false },
    ] });
    http.expectOne(`${base}/products?page=1&page_size=50`).flush({
      items: [
        { id: 33, category_id: 6, status: 'published', available_qty: 1 },
        { id: 34, category_id: 6, status: 'draft', available_qty: 1 },
      ], total: 2, page: 1, page_size: 50,
    });
    http.expectOne(`${base}/products/33/images`).flush({ items: [
      { id: 2, image_url: '/media/catalog/second.jpg', sort_order: 1 },
      { id: 1, image_url: '/media/catalog/first.jpg', sort_order: 0 },
    ] });
    const cards = fixture.componentInstance.categories();
    expect(cards.length).toBe(2);
    expect(cards[0].count).toBe(0);
    expect(cards[1].count).toBe(1);
    expect(cards[1].image).toContain('/media/catalog/first.jpg');
    expect(fixture.componentInstance.loading()).toBeFalse();
  });

  it('shows a retryable error on a failed category request', () => {
    fixture.detectChanges();
    http.expectOne(`${base}/products?page=1&page_size=50`).flush({ items: [], total: 0, page: 1, page_size: 50 });
    http.expectOne(`${base}/categories`).flush({}, { status: 500, statusText: 'Internal Server Error' });
    expect(fixture.componentInstance.error()).toBeTruthy();
    expect(fixture.componentInstance.loading()).toBeFalse();
  });
});
