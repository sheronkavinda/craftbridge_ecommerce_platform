import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subscription, exhaustMap, interval, timer } from 'rxjs';
import { LAST_PAYMENT_ATTEMPT_STORAGE_KEY } from '../payment-redirect/payment-redirect.component';
import { BuyerPayment } from '../payments.models';
import { PaymentsApiError, PaymentsApiService } from '../payments-api.service';
import { MoneyPipe } from '../shared/money.pipe';
import { PaymentsShellComponent } from '../shared/payments-shell/payments-shell.component';

const POLL_INTERVAL_MS = 3000;
const MAX_POLL_DURATION_MS = 120_000;
const HISTORY_PAGE_SIZE = 100;
const MAX_HISTORY_PAGES = 10;

@Component({
  selector: 'app-payment-result',
  standalone: true,
  imports: [DatePipe, RouterLink, MoneyPipe, PaymentsShellComponent],
  templateUrl: './payment-result.component.html',
  styleUrl: './payment-result.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PaymentResultComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly paymentsApi = inject(PaymentsApiService);
  private readonly destroyRef = inject(DestroyRef);
  private pollSub: Subscription | null = null;
  private deadlineSub: Subscription | null = null;

  readonly loading = signal(true);
  readonly payment = signal<BuyerPayment | null>(null);
  readonly notFoundError = signal<string | null>(null);
  readonly timedOut = signal(false);
  readonly retryableError = signal(false);
  readonly requestedOrderId = signal('');
  readonly isLocalMock = computed(() => this.payment()?.provider.toLowerCase() === 'local_mock');
  readonly providerLabel = computed(() => {
    const raw = this.payment()?.provider ?? '';
    if (raw.toLowerCase() === 'local_mock') return 'Local mock — test only';
    if (raw.toLowerCase() === 'payhere_sandbox') return 'PayHere Sandbox';
    if (raw.toLowerCase() === 'payhere') return 'PayHere';
    return raw || 'Not available';
  });
  readonly failureHeading = computed(() => {
    switch (this.payment()?.status) {
      case 'CANCELLED': return 'Payment was cancelled';
      case 'EXPIRED': return 'This payment session expired';
      default: return "Your payment didn't go through";
    }
  });
  readonly canRetry = computed(() => {
    const p = this.payment();
    return !!p && (p.status === 'FAILED' || p.status === 'CANCELLED') &&
      (!p.order_status || p.order_status.toLowerCase() === 'pending_payment');
  });

  constructor() { this.destroyRef.onDestroy(() => this.stopPolling()); }
  ngOnInit(): void { this.resolveAndLoadPayment(); }
  checkAgain(): void {
    if (this.loading()) return;
    const id = this.payment()?.id;
    this.stopPolling();
    if (id) {
      this.loading.set(true);
      this.notFoundError.set(null);
      this.timedOut.set(false);
      this.retryableError.set(false);
      this.fetchPaymentById(id);
    } else { this.resolveAndLoadPayment(); }
  }

  private resolveAndLoadPayment(): void {
    this.stopPolling();
    this.loading.set(true);
    this.payment.set(null);
    this.notFoundError.set(null);
    this.timedOut.set(false);
    this.retryableError.set(false);
    this.requestedOrderId.set('');
    // Only a server response decides the payment outcome. PayHere sends its attempt ID as order_id.
    const qp = this.route.snapshot.queryParamMap;
    const attempt = (qp.get('attempt') ?? '').trim();
    const order = (qp.get('order_id') ?? '').trim();
    if (attempt) { this.fetchPaymentById(attempt); return; }
    if (order) {
      if (order.startsWith('att-')) { this.fetchPaymentById(order); return; }
      this.requestedOrderId.set(order);
      this.findPaymentForOrder(order, 1);
      return;
    }
    const stored = this.readSessionAttemptId();
    if (stored) { this.fetchPaymentById(stored); return; }
    this.paymentsApi.listPayments(1, 1).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: res => {
        const newest = res.data?.[0];
        if (newest) this.fetchPaymentById(newest.id);
        else this.showError('No recent payment attempts found.', false);
      },
      error: err => this.handleError(err),
    });
  }

  private findPaymentForOrder(order: string, page: number): void {
    this.paymentsApi.listPayments(page, HISTORY_PAGE_SIZE).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: res => {
        const found = res.data.find(p => String(p.order_id) === order);
        if (found) { this.fetchPaymentById(found.id); return; }
        const hasMore = page * HISTORY_PAGE_SIZE < res.meta.total && res.data.length > 0;
        if (hasMore && page < MAX_HISTORY_PAGES) { this.findPaymentForOrder(order, page + 1); return; }
        this.showError(hasMore ? 'Payment not found in recent history. Open your payment history to locate it.' : 'No payment record was found for this order.', false);
      },
      error: err => this.handleError(err),
    });
  }

  private fetchPaymentById(id: string): void {
    this.paymentsApi.getPayment(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: item => {
        this.payment.set(item);
        this.loading.set(false);
        this.notFoundError.set(null);
        this.retryableError.set(false);
        if (item.status === 'PENDING') this.startPolling(item.id);
      },
      error: err => this.handleError(err),
    });
  }

  private startPolling(id: string): void {
    this.stopPolling();
    // exhaustMap prevents overlapping requests; the independent deadline also stops a slow request.
    this.pollSub = interval(POLL_INTERVAL_MS).pipe(
      exhaustMap(() => this.paymentsApi.getPayment(id)),
    ).subscribe({
      next: item => {
        this.payment.set(item);
        if (item.status !== 'PENDING') this.stopPolling();
      },
      error: err => this.handleError(err),
    });
    this.deadlineSub = timer(MAX_POLL_DURATION_MS).subscribe(() => {
      this.timedOut.set(true);
      this.stopPolling();
    });
  }

  private handleError(err: unknown): void {
    const status = err instanceof PaymentsApiError ? err.status : 0;
    if (status === 404) this.showError("We couldn't find that payment record.", false);
    else if (status === 401 || status === 403) this.showError('Sign in with the buyer account for this order to view payment status.', false);
    else this.showError("We couldn't load your payment status right now.", true);
  }
  private showError(message: string, retryable: boolean): void {
    this.stopPolling();
    this.loading.set(false);
    this.notFoundError.set(message);
    this.retryableError.set(retryable);
  }
  private stopPolling(): void {
    this.pollSub?.unsubscribe();
    this.deadlineSub?.unsubscribe();
    this.pollSub = null;
    this.deadlineSub = null;
  }
  private readSessionAttemptId(): string {
    try { return (sessionStorage.getItem(LAST_PAYMENT_ATTEMPT_STORAGE_KEY) ?? '').trim(); }
    catch { return ''; }
  }
}
