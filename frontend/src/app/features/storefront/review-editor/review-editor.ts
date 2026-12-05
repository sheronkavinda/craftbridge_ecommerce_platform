
import {
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { Header } from '../../../shared/components/header/header';
import { ReviewApi } from '../services/review-api';

@Component({
  selector: 'app-review-editor',
  standalone: true,
  imports: [FormsModule, RouterLink, Header],
  templateUrl: './review-editor.html',
})
export class ReviewEditor {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(ReviewApi);
  private readonly destroyRef = inject(DestroyRef);

  readonly productId =
    this.route.snapshot.paramMap.get('productId') ?? '';
  readonly orderItemId = Number(this.route.snapshot.queryParamMap.get('order_item_id'));

  readonly rating = signal(0);
  readonly reviewTitle = signal('');
  readonly reviewText = signal('');

  readonly submitted = signal(false);
  readonly error = signal('');
  readonly loading = signal(false);
  readonly success = signal(false);

  readonly stars = [1, 2, 3, 4, 5];

  readonly ratingLabels = [
    '',
    'Poor',
    'Fair',
    'Good',
    'Very good',
    'Excellent',
  ];

  readonly characterCount = computed(
    () => this.reviewText().length
  );

  readonly canSubmit = computed(() =>
    this.productId.trim().length > 0 &&
    Number.isSafeInteger(this.orderItemId) && this.orderItemId > 0 &&
    this.rating() >= 1 &&
    this.rating() <= 5 &&
    this.reviewTitle().trim().length >= 3 &&
    this.reviewText().trim().length >= 10 &&
    this.reviewText().trim().length <= 2000 &&
    !this.loading() && !this.success()
  );

  selectRating(value: number): void {
    this.rating.set(value);
    this.error.set('');
  }

  submitReview(): void {
    this.submitted.set(true);
    this.error.set('');

    if (!this.productId.trim()) {
      this.error.set('Invalid product ID.');
      return;
    }

    if (!Number.isSafeInteger(this.orderItemId) || this.orderItemId <= 0) {
      this.error.set('Open a delivered item from My Orders to write a review.');
      return;
    }

    if (!this.canSubmit()) {
      this.error.set(
        'Please select a rating, enter a title of at least 3 characters, and write a review between 10 and 2000 characters.'
      );
      return;
    }

    this.loading.set(true);
    this.api.submit(this.orderItemId, this.rating(), this.reviewTitle().trim(), this.reviewText().trim())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => { this.loading.set(false); this.success.set(true); },
        error: (err: unknown) => {
          this.loading.set(false);
          this.error.set(err instanceof HttpErrorResponse
            ? err.status === 409 ? 'You already reviewed this order item.'
              : err.status === 403 ? 'This item is not eligible for review yet.'
              : err.status === 401 ? 'Sign in to review your purchase.'
              : 'Could not save your review. Please try again.'
            : 'Could not save your review. Please try again.');
        },
      });
  }
}
