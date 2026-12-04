import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MoneyPipe } from '../../payments/shared/money.pipe';
import { AdminOrderSummary } from '../admin.models';
import { AdminService } from '../admin.service';

@Component({
  selector: 'app-admin-orders',
  standalone: true,
  imports: [CommonModule, FormsModule, MoneyPipe],
  templateUrl: './admin-orders.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminOrdersComponent implements OnInit {
  private readonly adminService = inject(AdminService);
  private readonly destroyRef = inject(DestroyRef);
  private requestVersion = 0;

  readonly pageSize = 20;
  readonly orders = signal<AdminOrderSummary[]>([]);
  readonly total = signal(0);
  readonly offset = signal(0);
  readonly status = signal('');
  readonly paymentStatus = signal('');
  readonly loading = signal(false);
  readonly error = signal('');
  readonly pageNumber = computed(() => Math.floor(this.offset() / this.pageSize) + 1);
  readonly pageCount = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize)));

  ngOnInit(): void {
    this.load();
  }

  setStatus(value: string): void {
    this.status.set(value);
    this.offset.set(0);
    this.load();
  }

  setPaymentStatus(value: string): void {
    this.paymentStatus.set(value);
    this.offset.set(0);
    this.load();
  }

  previousPage(): void {
    if (this.offset() === 0) return;
    this.offset.update((value) => Math.max(0, value - this.pageSize));
    this.load();
  }

  nextPage(): void {
    if (this.offset() + this.pageSize >= this.total()) return;
    this.offset.update((value) => value + this.pageSize);
    this.load();
  }

  load(): void {
    const version = ++this.requestVersion;
    this.loading.set(true);
    this.error.set('');
    this.adminService
      .listOrders(this.status(), this.paymentStatus(), this.pageSize, this.offset())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          if (version !== this.requestVersion) return;
          this.orders.set(page.items ?? []);
          this.total.set(page.total);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          if (version !== this.requestVersion) return;
          this.orders.set([]);
          this.total.set(0);
          this.error.set(
            err instanceof HttpErrorResponse
              ? err.error?.error || 'Could not load orders.'
              : 'Could not load orders.',
          );
          this.loading.set(false);
        },
      });
  }
}
