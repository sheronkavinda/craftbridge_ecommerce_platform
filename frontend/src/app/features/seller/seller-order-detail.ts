import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MoneyPipe } from '../payments/shared/money.pipe';
import { SellerShellComponent } from '../payments/shared/seller-shell/seller-shell.component';
import { SellerApi, errorText } from './seller-api.service';
import { SellerOrder, SellerShipmentEvent } from './seller.models';

export interface SellerTimelineStep {
  key: 'paid' | 'processing' | 'shipped' | 'delivered';
  title: string;
  subtitle: string;
  at: string | null;
  done: boolean;
  active: boolean;
}

@Component({
  standalone: true,
  selector: 'app-seller-order-detail',
  imports: [SellerShellComponent, RouterLink, ReactiveFormsModule, DatePipe, MoneyPipe],
  templateUrl: './seller-order-detail.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SellerOrderDetail implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(SellerApi);
  private readonly fb = inject(FormBuilder);

  readonly loading = signal<boolean>(true);
  readonly loadError = signal<string>('');
  readonly order = signal<SellerOrder | null>(null);
  readonly submitting = signal<boolean>(false);
  readonly submitError = signal<string>('');
  readonly submitSuccess = signal<string>('');

  readonly carrierOptions: readonly string[] = [
    'Sri Lanka Post',
    'DHL Express',
    'FedEx',
    'UPS',
    'Aramex',
  ];

  readonly shipmentForm = this.fb.nonNullable.group({
    carrier: ['Sri Lanka Post', [Validators.required, Validators.maxLength(100)]],
    tracking_number: ['', [Validators.required, Validators.maxLength(150)]],
    note: ['', [Validators.maxLength(255)]],
  });

  readonly totalItemCount = computed<number>(() => {
    const o = this.order();
    if (!o) {
      return 0;
    }
    return (o.items ?? []).reduce((sum, item) => sum + item.quantity, 0);
  });

  readonly suborderTotalCents = computed<number>(() => {
    const o = this.order();
    if (!o) {
      return 0;
    }
    return (o.subtotal_cents || 0) + (o.shipping_cents || 0);
  });

  readonly refundedCents = computed<number>(() => this.order()?.refunded_cents ?? 0);

  readonly isFullyRefunded = computed<boolean>(() => {
    const total = this.suborderTotalCents();
    return total > 0 && this.refundedCents() >= total;
  });

  readonly isPartiallyRefunded = computed<boolean>(
    () => !this.isFullyRefunded() && this.refundedCents() > 0,
  );

  readonly isShippedOrDelivered = computed<boolean>(() => {
    const st = (this.order()?.status ?? '').toLowerCase();
    return st === 'shipped' || st === 'delivered';
  });

  readonly canMarkAsShipped = computed<boolean>(() => {
    const o = this.order();
    if (!o || this.isFullyRefunded()) {
      return false;
    }
    return (
      o.payment_status.toLowerCase() === 'paid' &&
      o.status.toLowerCase() === 'processing' &&
      !this.submitting()
    );
  });

  readonly canMarkAsDelivered = computed<boolean>(() => {
    const o = this.order();
    if (!o || this.isFullyRefunded()) {
      return false;
    }
    return (
      o.payment_status.toLowerCase() === 'paid' &&
      o.status.toLowerCase() === 'shipped' &&
      !this.submitting()
    );
  });

  readonly timelineSteps = computed<SellerTimelineStep[]>(() => {
    const o = this.order();
    if (!o) {
      return [];
    }
    const status = o.status.toLowerCase();
    const isPaid = o.payment_status.toLowerCase() === 'paid';
    const eventByStatus = new Map<string, SellerShipmentEvent>();
    for (const ev of o.events ?? []) {
      eventByStatus.set(ev.status.toLowerCase(), ev);
    }

    const processingDone =
      isPaid &&
      (status === 'processing' ||
        status === 'shipped' ||
        status === 'delivered' ||
        eventByStatus.has('processing'));
    const shippedDone =
      status === 'shipped' || status === 'delivered' || eventByStatus.has('shipped');
    const deliveredDone = status === 'delivered' || eventByStatus.has('delivered');

    return [
      {
        key: 'paid',
        title: 'Payment received',
        subtitle: isPaid ? "Buyer's payment confirmed." : 'Awaiting payment confirmation.',
        at: isPaid ? o.created_at : null,
        done: isPaid,
        active: isPaid && !processingDone,
      },
      {
        key: 'processing',
        title: 'Processing',
        subtitle: shippedDone
          ? 'Prepared for shipment.'
          : processingDone
            ? 'Preparing your order for shipment.'
            : 'Pending',
        at: eventByStatus.get('processing')?.created_at ?? (processingDone ? o.created_at : null),
        done: shippedDone,
        active: processingDone && !shippedDone,
      },
      {
        key: 'shipped',
        title: 'Shipped',
        subtitle: shippedDone
          ? o.tracking_number
            ? `Dispatched via ${o.carrier || 'carrier'} (${o.tracking_number}).`
            : 'Shipment dispatched.'
          : 'Pending',
        at: o.shipped_at ?? eventByStatus.get('shipped')?.created_at ?? null,
        done: shippedDone,
        active: shippedDone && !deliveredDone,
      },
      {
        key: 'delivered',
        title: 'Delivered',
        subtitle: deliveredDone ? 'Delivered to buyer.' : 'Pending',
        at: o.delivered_at ?? eventByStatus.get('delivered')?.created_at ?? null,
        done: deliveredDone,
        active: deliveredDone,
      },
    ];
  });

  ngOnInit(): void {
    const rawId = (this.route.snapshot.paramMap.get('id') ?? '').trim();
    const parsed = Number(rawId);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      this.loading.set(false);
      this.loadError.set('Order not found.');
      return;
    }
    this.loadOrder(parsed);
  }

  loadOrder(id?: number): void {
    const targetId = id ?? this.order()?.id;
    if (!targetId) {
      return;
    }

    this.loading.set(true);
    this.loadError.set('');

    this.api.order(targetId).subscribe({
      next: (res) => {
        const item = res.item;
        this.order.set(item);
        if (item.carrier || item.tracking_number) {
          this.shipmentForm.patchValue({
            carrier: item.carrier || 'Sri Lanka Post',
            tracking_number: item.tracking_number || '',
          });
        }
        this.loading.set(false);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        this.loadError.set(errorText(e));
      },
    });
  }

  markAsShipped(): void {
    const current = this.order();
    if (!current || !this.canMarkAsShipped()) {
      return;
    }
    if (this.shipmentForm.invalid) {
      this.shipmentForm.markAllAsTouched();
      return;
    }

    const raw = this.shipmentForm.getRawValue();
    const carrier = raw.carrier.trim();
    const trackingNumber = raw.tracking_number.trim();
    if (!carrier || !trackingNumber) {
      this.shipmentForm.markAllAsTouched();
      return;
    }

    this.submitting.set(true);
    this.submitError.set('');
    this.submitSuccess.set('');

    this.api
      .updateFulfillment(current.id, {
        status: 'shipped',
        carrier,
        tracking_number: trackingNumber,
        note: raw.note.trim() || undefined,
      })
      .subscribe({
        next: () => {
          this.submitting.set(false);
          this.submitSuccess.set(`Suborder #${current.id} marked as shipped.`);
          this.loadOrder(current.id);
        },
        error: (e: unknown) => {
          this.submitting.set(false);
          this.submitError.set(errorText(e));
        },
      });
  }

  markAsDelivered(): void {
    const current = this.order();
    if (!current || !this.canMarkAsDelivered()) {
      return;
    }

    this.submitting.set(true);
    this.submitError.set('');
    this.submitSuccess.set('');

    this.api
      .updateFulfillment(current.id, {
        status: 'delivered',
      })
      .subscribe({
        next: () => {
          this.submitting.set(false);
          this.submitSuccess.set(`Suborder #${current.id} marked as delivered.`);
          this.loadOrder(current.id);
        },
        error: (e: unknown) => {
          this.submitting.set(false);
          this.submitError.set(errorText(e));
        },
      });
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
