import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { catchError, from, map, mergeMap, of, switchMap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Header } from '../../shared/components/header/header';
import { OrdersApiError, OrdersApiService } from '../orders/orders-api.service';
import { CartItem, CartSummary } from '../orders/orders.models';
import { MoneyPipe } from '../payments/shared/money.pipe';
import { StorefrontApi } from '../storefront/services/storefront-api';

interface ShopCartGroup { shopId: number; shopName: string; items: CartItem[]; allAvailable: boolean; }
@Component({ selector: 'app-cart-page', standalone: true, imports: [Header, RouterLink, MoneyPipe], changeDetection: ChangeDetectionStrategy.OnPush, templateUrl: './cart-page.html', styleUrl: './cart-page.scss' })
export class CartPage implements OnInit {
  private readonly ordersApi = inject(OrdersApiService);
  private readonly catalog = inject(StorefrontApi);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly origin = new URL(environment.apiBaseUrl, inject(DOCUMENT).baseURI).origin;
  readonly cart = signal<CartSummary | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly actionError = signal('');
  readonly message = signal('');
  readonly signInRequired = signal(false);
  readonly updatingItemId = signal<number | null>(null);
  readonly stale = signal(false);
  readonly images = signal<ReadonlyMap<number, string | null>>(new Map());
  private readonly requested = new Set<number>();
  readonly items = computed(() => this.cart()?.items ?? []);
  readonly itemCount = computed(() => this.items().reduce((sum, item) => sum + item.quantity, 0));
  readonly subtotalCents = computed(() => this.cart()?.subtotal_cents ?? 0);
  readonly currency = computed(() => this.cart()?.currency || 'USD');
  readonly hasUnavailableItems = computed(() => this.items().some(item => !item.is_available || item.quantity > this.maxQuantity(item)));
  readonly canProceedToCheckout = computed(() => this.items().length > 0 && !this.hasUnavailableItems() && !this.loading() && !this.stale() && this.updatingItemId() === null);
  readonly shopGroups = computed<ShopCartGroup[]>(() => {
    const groups = new Map<number, ShopCartGroup>();
    for (const item of this.items()) {
      let group = groups.get(item.shop_id);
      if (!group) { group = {shopId:item.shop_id, shopName:item.shop_name || 'Artisan shop', items:[], allAvailable:true}; groups.set(item.shop_id, group); }
      group.items.push(item);
      group.allAvailable &&= item.is_available && item.quantity <= this.maxQuantity(item);
    }
    return [...groups.values()];
  });
  ngOnInit(): void { this.loadCart(); }
  maxQuantity(item: CartItem): number { return Math.min(99, Math.max(0, item.available_qty)); }
  loadCart(): void {
    if (this.updatingItemId() !== null) return;
    this.loading.set(true); this.error.set(''); this.actionError.set(''); this.message.set(''); this.signInRequired.set(false);
    this.ordersApi.getCart().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: summary => { this.applyCart(summary); this.loading.set(false); },
      error: (err: unknown) => {
        this.loading.set(false); this.stale.set(true);
        const status = err instanceof OrdersApiError ? err.status : 0;
        this.signInRequired.set(status === 401);
        this.error.set(status === 401 ? 'Sign in to view your cart.' : 'Could not load your cart. Please try again.');
      },
    });
  }
  private applyCart(summary: CartSummary): void {
    this.cart.set(summary); this.stale.set(false);
    const ids = [...new Set((summary.items ?? []).map(item => item.product_id))].filter(id => !this.requested.has(id));
    ids.forEach(id => this.requested.add(id));
    from(ids).pipe(mergeMap(id => this.catalog.getProductImages(id).pipe(
      map(({items}) => {
        const cover = [...(items ?? [])].sort((a,b) => a.sort_order-b.sort_order || a.id-b.id)[0];
        return {id, url: cover?.image_url ? new URL(cover.image_url, this.origin).href : null};
      }), catchError(() => of({id, url:null}))
    ), 4), takeUntilDestroyed(this.destroyRef)).subscribe(({id,url}) => {
      this.images.update(previous => new Map(previous).set(id,url));
    });
  }
  imageFailed(id: number): void { this.images.update(previous => new Map(previous).set(id,null)); }
  changeQuantity(item: CartItem, nextQty: number): void {
    if (this.stale() || this.updatingItemId() !== null || !Number.isInteger(nextQty) || nextQty < 1 || nextQty > this.maxQuantity(item)) return;
    this.mutate(item, this.ordersApi.updateCartItemQuantity(item.id, nextQty), 'Quantity updated.');
  }
  removeItem(item: CartItem): void {
    if (this.stale() || this.updatingItemId() !== null) return;
    this.mutate(item, this.ordersApi.removeCartItem(item.id), `${item.title} removed from your cart.`);
  }
  private mutate(item: CartItem, operation: ReturnType<OrdersApiService['removeCartItem']>, message: string): void {
    this.updatingItemId.set(item.id); this.actionError.set(''); this.message.set('');
    let saved = false;
    operation.pipe(switchMap(() => { saved = true; return this.ordersApi.getCart(); }), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: summary => { this.applyCart(summary); this.updatingItemId.set(null); this.message.set(message); },
      error: (err: unknown) => {
        this.updatingItemId.set(null); this.stale.set(true);
        this.actionError.set(saved ? 'Change saved, but the cart could not be refreshed. Refresh your cart before continuing.' : (err instanceof OrdersApiError && err.status !== 0 ? err.message + ' Refresh your cart before continuing.' : 'Could not confirm your cart update. Refresh your cart before trying again.'));
      },
    });
  }
  proceedToCheckout(): void { if (this.canProceedToCheckout()) void this.router.navigate(['/checkout']); }
}
