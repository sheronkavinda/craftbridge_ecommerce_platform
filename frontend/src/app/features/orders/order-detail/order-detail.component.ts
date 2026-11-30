import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  InjectionToken,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, forkJoin, of } from 'rxjs';
import { PaymentsApiError, PaymentsApiService } from '../../payments/payments-api.service';
import { AccountShellComponent } from '../../payments/shared/account-shell/account-shell.component';
import { FILE_SAVER } from '../../payments/shared/browser-actions.tokens';
import { MoneyPipe } from '../../payments/shared/money.pipe';
import { OrdersApiError, OrdersApiService } from '../orders-api.service';
import { Order, SellerOrder, ShipmentEvent, TrackingInfo } from '../orders.models';

export const CONFIRM_CANCEL_ORDER = new InjectionToken<(message: string) => boolean>(
  'CONFIRM_CANCEL_ORDER',
  {
    providedIn: 'root',
    factory: () => (message: string) => window.confirm(message),
  },
);

export interface TimelineStepView {
  key: 'paid' | 'processing' | 'shipped' | 'delivered';
  label: string;
  done: boolean;
  active: boolean;
  at: string | null;
}

export interface ShipmentCardView {
  sellerOrder: SellerOrder;
  tracking: TrackingInfo | null;
  steps: TimelineStepView[];
}

