import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import { CartSummary } from '../../features/orders/orders.models';

@Injectable({providedIn: 'root'})
export class CartCountService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly value = signal<number | null>(null);
  readonly count = this.value.asReadonly();
  private request?: Subscription;
  private session: string | null = null;

  clear(): void {
    this.request?.unsubscribe();
    this.request = undefined;
    this.session = null;
    this.value.set(null);
  }

  refresh(): void {
    if (!this.auth.isLoggedIn()) { this.clear(); return; }
    const token = localStorage.getItem('access_token');
    if (!token) { this.clear(); return; }
    if (this.session !== token) { this.clear(); this.session = token; }
    this.request?.unsubscribe();
    this.request = this.http.get<CartSummary>(`${environment.apiBaseUrl.replace(/\/+$/, '')}/me/cart`).subscribe({
      next: cart => {
        if (localStorage.getItem('access_token') !== token) { this.clear(); return; }
        this.value.set((cart.items ?? []).reduce((n, item) => n + item.quantity, 0));
      },
      error: () => { this.value.set(null); },
    });
  }
}
