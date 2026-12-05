import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';

export interface PublicReview {
  id: number;
  rating: number;
  title: string;
  text: string;
  created_at: string;
}

export interface PublicReviews {
  items: PublicReview[];
  average_rating: number;
  review_count: number;
}

@Injectable({ providedIn: 'root' })
export class ReviewApi {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiBaseUrl.replace(/\/+$/, '');

  submit(orderItemId: number, rating: number, title: string, text: string): Observable<PublicReview> {
    return this.http.post<{ data: PublicReview }>(
      `${this.base}/me/order-items/${orderItemId}/review`,
      { rating, title, text },
    ).pipe(map((response) => response.data));
  }

  list(productId: string): Observable<PublicReviews> {
    return this.http.get<{ data: PublicReviews }>(
      `${this.base}/products/${encodeURIComponent(productId)}/reviews`,
    ).pipe(map((response) => response.data));
  }
}
