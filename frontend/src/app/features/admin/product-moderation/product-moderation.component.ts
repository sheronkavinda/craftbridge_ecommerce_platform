import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MoneyPipe } from '../../payments/shared/money.pipe';
import { PendingProduct } from '../admin.models';
import { AdminService } from '../admin.service';

@Component({
  selector: 'app-product-moderation',
  standalone: true,
  imports: [CommonModule, FormsModule, MoneyPipe],
  templateUrl: './product-moderation.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductModerationComponent implements OnInit {
  readonly api = inject(AdminService);
  private readonly destroyRef = inject(DestroyRef);
  private requestVersion = 0;
  readonly pageSize = 20;
  readonly items = signal<PendingProduct[]>([]);
  readonly total = signal(0);
  readonly offset = signal(0);
  readonly loading = signal(false);
  readonly busyID = signal<number | null>(null);
  readonly error = signal('');
  readonly notice = signal('');
  readonly selected = signal<PendingProduct | null>(null);
  readonly rejectionReason = signal('');
  readonly pageNumber = computed(() => Math.floor(this.offset() / this.pageSize) + 1);
  readonly pageCount = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize)));

  ngOnInit(): void { this.load(); }

  load(): void {
    const version = ++this.requestVersion;
    this.loading.set(true);
    this.error.set('');
    this.api.listPendingProducts(this.pageSize, this.offset()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (page) => {
        if (version !== this.requestVersion) return;
        if (this.offset() > 0 && page.total <= this.offset()) {
          this.offset.update((value) => Math.max(0, value - this.pageSize));
          this.load();
          return;
        }
        this.items.set(page.items ?? []);
        this.total.set(page.total);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        if (version !== this.requestVersion) return;
        this.loading.set(false);
        this.error.set(err instanceof HttpErrorResponse ? err.error?.error || 'Could not load pending listings.' : 'Could not load pending listings.');
      },
    });
  }

  previous(): void { if (this.offset() > 0) { this.offset.update((n) => n - this.pageSize); this.load(); } }
  next(): void { if (this.offset() + this.pageSize < this.total()) { this.offset.update((n) => n + this.pageSize); this.load(); } }
  openReject(item: PendingProduct): void { this.selected.set(item); this.rejectionReason.set(''); this.error.set(''); }
  closeReject(): void { this.selected.set(null); this.rejectionReason.set(''); }
  reject(): void {
    const item = this.selected();
    const reason = this.rejectionReason().trim();
    if (!item || reason.length < 3 || reason.length > 1000) return;
    this.decide(item, 'reject', reason);
  }
  decide(item: PendingProduct, decision: 'approve' | 'reject' | 'archive', reason = ''): void {
    if (this.busyID() !== null) return;
    this.busyID.set(item.id);
    this.error.set('');
    this.notice.set('');
    this.api.decideProduct(item.id, decision, reason).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.busyID.set(null);
        this.closeReject();
        this.notice.set(`Product #${item.id} ${decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'archived'}.`);
        this.load();
      },
      error: (err: unknown) => {
        this.busyID.set(null);
        this.closeReject();
        this.error.set(err instanceof HttpErrorResponse ? err.error?.error || 'Moderation failed.' : 'Moderation failed.');
        if (err instanceof HttpErrorResponse && err.status === 409) this.load();
      },
    });
  }
}
