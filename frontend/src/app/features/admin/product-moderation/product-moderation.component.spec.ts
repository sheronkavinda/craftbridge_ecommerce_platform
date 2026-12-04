import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { AdminService } from '../admin.service';
import { PendingProduct, PendingProductPage } from '../admin.models';
import { ProductModerationComponent } from './product-moderation.component';

describe('ProductModerationComponent', () => {
  let fixture: ComponentFixture<ProductModerationComponent>;
  let component: ProductModerationComponent;
  let api: jasmine.SpyObj<AdminService>;
  const item: PendingProduct = { id: 7, title: 'Clay bowl', description: 'Handmade clay bowl', status: 'pending_review',
    shop_name: 'Craft shop', category_name: 'Ceramics', price_cents: 2500, currency: 'USD', image_url: '',
    submitted_at: '2026-12-01T10:00:00Z', available_qty: 3 };
  const page: PendingProductPage = { items: [item], total: 21, limit: 20, offset: 0 };

  beforeEach(async () => {
    api = jasmine.createSpyObj<AdminService>('AdminService', ['listPendingProducts', 'decideProduct', 'productImageUrl']);
    api.listPendingProducts.and.returnValue(of(page));
    api.decideProduct.and.returnValue(of(item));
    await TestBed.configureTestingModule({ imports: [ProductModerationComponent], providers: [{ provide: AdminService, useValue: api }] }).compileComponents();
    fixture = TestBed.createComponent(ProductModerationComponent);
    component = fixture.componentInstance;
  });

  it('renders the pending queue and preview with pagination', () => {
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Clay bowl');
    expect(text).toContain('Craft shop');
    expect(text).toContain('Ceramics');
    expect(text).toContain('Handmade clay bowl');
    expect(text).toContain('$25.00 USD');
    expect(text).toContain('Page 1 of 2');
    component.next();
    expect(api.listPendingProducts).toHaveBeenCalledWith(20, 20);
  });

  it('requires a reason for rejection and sends decisions to the API', () => {
    fixture.detectChanges();
    component.openReject(item);
    component.reject();
    expect(api.decideProduct).not.toHaveBeenCalled();
    component.rejectionReason.set('Poor quality photos');
    component.reject();
    expect(api.decideProduct).toHaveBeenCalledWith(7, 'reject', 'Poor quality photos');
    component.decide(item, 'approve');
    expect(api.decideProduct).toHaveBeenCalledWith(7, 'approve', '');
  });

  it('shows loading, empty and error states', () => {
    const pending = new Subject<PendingProductPage>();
    api.listPendingProducts.and.returnValue(pending.asObservable());
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Loading pending listings');
    pending.next({ items: [], total: 0, limit: 20, offset: 0 }); pending.complete(); fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No listings await review');
    api.listPendingProducts.and.returnValue(throwError(() => new Error('network')));
    component.load(); fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent).toContain('Could not load pending listings');
  });
});
