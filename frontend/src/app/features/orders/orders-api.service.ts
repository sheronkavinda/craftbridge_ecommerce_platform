import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  BuyerAddress,
  CartSummary,
  CheckoutResponse,
  CreateAddressRequest,
  GetOrderResponse,
  GetTrackingResponse,
  ListAddressesResponse,
  ListOrdersResponse,
  MessageResponse,
  Order,
  OrderSummary,
  TrackingInfo,
} from './orders.models';

export class OrdersApiError extends Error {
  constructor(
    public readonly status: number,
    override readonly message: string,
  ) {
    super(message);
    this.name = 'OrdersApiError';
  }
}

@Injectable({ providedIn: 'root' })
export class OrdersApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.apiBaseUrl.replace(/\/+$/, '');

  getCart(): Observable<CartSummary> {
    return this.http.get<CartSummary>(`${this.baseUrl}/me/cart`).pipe(
      map((res) => ({
        items: res.items ?? [],
        subtotal_cents: res.subtotal_cents ?? 0,
        currency: res.currency || 'USD',
      })),
      catchError((err) => this.handleError(err)),
    );
  }

  updateCartItemQuantity(itemId: number, quantity: number): Observable<MessageResponse> {
    return this.http
      .patch<MessageResponse>(`${this.baseUrl}/me/cart/items/${itemId}`, { quantity })
      .pipe(catchError((err) => this.handleError(err)));
  }

  removeCartItem(itemId: number): Observable<MessageResponse> {
    return this.http
      .delete<MessageResponse>(`${this.baseUrl}/me/cart/items/${itemId}`)
      .pipe(catchError((err) => this.handleError(err)));
  }

  listAddresses(): Observable<BuyerAddress[]> {
    return this.http
      .get<ListAddressesResponse>(`${this.baseUrl}/me/addresses`)
      .pipe(
        map((res) => res.addresses ?? []),
        catchError((err) => this.handleError(err)),
      );
  }

  createAddress(body: CreateAddressRequest): Observable<BuyerAddress> {
    return this.http
      .post<BuyerAddress>(`${this.baseUrl}/me/addresses`, body)
      .pipe(catchError((err) => this.handleError(err)));
  }

  checkout(addressId: number, idempotencyKey: string): Observable<CheckoutResponse> {
    const headers = new HttpHeaders({
      'Idempotency-Key': idempotencyKey.trim(),
    });
    return this.http
      .post<CheckoutResponse>(
        `${this.baseUrl}/checkout`,
        { address_id: addressId },
        { headers },
      )
      .pipe(catchError((err) => this.handleError(err)));
  }

  listOrders(): Observable<OrderSummary[]> {
    return this.http.get<ListOrdersResponse>(`${this.baseUrl}/me/orders`).pipe(
      map((res) => res.items ?? []),
      catchError((err) => this.handleError(err)),
    );
  }

  getOrder(orderId: number | string): Observable<Order> {
    const encodedId = encodeURIComponent(String(orderId).trim());
    return this.http.get<GetOrderResponse>(`${this.baseUrl}/me/orders/${encodedId}`).pipe(
      map((res) => res.order),
      catchError((err) => this.handleError(err)),
    );
  }

  cancelOrder(orderId: number | string): Observable<MessageResponse> {
    const encodedId = encodeURIComponent(String(orderId).trim());
    return this.http
      .post<MessageResponse>(`${this.baseUrl}/me/orders/${encodedId}/cancel`, {})
      .pipe(catchError((err) => this.handleError(err)));
  }

  getTracking(orderId: number | string): Observable<TrackingInfo[]> {
    const encodedId = encodeURIComponent(String(orderId).trim());
    return this.http
      .get<GetTrackingResponse>(`${this.baseUrl}/me/orders/${encodedId}/tracking`)
      .pipe(
        map((res) => res.shipments ?? []),
        catchError((err) => this.handleError(err)),
      );
  }

  private handleError(error: unknown): Observable<never> {
    if (error instanceof HttpErrorResponse) {
      let message = error.message || 'Request failed';
      if (
        typeof error.error === 'object' &&
        error.error !== null &&
        'error' in error.error &&
        typeof (error.error as { error?: unknown }).error === 'string'
      ) {
        message = (error.error as { error: string }).error;
      } else if (typeof error.error === 'string' && error.error.trim()) {
        message = error.error;
      }
      return throwError(() => new OrdersApiError(error.status, message));
    }
    if (error instanceof Error) {
      return throwError(() => new OrdersApiError(0, error.message));
    }
    return throwError(() => new OrdersApiError(0, 'Unexpected network error'));
  }
}
