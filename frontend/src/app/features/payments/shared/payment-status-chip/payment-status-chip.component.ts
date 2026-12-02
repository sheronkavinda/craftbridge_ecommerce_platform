import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { PaymentStatus } from '../../payments.models';

export type PaymentChipStatus = PaymentStatus | 'PAID' | 'PARTIALLY_REFUNDED' | 'REFUNDED' | string;

@Component({
  selector: 'app-payment-status-chip',
  standalone: true,
  templateUrl: './payment-status-chip.component.html',
  styleUrl: './payment-status-chip.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PaymentStatusChipComponent {
  readonly status = input.required<PaymentChipStatus>();

  readonly normalizedStatus = computed<string>(() =>
    (this.status() ?? '').trim().toUpperCase(),
  );

  readonly label = computed<string>(() => {
    switch (this.normalizedStatus()) {
      case 'SUCCESS':
      case 'PAID':
        return 'Paid';
      case 'PARTIALLY_REFUNDED':
        return 'Partially refunded';
      case 'REFUNDED':
        return 'Refunded';
      case 'PENDING':
        return 'Pending';
      case 'FAILED':
        return 'Failed';
      case 'CANCELLED':
        return 'Cancelled';
      case 'EXPIRED':
        return 'Expired';
      default:
        return this.status();
    }
  });

  readonly badgeClasses = computed<string>(() => {
    switch (this.normalizedStatus()) {
      case 'SUCCESS':
      case 'PAID':
        return 'bg-emerald-100 text-emerald-900';
      case 'PENDING':
      case 'PARTIALLY_REFUNDED':
        return 'bg-amber-100 text-amber-900';
      case 'FAILED':
        return 'bg-red-100 text-red-900';
      case 'REFUNDED':
      case 'CANCELLED':
      case 'EXPIRED':
      default:
        return 'bg-slate-200 text-slate-800';
    }
  });
}
