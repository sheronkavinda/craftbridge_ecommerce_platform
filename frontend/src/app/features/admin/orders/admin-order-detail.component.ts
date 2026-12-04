import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MoneyPipe } from '../../payments/shared/money.pipe';
import { AdminOrderDetail } from '../admin.models';
import { AdminService } from '../admin.service';

@Component({
  selector: 'app-admin-order-detail', standalone: true,
  imports: [CommonModule, RouterLink, MoneyPipe],
  templateUrl: './admin-order-detail.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminOrderDetailComponent implements OnInit {
  private readonly api = inject(AdminService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  readonly id = Number(this.route.snapshot.paramMap.get('id'));
  readonly backQuery = this.route.snapshot.queryParams;
  readonly order = signal<AdminOrderDetail | null>(null);
  readonly loading = signal(false);
  readonly missing = signal(false);
  readonly error = signal('');

  statusLabel(value: string): string {
    const words = value.replace(/[_-]+/g, ' ').trim().toLowerCase();
    return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Unknown';
  }

  statusClass(value: string): string {
    switch (value.toLowerCase()) {
      case 'paid':
      case 'completed':
      case 'delivered':
        return 'bg-emerald-100 text-emerald-800';
      case 'processing':
      case 'shipped':
      case 'approved':
      case 'processed':
        return 'bg-sky-100 text-sky-900';
      case 'failed':
      case 'cancelled':
      case 'rejected':
        return 'bg-red-100 text-red-800';
      case 'pending':
      case 'pending_payment':
        return 'bg-amber-100 text-amber-800';
      default:
        return 'bg-cream-100 text-ink';
    }
  }

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading.set(true); this.missing.set(false); this.error.set('');
    this.api.getOrderDetail(this.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (item) => { this.order.set(item); this.loading.set(false); },
      error: (err: unknown) => {
        this.order.set(null); this.loading.set(false);
        if (err instanceof HttpErrorResponse && err.status === 404) this.missing.set(true);
        else this.error.set('Could not load order details.');
      },
    });
  }
}
