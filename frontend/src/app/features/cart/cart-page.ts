import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Header } from '../../shared/components/header/header';
import { OrdersApiError, OrdersApiService } from '../orders/orders-api.service';
import { CartItem, CartSummary } from '../orders/orders.models';
import { MoneyPipe } from '../payments/shared/money.pipe';

interface ShopCartGroup {
  shopId: number;
  shopName: string;
  items: CartItem[];
  allAvailable: boolean;
}

@Component({
  selector: 'app-cart-page',
  standalone: true,
  imports: [Header, RouterLink, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-header />

    <main class="min-h-screen bg-cream text-ink font-sans">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10">
        <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <a
              routerLink="/shop"
              class="inline-flex items-center gap-1.5 text-sm font-medium text-ink-secondary hover:text-terracotta focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring rounded"
            >
              <span aria-hidden="true">&larr;</span>
              <span>Continue shopping</span>
            </a>
            <h1 class="mt-2 font-serif-display text-3xl sm:text-4xl font-bold text-navy tracking-tight">
              Your Cart
            </h1>
            @if (itemCount() > 0) {
              <p class="mt-1 text-sm text-ink-secondary" data-testid="cart-subtitle">
                {{ itemCount() }} {{ itemCount() === 1 ? 'item' : 'items' }} from
                {{ shopGroups().length }}
                {{ shopGroups().length === 1 ? 'Sri Lankan artisan' : 'Sri Lankan artisans' }}
              </p>
            }
          </div>
        </div>

        @if (loading()) {
          <div
            role="status"
            data-testid="cart-loading"
            class="rounded-2xl border border-line bg-surface p-8 text-center text-sm text-ink-secondary"
          >
            Loading your cart&hellip;
          </div>
        } @else if (error()) {
          <div
            role="alert"
            data-testid="cart-error"
            class="rounded-2xl border border-red-200 bg-red-50 p-6 text-red-900"
          >
            <p class="text-sm font-medium">{{ error() }}</p>
            @if (signInRequired()) {
              <a
                routerLink="/login"
                data-testid="cart-signin-link"
                class="mt-4 inline-flex items-center justify-center rounded-xl bg-terracotta hover:bg-terracotta-700 text-white text-sm font-semibold px-5 py-2.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              >
                Sign in
              </a>
            }
          </div>
        } @else if (itemCount() === 0) {
          <div
            data-testid="cart-empty"
            class="rounded-2xl border border-line bg-surface p-10 text-center shadow-xs"
          >
            <h2 class="font-serif-display text-2xl font-bold text-navy">Your cart is empty</h2>
            <p class="mt-2 text-sm text-ink-secondary">
              Explore handmade crafts from Sri Lankan artisans to get started.
            </p>
            <a
              routerLink="/shop"
              class="mt-5 inline-flex items-center justify-center rounded-xl bg-terracotta hover:bg-terracotta-700 text-white text-sm font-semibold px-6 py-3 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              Browse handmade crafts
            </a>
          </div>
        } @else {
          @if (actionError()) {
            <div
              role="alert"
              data-testid="cart-action-error"
              class="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
            >
              {{ actionError() }}
            </div>
          }

          <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <!-- Left column: Vendor groups -->
            <div class="lg:col-span-8 space-y-5">
              @for (group of shopGroups(); track group.shopId) {
                <section
                  data-testid="cart-shop-group"
                  class="rounded-2xl border border-line bg-surface shadow-xs overflow-hidden"
                >
                  <div class="px-5 py-4 border-b border-line bg-cream/60 flex flex-wrap items-center justify-between gap-3">
                    <div class="flex items-center gap-3">
                      <span
                        class="inline-flex w-9 h-9 rounded-full bg-navy text-white text-xs font-bold items-center justify-center shrink-0"
                        aria-hidden="true"
                      >
                        {{ group.shopName.charAt(0).toUpperCase() || 'A' }}
                      </span>
                      <div>
                        <h2 class="text-base font-bold text-navy">{{ group.shopName }}</h2>
                        <p class="text-xs text-ink-secondary">Sri Lankan artisan shop</p>
                      </div>
                    </div>

                    <div class="flex flex-wrap items-center gap-3 text-xs">
                      @if (group.allAvailable) {
                        <span class="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 text-emerald-900 px-3 py-1 font-semibold">
                          In stock
                        </span>
                      } @else {
                        <span class="inline-flex items-center gap-1.5 rounded-full bg-amber-100 text-amber-900 px-3 py-1 font-semibold">
                          Availability issue
                        </span>
                      }
                      <span class="text-ink-secondary">Shipped separately by this artisan</span>
                    </div>
                  </div>

                  <div class="divide-y divide-line">
                    @for (item of group.items; track item.id) {
                      <article
                        data-testid="cart-item-row"
                        class="p-5 flex flex-col sm:flex-row sm:items-center gap-4 justify-between"
                      >
                        <div class="flex items-start gap-4 min-w-0 flex-1">
                          <div
                            class="w-20 h-20 rounded-xl bg-cream-100 border border-line flex items-center justify-center shrink-0 text-xs font-semibold text-ink-secondary"
                            aria-hidden="true"
                          >
                            Craft
                          </div>

                          <div class="min-w-0 flex-1">
                            <h3 class="text-base font-semibold text-navy leading-snug">
                              <a [routerLink]="['/products', item.product_id]" class="hover:underline">
                                {{ item.title }}
                              </a>
                            </h3>
                            <p class="mt-1 text-sm font-medium text-ink-secondary">
                              {{ item.unit_price_cents | money: currency() }} each
                            </p>

                            @if (!item.is_available) {
                              <p
                                role="status"
                                data-testid="cart-item-unavailable"
                                class="mt-2 inline-flex items-center rounded-lg bg-red-50 border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-800"
                              >
                                Unavailable
                                @if (item.available_qty > 0) {
                                  (only {{ item.available_qty }} left)
                                } @else {
                                  (out of stock)
                                }
                              </p>
                            } @else if (item.available_qty > 0 && item.available_qty <= 5) {
                              <p class="mt-1.5 text-xs font-medium text-emerald-800">
                                Only {{ item.available_qty }} left in stock
                              </p>
                            }
                          </div>
                        </div>

                        <div class="flex sm:flex-col items-center sm:items-end justify-between gap-3 shrink-0">
                          <div class="flex items-center gap-4">
                            <div
                              class="inline-flex items-center rounded-lg border border-line bg-cream/60"
                              role="group"
                              [attr.aria-label]="'Quantity for ' + item.title"
                            >
                              <button
                                type="button"
                                data-testid="cart-qty-decrease"
                                [disabled]="updatingItemId() === item.id || item.quantity <= 1"
                                (click)="changeQuantity(item, item.quantity - 1)"
                                [attr.aria-label]="'Decrease quantity for ' + item.title"
                                class="px-2.5 py-1.5 text-sm font-bold text-navy hover:bg-cream-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed rounded-l-lg"
                              >
                                &minus;
                              </button>
                              <span
                                data-testid="cart-qty-value"
                                class="px-3 py-1.5 text-sm font-semibold text-ink min-w-[2.25rem] text-center"
                              >
                                {{ item.quantity }}
                              </span>
                              <button
                                type="button"
                                data-testid="cart-qty-increase"
                                [disabled]="updatingItemId() === item.id || item.quantity >= 99"
                                (click)="changeQuantity(item, item.quantity + 1)"
                                [attr.aria-label]="'Increase quantity for ' + item.title"
                                class="px-2.5 py-1.5 text-sm font-bold text-navy hover:bg-cream-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed rounded-r-lg"
                              >
                                +
                              </button>
                            </div>

                            <div class="text-right min-w-[6rem]">
                              <div class="text-base font-bold text-navy" data-testid="cart-line-total">
                                {{ item.line_total_cents | money: currency() }}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            data-testid="cart-remove-item"
                            [disabled]="updatingItemId() === item.id"
                            (click)="removeItem(item)"
                            class="text-xs font-medium text-ink-secondary hover:text-red-700 underline-offset-2 hover:underline disabled:opacity-40 cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      </article>
                    }
                  </div>
                </section>
              }
            </div>

            <!-- Right column: Order Summary -->
            <aside class="lg:col-span-4 space-y-4">
              <div class="rounded-2xl border border-line bg-surface p-6 shadow-xs">
                <h2 class="font-serif-display text-2xl font-bold text-navy">Order Summary</h2>

                <dl class="mt-4 space-y-2.5 text-sm border-b border-line pb-4">
                  <div class="flex items-center justify-between">
                    <dt class="text-ink-secondary">
                      Merchandise ({{ itemCount() }} {{ itemCount() === 1 ? 'item' : 'items' }})
                    </dt>
                    <dd class="font-semibold text-ink" data-testid="cart-subtotal">
                      {{ subtotalCents() | money: currency() }}
                    </dd>
                  </div>
                  <div class="flex items-center justify-between">
                    <dt class="text-ink-secondary">Shipping</dt>
                    <dd class="text-xs font-medium text-ink-secondary">
                      Shipping calculated at checkout
                    </dd>
                  </div>
                </dl>

                <div class="mt-4 flex items-center justify-between">
                  <span class="text-base font-bold text-navy">Total</span>
                  <span class="text-xl font-bold text-navy" data-testid="cart-total">
                    {{ subtotalCents() | money: currency() }}
                  </span>
                </div>

                <button
                  type="button"
                  data-testid="proceed-to-checkout-btn"
                  [disabled]="!canProceedToCheckout()"
                  (click)="proceedToCheckout()"
                  class="mt-5 w-full inline-flex items-center justify-center rounded-xl bg-terracotta hover:bg-terracotta-700 disabled:bg-stone-300 disabled:text-stone-600 text-white font-semibold text-sm px-6 py-3.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring cursor-pointer disabled:cursor-not-allowed"
                >
                  Proceed to Checkout
                </button>

                @if (hasUnavailableItems()) {
                  <p class="mt-2.5 text-xs font-medium text-red-700">
                    Remove or adjust unavailable items before checking out.
                  </p>
                }

                <div class="mt-4 rounded-xl bg-cream-100 border border-line px-4 py-3 text-xs text-ink-secondary leading-relaxed">
                  <p class="font-semibold text-ink">Items will be shipped separately by each artisan</p>
                  <p class="mt-0.5">You'll receive a separate tracking number for each package.</p>
                </div>
              </div>

              <div class="rounded-2xl border border-line bg-surface p-5 shadow-xs text-xs text-ink-secondary space-y-2">
                <h3 class="text-sm font-bold text-navy">Return Policy</h3>
                <p>
                  Returns accepted within 30 days of delivery. Items must be unused and in original condition.
                </p>
              </div>

              <div class="rounded-2xl border border-line bg-surface p-5 shadow-xs text-xs text-ink-secondary space-y-1.5">
                <h3 class="text-sm font-bold text-navy">Shipping Address</h3>
                <p class="font-semibold text-ink">United States only</p>
                <p>At this time, we ship to addresses in the United States only.</p>
              </div>
            </aside>
          </div>
        }
      </div>
    </main>
  `,
})
export class CartPage implements OnInit {
  private readonly ordersApi = inject(OrdersApiService);
  private readonly router = inject(Router);

  readonly cart = signal<CartSummary | null>(null);
  readonly loading = signal<boolean>(true);
  readonly error = signal<string>('');
  readonly actionError = signal<string>('');
  readonly signInRequired = signal<boolean>(false);
  readonly updatingItemId = signal<number | null>(null);

  readonly items = computed<CartItem[]>(() => this.cart()?.items ?? []);
  readonly itemCount = computed<number>(() =>
    this.items().reduce((sum, item) => sum + item.quantity, 0),
  );
  readonly subtotalCents = computed<number>(() => this.cart()?.subtotal_cents ?? 0);
  readonly currency = computed<string>(() => this.cart()?.currency || 'USD');
  readonly hasUnavailableItems = computed<boolean>(() =>
    this.items().some((item) => !item.is_available),
  );
  readonly canProceedToCheckout = computed<boolean>(
    () =>
      this.items().length > 0 &&
      !this.hasUnavailableItems() &&
      this.updatingItemId() === null,
  );

  readonly shopGroups = computed<ShopCartGroup[]>(() => {
    const groups = new Map<number, ShopCartGroup>();
    for (const item of this.items()) {
      let existing = groups.get(item.shop_id);
      if (!existing) {
        existing = {
          shopId: item.shop_id,
          shopName: item.shop_name || 'Artisan Shop',
          items: [],
          allAvailable: true,
        };
        groups.set(item.shop_id, existing);
      }
      existing.items.push(item);
      if (!item.is_available) {
        existing.allAvailable = false;
      }
    }
    return Array.from(groups.values());
  });

  ngOnInit(): void {
    this.loadCart();
  }

  loadCart(): void {
    this.loading.set(true);
    this.error.set('');
    this.signInRequired.set(false);

    this.ordersApi.getCart().subscribe({
      next: (summary) => {
        this.cart.set(summary);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        const status = err instanceof OrdersApiError ? err.status : 0;
        this.signInRequired.set(status === 401);
        this.error.set(
          status === 401
            ? 'Sign in to view your cart.'
            : 'Could not load your cart. Refresh to try again.',
        );
        this.loading.set(false);
      },
    });
  }

  changeQuantity(item: CartItem, nextQty: number): void {
    if (nextQty < 1 || nextQty > 99 || this.updatingItemId() !== null) {
      return;
    }
    this.updatingItemId.set(item.id);
    this.actionError.set('');

    this.ordersApi.updateCartItemQuantity(item.id, nextQty).subscribe({
      next: () => {
        this.updatingItemId.set(null);
        this.refreshCartSilently();
      },
      error: (err: unknown) => {
        this.updatingItemId.set(null);
        this.actionError.set(
          err instanceof OrdersApiError
            ? err.message
            : 'Could not update item quantity.',
        );
      },
    });
  }

  removeItem(item: CartItem): void {
    if (this.updatingItemId() !== null) {
      return;
    }
    this.updatingItemId.set(item.id);
    this.actionError.set('');

    this.ordersApi.removeCartItem(item.id).subscribe({
      next: () => {
        this.updatingItemId.set(null);
        this.refreshCartSilently();
      },
      error: (err: unknown) => {
        this.updatingItemId.set(null);
        this.actionError.set(
          err instanceof OrdersApiError ? err.message : 'Could not remove item.',
        );
      },
    });
  }

  proceedToCheckout(): void {
    if (!this.canProceedToCheckout()) {
      return;
    }
    void this.router.navigate(['/checkout']);
  }

  private refreshCartSilently(): void {
    this.ordersApi.getCart().subscribe({
      next: (summary) => this.cart.set(summary),
      error: () => {
        this.actionError.set('Could not refresh your cart.');
      },
    });
  }
}
