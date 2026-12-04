import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AccountShellComponent } from '../../payments/shared/account-shell/account-shell.component';
import { MoneyPipe } from '../../payments/shared/money.pipe';
import { OrdersApiError, OrdersApiService } from '../orders-api.service';
import { OrderSummary } from '../orders.models';

@Component({
  selector: 'app-orders-list',
  standalone: true,
  imports: [AccountShellComponent, RouterLink, DatePipe, MoneyPipe],
  templateUrl: './orders-list.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrdersListComponent implements OnInit {
  private readonly ordersApi = inject(OrdersApiService);

  readonly loading = signal<boolean>(true);
  readonly error = signal<string>('');
  readonly orders = signal<OrderSummary[]>([]);
  readonly orderFilters = ['all', 'pending_payment', 'processing', 'completed', 'cancelled', 'expired'];
  readonly orderFilter = signal('all');
  readonly visibleOrders = computed(() => this.orders().filter(o => this.orderFilter() === 'all' || o.status.toLowerCase() === this.orderFilter()));

  ngOnInit(): void {
    this.loadOrders();
  }

  loadOrders(): void {
    this.loading.set(true);
    this.error.set('');

    this.ordersApi.listOrders().subscribe({
      next: (items) => {
        this.orders.set(items);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(
          err instanceof OrdersApiError
            ? err.message
            : 'Could not load your orders. Please try again.',
        );
      },
    });
  }

  formatOrderStatus(status: string): string {
    switch (status.toLowerCase()) {
      case 'pending_payment':
        return 'Pending payment';
      case 'processing':
        return 'Processing';
      case 'completed':
        return 'Completed';
      case 'cancelled':
        return 'Cancelled';
      case 'expired':
        return 'Expired';
      default:
        return status;
    }
  }

  orderStatusClasses(status: string): string {
    switch (status.toLowerCase()) {
      case 'completed':
        return 'bg-emerald-100 text-emerald-900';
      case 'processing':
        return 'bg-sky-100 text-sky-900';
      case 'pending_payment':
        return 'bg-amber-100 text-amber-900';
      case 'cancelled':
      case 'expired':
        return 'bg-slate-200 text-slate-800';
      default:
        return 'bg-cream-100 text-ink';
    }
  }

  formatPaymentStatus(status: string): string {
    switch (status.toLowerCase()) {
      case 'paid':
        return 'Paid';
      case 'pending':
        return 'Pending';
      case 'failed':
        return 'Failed';
      default:
        return status;
    }
  }

  paymentStatusClasses(status: string): string {
    switch (status.toLowerCase()) {
      case 'paid':
        return 'bg-emerald-100 text-emerald-900';
      case 'pending':
        return 'bg-amber-100 text-amber-900';
      case 'failed':
        return 'bg-red-100 text-red-900';
      default:
        return 'bg-cream-100 text-ink';
    }
  }
}
