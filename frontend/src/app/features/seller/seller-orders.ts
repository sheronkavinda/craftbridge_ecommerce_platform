import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MoneyPipe } from '../payments/shared/money.pipe';
import { SellerShellComponent } from '../payments/shared/seller-shell/seller-shell.component';
import { SellerApi, errorText } from './seller-api.service';
import { SellerOrder } from './seller.models';

export type SellerOrderFilterTab = 'ALL' | 'processing' | 'shipped' | 'delivered' | 'refunded';

@Component({
  standalone: true,
  selector: 'app-seller-orders',
  imports: [SellerShellComponent, RouterLink, DatePipe, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-seller-shell activeItem="orders">
      <section class="space-y-6">
        <div class="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 class="font-serif-display text-3xl sm:text-4xl font-bold text-navy tracking-tight">
              Orders
            </h1>
            <p class="mt-1 text-sm text-ink-secondary">
              Review paid suborders for your shop and update shipment tracking.
            </p>
          </div>
          <a
            routerLink="/seller/dashboard"
            class="text-xs font-semibold text-navy hover:text-terracotta"
          >
            &larr; Back to seller dashboard
          </a>
        </div>

        <!-- Status Filter Tabs -->
        <nav
          aria-label="Order fulfillment status filter"
          class="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-2 shadow-xs"
        >
          @for (tab of filterTabs; track tab.key) {
            <button
              type="button"
              data-testid="seller-orders-filter-tab"
              [attr.data-filter-value]="tab.key"
              [attr.aria-pressed]="activeTab() === tab.key"
              (click)="selectTab(tab.key)"
              class="inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              [class]="
                activeTab() === tab.key
                  ? 'bg-terracotta text-white'
                  : 'text-ink-secondary hover:bg-cream-100 hover:text-ink'
              "
            >
              <span>{{ tab.label }}</span>
              <span
                class="rounded-full px-2 py-0.5 text-[11px] font-bold"
                [class]="
                  activeTab() === tab.key
                    ? 'bg-white/20 text-white'
                    : 'bg-cream-100 text-ink'
                "
              >
                {{ tabCount(tab.key) }}
              </span>
            </button>
          }
        </nav>

        @if (loading()) {
          <div
            role="status"
            data-testid="seller-orders-loading"
            class="rounded-2xl border border-line bg-surface p-8 text-center text-sm text-ink-secondary"
          >
            Loading orders&hellip;
          </div>
        } @else if (error()) {
          <div
            role="alert"
            data-testid="seller-orders-error"
            class="rounded-2xl border border-red-200 bg-red-50 p-6 text-red-900"
          >
            <p class="text-sm font-medium">{{ error() }}</p>
            <button
              type="button"
              (click)="load()"
              class="mt-4 inline-flex items-center justify-center rounded-xl bg-terracotta hover:bg-terracotta-700 text-white text-sm font-semibold px-5 py-2.5 cursor-pointer"
            >
              Retry
            </button>
          </div>
        } @else if (filteredOrders().length === 0) {
          <div
            data-testid="seller-orders-empty"
            class="rounded-2xl border border-line bg-surface p-10 text-center shadow-xs"
          >
            <h2 class="font-serif-display text-2xl font-bold text-navy">
              No paid orders to fulfill
            </h2>
            <p class="mt-2 text-sm text-ink-secondary">
              @if (activeTab() === 'ALL') {
                Paid orders containing your shop's products will appear here.
              } @else {
                No orders match this fulfillment status right now.
              }
            </p>
          </div>
        } @else {
          <!-- Desktop Table -->
          <div class="hidden md:block rounded-2xl border border-line bg-surface shadow-xs overflow-hidden">
            <table class="w-full text-left text-sm">
              <thead class="border-b border-line bg-cream/60 text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                <tr>
                  <th class="px-5 py-3.5">Suborder</th>
                  <th class="px-5 py-3.5">Date</th>
                  <th class="px-5 py-3.5">Buyer</th>
                  <th class="px-5 py-3.5">Items</th>
                  <th class="px-5 py-3.5">Payment</th>
                  <th class="px-5 py-3.5">Fulfillment</th>
                  <th class="px-5 py-3.5 text-right">Total</th>
                  <th class="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-line">
                @for (o of filteredOrders(); track o.id) {
                  <tr data-testid="seller-order-row" class="hover:bg-cream/40 transition-colors">
                    <td class="px-5 py-4">
                      <div class="font-bold text-navy">#{{ o.id }}</div>
                      <div class="text-xs text-ink-secondary">Order #{{ o.order_id }}</div>
                    </td>
                    <td class="px-5 py-4 text-ink-secondary whitespace-nowrap">
                      {{ o.created_at | date: 'MMM d, y' }}
                    </td>
                    <td class="px-5 py-4 font-medium text-ink">
                      {{ o.buyer_name || 'Customer' }}
                    </td>
                    <td class="px-5 py-4 text-ink-secondary">
                      {{ itemsSummary(o) }}
                    </td>
                    <td class="px-5 py-4">
                      @if (isFullyRefunded(o)) {
                        <span class="inline-flex items-center rounded-full bg-slate-200 text-slate-800 px-2.5 py-0.5 text-xs font-semibold">
                          Refunded
                        </span>
                      } @else if (isPartiallyRefunded(o)) {
                        <span class="inline-flex items-center rounded-full bg-amber-100 text-amber-900 px-2.5 py-0.5 text-xs font-semibold">
                          Partially refunded
                        </span>
                      } @else {
                        <span class="inline-flex items-center rounded-full bg-emerald-100 text-emerald-900 px-2.5 py-0.5 text-xs font-semibold">
                          {{ formatLabel(o.payment_status) }}
                        </span>
                      }
                    </td>
                    <td class="px-5 py-4">
                      @if (isFullyRefunded(o)) {
                        <span class="inline-flex items-center rounded-full bg-slate-200 text-slate-800 px-2.5 py-0.5 text-xs font-semibold">
                          Refunded
                        </span>
                      } @else {
                        <span
                          class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold"
                          [class]="statusClasses(o.status)"
                        >
                          {{ formatLabel(o.status) }}
                        </span>
                      }
                    </td>
                    <td class="px-5 py-4 text-right font-bold text-navy whitespace-nowrap">
                      {{ o.subtotal_cents + o.shipping_cents | money: (o.currency || 'USD') }}
                    </td>
                    <td class="px-5 py-4 text-right">
                      <a
                        [routerLink]="['/seller/orders', o.id]"
                        data-testid="seller-order-view-link"
                        class="inline-flex items-center rounded-lg border border-line bg-cream/60 hover:bg-cream-100 px-3 py-1.5 text-xs font-semibold text-navy"
                      >
                        View
                      </a>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <!-- Mobile Cards -->
          <div class="md:hidden space-y-3">
            @for (o of filteredOrders(); track o.id) {
              <article
                data-testid="seller-order-card"
                class="rounded-2xl border border-line bg-surface p-4 shadow-xs space-y-2.5"
              >
                <div class="flex items-center justify-between gap-2">
                  <div>
                    <div class="font-bold text-navy">Suborder #{{ o.id }}</div>
                    <div class="text-xs text-ink-secondary">
                      Order #{{ o.order_id }} · {{ o.created_at | date: 'MMM d, y' }}
                    </div>
                  </div>
                  <div class="font-bold text-navy">
                    {{ o.subtotal_cents + o.shipping_cents | money: (o.currency || 'USD') }}
                  </div>
                </div>
                <div class="text-xs text-ink-secondary">
                  Buyer: <strong class="text-ink">{{ o.buyer_name || 'Customer' }}</strong> ·
                  {{ itemsSummary(o) }}
                </div>
                <div class="flex items-center justify-between gap-2 pt-1">
                  <span
                    class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold"
                    [class]="statusClasses(o.status)"
                  >
                    {{ formatLabel(o.status) }}
                  </span>
                  <a
                    [routerLink]="['/seller/orders', o.id]"
                    class="text-xs font-semibold text-terracotta hover:underline"
                  >
                    View &rarr;
                  </a>
                </div>
              </article>
            }
          </div>
        }
      </section>
    </app-seller-shell>
  `,
})
export class SellerOrders implements OnInit {
  private readonly api = inject(SellerApi);

  readonly orders = signal<SellerOrder[]>([]);
  readonly loading = signal<boolean>(true);
  readonly error = signal<string>('');
  readonly activeTab = signal<SellerOrderFilterTab>('ALL');

  readonly filterTabs: ReadonlyArray<{ key: SellerOrderFilterTab; label: string }> = [
    { key: 'ALL', label: 'All' },
    { key: 'processing', label: 'Processing' },
    { key: 'shipped', label: 'Shipped' },
    { key: 'delivered', label: 'Delivered' },
    { key: 'refunded', label: 'Refunded' },
  ];

  readonly filteredOrders = computed<SellerOrder[]>(() => {
    const tab = this.activeTab();
    const list = this.orders();
    if (tab === 'ALL') {
      return list;
    }
    if (tab === 'refunded') {
      return list.filter((o) => this.isFullyRefunded(o));
    }
    return list.filter((o) => !this.isFullyRefunded(o) && o.status.toLowerCase() === tab);
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    this.api.orders().subscribe({
      next: (r) => {
        this.orders.set(r.items ?? []);
        this.loading.set(false);
      },
      error: (e: unknown) => {
        this.error.set(errorText(e));
        this.loading.set(false);
      },
    });
  }

  selectTab(tab: SellerOrderFilterTab): void {
    this.activeTab.set(tab);
  }

  tabCount(tab: SellerOrderFilterTab): number {
    const list = this.orders();
    if (tab === 'ALL') {
      return list.length;
    }
    if (tab === 'refunded') {
      return list.filter((o) => this.isFullyRefunded(o)).length;
    }
    return list.filter((o) => !this.isFullyRefunded(o) && o.status.toLowerCase() === tab).length;
  }

  isFullyRefunded(order: SellerOrder): boolean {
    const total = (order.subtotal_cents || 0) + (order.shipping_cents || 0);
    return total > 0 && (order.refunded_cents ?? 0) >= total;
  }

  isPartiallyRefunded(order: SellerOrder): boolean {
    return !this.isFullyRefunded(order) && (order.refunded_cents ?? 0) > 0;
  }

  itemsSummary(order: SellerOrder): string {
    const items = order.items ?? [];
    if (items.length === 0) {
      return 'Order items';
    }
    const first = items[0];
    if (items.length === 1) {
      return `${first.title} (×${first.quantity})`;
    }
    return `${first.title} +${items.length - 1} more`;
  }

  formatLabel(status: string): string {
    const lower = (status || '').toLowerCase();
    return lower ? lower.charAt(0).toUpperCase() + lower.slice(1).replace(/_/g, ' ') : '';
  }

  statusClasses(status: string): string {
    switch ((status || '').toLowerCase()) {
      case 'delivered':
        return 'bg-emerald-100 text-emerald-900';
      case 'shipped':
        return 'bg-sky-100 text-sky-900';
      case 'processing':
        return 'bg-amber-100 text-amber-900';
      case 'cancelled':
        return 'bg-slate-200 text-slate-800';
      default:
        return 'bg-cream-100 text-ink';
    }
  }
}
