import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BuyerPayment } from '../payments.models';
import { PaymentsApiService } from '../payments-api.service';
import { MoneyPipe } from '../shared/money.pipe';
import { PaymentsShellComponent } from '../shared/payments-shell/payments-shell.component';

@Component({
  selector: 'app-test-payment',
  standalone: true,
  imports: [RouterLink, MoneyPipe, PaymentsShellComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-payments-shell>
      <main class="test-payment">
        <a routerLink="/orders" class="back">← My orders</a>
        <section class="card" aria-labelledby="test-payment-heading">
          <p class="eyebrow">LOCAL CHECKOUT · TEST ONLY</p>
          <h1 id="test-payment-heading">Test Payment</h1>
          <p>This is a simulated payment. No real payment or card details are used.</p>
          @if (loading()) {
            <p role="status">Loading your test payment…</p>
          } @else if (error()) {
            <p role="alert" class="error">{{ error() }}</p>
          } @else if (payment(); as item) {
            <dl><div><dt>Order</dt><dd>{{ item.order_number }}</dd></div>
              <div><dt>Amount</dt><dd>{{ item.amount_cents | money: item.currency }}</dd></div></dl>
            @if (item.status === 'PENDING') {
              <div class="actions">
                <button type="button" class="primary" [disabled]="submitting()" (click)="resolve('success')">Simulate success</button>
                <button type="button" class="secondary" [disabled]="submitting()" (click)="resolve('failure')">Simulate failure</button>
              </div>
            } @else {
              <p role="status">This test payment is {{ item.status.toLowerCase() }}.</p>
              <a [routerLink]="['/payments/result']" [queryParams]="{ attempt: item.id }">View payment result</a>
            }
          }
        </section>
      </main>
    </app-payments-shell>
  `,
  styles: [`
    :host{display:block;color:#14213a}.test-payment{max-width:720px;margin:0 auto;padding:2rem 1rem 4rem}
    .back{color:#a54b2c}.card{background:#fffdf9;border:1px solid #e2dbd0;border-radius:18px;padding:clamp(1.25rem,5vw,2.5rem);margin-top:1.5rem}
    .eyebrow{color:#994324;font-size:.72rem;letter-spacing:.15em;font-weight:700}h1{font:400 clamp(2.2rem,6vw,3.5rem) Georgia,serif;margin:.5rem 0}
    p{line-height:1.6}dl{border-top:1px solid #e2dbd0;border-bottom:1px solid #e2dbd0;margin:1.5rem 0}dl div{display:flex;justify-content:space-between;gap:1rem;padding:.85rem 0}dt{color:#536071}dd{margin:0;font-weight:700;text-align:right}
    .actions{display:flex;flex-wrap:wrap;gap:.8rem}button{min-height:46px;border-radius:999px;padding:.75rem 1.2rem;font:inherit;font-weight:600;cursor:pointer}.primary{background:#b6502c;color:white;border:1px solid #b6502c}.secondary{background:#fffdf9;color:#14213a;border:1px solid #14213a}button:disabled{opacity:.55;cursor:wait}button:focus-visible,a:focus-visible{outline:2px solid #b6502c;outline-offset:3px}.error{color:#9b3028}
  `],
})
export class TestPaymentComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly paymentsApi = inject(PaymentsApiService);
  readonly loading = signal(true);
  readonly submitting = signal(false);
  readonly payment = signal<BuyerPayment | null>(null);
  readonly error = signal('');

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('attemptId')?.trim() ?? '';
    if (!id) { this.loading.set(false); this.error.set('Payment attempt not found.'); return; }
    this.paymentsApi.getPayment(id).subscribe({
      next: item => {
        this.loading.set(false);
        if (item.provider !== 'local_mock') { this.error.set('Test payment is unavailable for this attempt.'); return; }
        this.payment.set(item);
      },
      error: () => { this.loading.set(false); this.error.set('Could not load this test payment.'); },
    });
  }

  resolve(outcome: 'success' | 'failure'): void {
    const item = this.payment();
    if (!item || item.provider !== 'local_mock' || item.status !== 'PENDING' || this.submitting()) return;
    this.submitting.set(true);
    this.error.set('');
    this.paymentsApi.resolveMockPayment(item.id, outcome).subscribe({
      next: () => { void this.router.navigate(['/payments/result'], { queryParams: { attempt: item.id } }); },
      error: () => { this.submitting.set(false); this.error.set('Could not resolve this test payment. Check the order status and try again.'); },
    });
  }
}
