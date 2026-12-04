import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { ProductEditor } from './product-editor';
import { SellerApi } from './seller-api.service';
import { Product } from './seller.models';

describe('ProductEditor review submission', () => {
  it('requires a revision after rejection and allows a later edit', () => {
    TestBed.configureTestingModule({ providers: [
      { provide: SellerApi, useValue: {} },
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => '7' } } } },
      { provide: Router, useValue: {} },
    ] });
    const editor = TestBed.runInInjectionContext(() => new ProductEditor());
    const product: Product = { id: 7, category_id: 1, title: 'Clay bowl', description: 'Handmade',
      price_cents: 2500, currency: 'USD', available_qty: 1, reserved_qty: 0,
      status: 'rejected', reviewed_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z' };
    editor.item.set(product);
    expect(editor.canSubmit()).toBeFalse();
    editor.item.set({ ...product, updated_at: '2026-12-01T10:01:00Z' });
    expect(editor.canSubmit()).toBeTrue();
    editor.item.set({ ...product, status: 'pending_review' });
    expect(editor.canSubmit()).toBeFalse();
    editor.ngOnDestroy();
  });
});