@Component({
  selector: 'app-order-detail',
  standalone: true,
  imports: [AccountShellComponent, RouterLink, DatePipe, MoneyPipe],
  templateUrl: './order-detail.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrderDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly ordersApi = inject(OrdersApiService);
  private readonly paymentsApi = inject(PaymentsApiService);
  private readonly fileSaver = inject(FILE_SAVER);
  private readonly confirmCancel = inject(CONFIRM_CANCEL_ORDER);

  readonly loading = signal<boolean>(true);
  readonly error = signal<string>('');
  readonly actionError = signal<string>('');
  readonly order = signal<Order | null>(null);
  readonly trackingList = signal<TrackingInfo[]>([]);
  readonly downloadingReceipt = signal<boolean>(false);
  readonly cancellingOrder = signal<boolean>(false);

  readonly totalItemCount = computed<number>(() => {
    const current = this.order();
    if (!current) {
      return 0;
    }
    return current.seller_orders.reduce(
      (sum, so) => sum + so.items.reduce((itemSum, item) => itemSum + item.quantity, 0),
      0,
    );
  });

  readonly shipmentCards = computed<ShipmentCardView[]>(() => {
    const current = this.order();
    if (!current) {
      return [];
    }
    const trackingBySellerOrderId = new Map<number, TrackingInfo>();
    for (const info of this.trackingList()) {
      trackingBySellerOrderId.set(info.seller_order_id, info);
    }

    return current.seller_orders.map((sellerOrder) => {
      const tracking = trackingBySellerOrderId.get(sellerOrder.id) ?? null;
      return {
        sellerOrder,
        tracking,
        steps: buildTimelineSteps(current, sellerOrder, tracking),
      };
    });
  });

  readonly canDownloadReceipt = computed<boolean>(
    () => (this.order()?.payment_status ?? '').toLowerCase() === 'paid',
  );

  readonly canCancelOrder = computed<boolean>(
    () => (this.order()?.status ?? '').toLowerCase() === 'pending_payment',
  );

  readonly canPayNow = computed<boolean>(() => {
    const current = this.order();
    if (!current) {
      return false;
    }
    if (
      current.status.toLowerCase() !== 'pending_payment' ||
      current.payment_status.toLowerCase() !== 'pending'
    ) {
      return false;
    }
    const expiresMs = Date.parse(current.expires_at);
    return Number.isNaN(expiresMs) || expiresMs > Date.now();
  });

  ngOnInit(): void {
    const orderId = (this.route.snapshot.paramMap.get('id') ?? '').trim();
    if (!orderId) {
      this.loading.set(false);
      this.error.set('Order not found.');
      return;
    }
    this.loadOrderDetail(orderId);
  }

  loadOrderDetail(orderId?: string): void {
    const id = orderId ?? String(this.order()?.id ?? this.route.snapshot.paramMap.get('id') ?? '').trim();
    if (!id) {
      return;
    }

    this.loading.set(true);
    this.error.set('');
    this.actionError.set('');

    forkJoin({
      order: this.ordersApi.getOrder(id),
      tracking: this.ordersApi.getTracking(id).pipe(catchError(() => of([] as TrackingInfo[]))),
    }).subscribe({
      next: ({ order, tracking }) => {
        this.order.set(order);
        this.trackingList.set(tracking);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(
          err instanceof OrdersApiError ? err.message : 'Could not load order details.',
        );
      },
    });
  }

  downloadReceipt(): void {
    const current = this.order();
    if (!current || !this.canDownloadReceipt() || this.downloadingReceipt()) {
      return;
    }
    this.downloadingReceipt.set(true);
    this.actionError.set('');

    this.paymentsApi.downloadReceipt(String(current.id)).subscribe({
      next: (downloaded) => {
        this.fileSaver(downloaded.blob, downloaded.filename);
        this.downloadingReceipt.set(false);
      },
      error: (err: unknown) => {
        this.downloadingReceipt.set(false);
        this.actionError.set(
          err instanceof PaymentsApiError
            ? err.message
            : 'Could not download receipt right now.',
        );
      },
    });
  }

  cancelOrder(): void {
    const current = this.order();
    if (!current || !this.canCancelOrder() || this.cancellingOrder()) {
      return;
    }

    const confirmed = this.confirmCancel(
      `Cancel Order #${current.id}? Reserved items will be released back to stock.`,
    );
    if (!confirmed) {
      return;
    }

    this.cancellingOrder.set(true);
    this.actionError.set('');

    this.ordersApi.cancelOrder(current.id).subscribe({
      next: () => {
        this.cancellingOrder.set(false);
        this.loadOrderDetail(String(current.id));
      },
      error: (err: unknown) => {
        this.cancellingOrder.set(false);
        this.actionError.set(
          err instanceof OrdersApiError ? err.message : 'Could not cancel this order.',
        );
      },
    });
  }

  formatStatusLabel(status: string): string {
    switch (status.toLowerCase()) {
      case 'pending_payment':
        return 'Pending payment';
      case 'processing':
        return 'Processing';
      case 'shipped':
        return 'Shipped';
      case 'delivered':
        return 'Delivered';
      case 'completed':
        return 'Completed';
      case 'cancelled':
        return 'Cancelled';
      case 'expired':
        return 'Expired';
      case 'paid':
        return 'Paid';
      default:
        return status;
    }
  }

  statusChipClasses(status: string): string {
    switch (status.toLowerCase()) {
      case 'paid':
      case 'delivered':
      case 'completed':
        return 'bg-emerald-100 text-emerald-900';
      case 'shipped':
        return 'bg-emerald-100 text-emerald-900';
      case 'processing':
        return 'bg-amber-100 text-amber-900';
      case 'pending_payment':
        return 'bg-amber-100 text-amber-900';
      case 'cancelled':
      case 'expired':
      case 'failed':
        return 'bg-slate-200 text-slate-800';
      default:
        return 'bg-cream-100 text-ink';
    }
  }
}

function buildTimelineSteps(
  order: Order,
  sellerOrder: SellerOrder,
  tracking: TrackingInfo | null,
): TimelineStepView[] {
  const isPaid = order.payment_status.toLowerCase() === 'paid';
  const fulfillment = (tracking?.fulfillment_status || sellerOrder.status || '').toLowerCase();

  const eventMap = new Map<string, ShipmentEvent>();
  for (const ev of tracking?.events ?? []) {
    eventMap.set(ev.status.toLowerCase(), ev);
  }

  const processingDone =
    isPaid &&
    (fulfillment === 'processing' ||
      fulfillment === 'shipped' ||
      fulfillment === 'delivered' ||
      eventMap.has('processing'));
  const shippedDone =
    fulfillment === 'shipped' || fulfillment === 'delivered' || eventMap.has('shipped');
  const deliveredDone = fulfillment === 'delivered' || eventMap.has('delivered');

  return [
    {
      key: 'paid',
      label: 'Paid',
      done: isPaid,
      active: isPaid && !processingDone,
      at: isPaid ? order.created_at : null,
    },
    {
      key: 'processing',
      label: 'Processing',
      done: processingDone,
      active: processingDone && !shippedDone,
      at: eventMap.get('processing')?.created_at ?? null,
    },
    {
      key: 'shipped',
      label: 'Shipped',
      done: shippedDone,
      active: shippedDone && !deliveredDone,
      at: eventMap.get('shipped')?.created_at ?? null,
    },
    {
      key: 'delivered',
      label: 'Delivered',
      done: deliveredDone,
      active: deliveredDone,
      at: eventMap.get('delivered')?.created_at ?? null,
    },
  ];
}
