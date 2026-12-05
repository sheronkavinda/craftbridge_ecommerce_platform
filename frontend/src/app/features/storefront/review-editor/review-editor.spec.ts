import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { CartCountService } from '../../../core/cart/cart-count.service';
import { ReviewApi } from '../services/review-api';
import { ReviewEditor } from './review-editor';

describe('ReviewEditor', () => {
  let fixture: ComponentFixture<ReviewEditor>;
  let api: jasmine.SpyObj<ReviewApi>;

  beforeEach(async () => {
    api = jasmine.createSpyObj<ReviewApi>('ReviewApi', ['submit']);
    await TestBed.configureTestingModule({
      imports: [ReviewEditor],
      providers: [
        provideRouter([]),
        { provide: ReviewApi, useValue: api },
        { provide: AuthService, useValue: { isLoggedIn: () => true } },
        { provide: CartCountService, useValue: { count: signal<number | null>(null), refresh: () => {} } },
        { provide: ActivatedRoute, useValue: { snapshot: {
          paramMap: convertToParamMap({ productId: '501' }),
          queryParamMap: convertToParamMap({ order_item_id: '77' }),
        } } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ReviewEditor);
    fixture.detectChanges();
  });

  function validReview(): ReviewEditor {
    const editor = fixture.componentInstance;
    editor.rating.set(5);
    editor.reviewTitle.set('Lovely bowl');
    editor.reviewText.set('Carefully made and delivered.');
    return editor;
  }

  it('submits the purchased order item and shows success', () => {
    api.submit.and.returnValue(of({ id: 1, rating: 5, title: 'Lovely bowl', text: 'Carefully made and delivered.', created_at: '2026-12-05T00:00:00Z' }));
    const editor = validReview();
    editor.submitReview();
    fixture.detectChanges();
    expect(api.submit).toHaveBeenCalledWith(77, 5, 'Lovely bowl', 'Carefully made and delivered.');
    expect(editor.success()).toBeTrue();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Your review was saved.');
  });

  it('explains a duplicate submission without claiming success', () => {
    api.submit.and.returnValue(throwError(() => new HttpErrorResponse({ status: 409 })));
    const editor = validReview();
    editor.submitReview();
    fixture.detectChanges();
    expect(editor.success()).toBeFalse();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('You already reviewed this order item.');
  });
});
