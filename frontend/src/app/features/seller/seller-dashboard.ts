import { Component, DestroyRef, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DecimalPipe, DOCUMENT } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, firstValueFrom, forkJoin, of } from 'rxjs';
import { SellerShellComponent } from '../payments/shared/seller-shell/seller-shell.component';
import { SellerApi, errorText } from './seller-api.service';
import { SellerThumbnail } from './seller-thumbnail';
import { Dashboard, Product, Shop } from './seller.models';

type ImageKind = 'profile' | 'banner';
type Filter = 'all' | 'published' | 'draft' | 'archived' | 'low-stock';
type PendingImage = { file: File; url: string };

@Component({
  standalone: true,
  imports: [SellerShellComponent, RouterLink, FormsModule, DecimalPipe, SellerThumbnail],
  templateUrl: './seller-dashboard.html',
  styleUrl: './seller-dashboard.css',
})
export class SellerDashboard implements OnInit, OnDestroy {
  readonly api = inject(SellerApi);
  readonly dash = signal<Dashboard | null>(null);
  readonly products = signal<Product[]>([]);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  private readonly document = inject(DOCUMENT);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  readonly categoryNames = signal<Record<number, string>>({});
  readonly search = signal('');
  readonly filter = signal<Filter>('all');
  readonly page = signal(1);
  readonly pageSize = 8;
  readonly filters: { value: Filter; label: string }[] = [
    { value: 'all', label: 'All products' }, { value: 'published', label: 'Published' },
    { value: 'draft', label: 'Drafts' }, { value: 'archived', label: 'Archived' },
    { value: 'low-stock', label: 'Low stock' },
  ];
  readonly filterCounts = computed(() => {
    const items = this.products();
    return {
      all: items.length,
      published: items.filter(p => p.status === 'published').length,
      draft: items.filter(p => p.status === 'draft').length,
      archived: items.filter(p => p.status === 'archived').length,
      'low-stock': items.filter(p => p.status === 'published' && p.available_qty <= 5).length,
    };
  });
  readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const status = this.filter();
    return this.products().filter(p =>
      (!term || (p.title + ' ' + (this.categoryNames()[p.category_id] ?? '')).toLowerCase().includes(term)) &&
      (status === 'all' || (status === 'low-stock'
        ? p.status === 'published' && p.available_qty <= 5 : p.status === status)));
  });
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.pageSize)));
  readonly visible = computed(() => this.filtered().slice((this.page() - 1) * this.pageSize, this.page() * this.pageSize));
  readonly firstResult = computed(() => this.filtered().length ? (this.page() - 1) * this.pageSize + 1 : 0);
  readonly lastResult = computed(() => Math.min(this.page() * this.pageSize, this.filtered().length));
  readonly imageKinds: ImageKind[] = ['profile', 'banner'];
  readonly pending = signal<Record<ImageKind, PendingImage | null>>({ profile: null, banner: null });
  readonly imageError = signal<Record<ImageKind, string>>({ profile: '', banner: '' });
  readonly imageMessage = signal<Record<ImageKind, string>>({ profile: '', banner: '' });
  readonly uploading = signal<ImageKind | null>(null);
  readonly saving = signal(false);
  name = '';
  description = '';
  email = '';
  private destroyed = false;

  ngOnInit() {
    this.route.fragment.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(fragment => {
      if (fragment) setTimeout(() => this.scrollToSection(fragment));
    });
    void this.load().then(() => setTimeout(() => this.scrollToSection(this.route.snapshot.fragment)));
  }
  private scrollToSection(fragment: string | null) {
    if (this.destroyed || (fragment !== 'catalog-title' && fragment !== 'shop-settings')) return;
    const target = this.document.getElementById(fragment);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start' });
  }
  ngOnDestroy() {
    this.destroyed = true;
    for (const kind of ['profile', 'banner'] as const) {
      const item = this.pending()[kind];
      if (item) URL.revokeObjectURL(item.url);
    }
  }
  jumpToSettings() {
    const target = this.document.getElementById('shop-settings');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start' });
  }
  filterCatalog(value: Filter) {
    this.setSearch('');
    this.setFilter(value);
    const target = this.document.getElementById('catalog-title');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start' });
  }
  setSearch(value: string) { this.search.set(value); this.page.set(1); }
  setFilter(value: Filter) { this.filter.set(value); this.page.set(1); }
  clearFilters() { this.setSearch(''); this.setFilter('all'); }
  goToPage(value: number) { this.page.set(Math.min(this.totalPages(), Math.max(1, value))); }
  load() {
    return this.run(async () => {
      const { summary, list, categories } = await firstValueFrom(forkJoin({
        summary: this.api.dashboard(),
        list: this.api.list(),
        categories: this.api.categories().pipe(catchError(() => of({ items: [] }))),
      }));
      this.categoryNames.set(Object.fromEntries((categories.items ?? []).map(c => [c.id, c.name])));
      this.dash.set(summary.dashboard);
      this.products.set(list.items ?? []);
      this.fields(summary.dashboard.shop);
      this.goToPage(this.page());
    });
  }
  private fields(s: Shop) {
    this.name = s.name;
    this.description = s.description;
    this.email = s.contact_email ?? '';
  }
  hasChanges(): boolean {
    const s = this.dash()?.shop;
    return !!s && (this.name !== s.name || this.description !== s.description || this.email !== (s.contact_email ?? ''));
  }
  resetProfile() {
    const s = this.dash()?.shop;
    if (s) this.fields(s);
    this.error.set(''); this.message.set('');
  }
  async save() {
    if (this.busy() || !this.hasChanges()) return;
    if (this.name.trim().length < 3) { this.error.set('Enter a shop name with at least 3 characters.'); return; }
    this.saving.set(true);
    try { await this.run(async () => {
      const { shop } = await firstValueFrom(this.api.saveShop(this.name.trim(), this.description, this.email.trim()));
      this.dash.update(d => d && { ...d, shop });
      this.fields(shop);
      this.message.set('Shop details saved. Your public storefront has been updated.');
    }); } finally { this.saving.set(false); }
  }
  selectImage(kind: ImageKind, input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.busy()) return;
    this.imageError.update(s => ({ ...s, [kind]: '' }));
    this.imageMessage.update(s => ({ ...s, [kind]: '' }));
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      this.imageError.update(s => ({ ...s, [kind]: 'Choose a JPG, PNG or WebP image.' })); return;
    }
    if (!file.size || file.size > 3 * 1024 * 1024) {
      this.imageError.update(s => ({ ...s, [kind]: 'Choose a non-empty image no larger than 3 MB.' })); return;
    }
    this.cancelImage(kind);
    this.pending.update(s => ({ ...s, [kind]: { file, url: URL.createObjectURL(file) } }));
  }
  cancelImage(kind: ImageKind) {
    const previous = this.pending()[kind];
    if (previous) URL.revokeObjectURL(previous.url);
    this.pending.update(s => ({ ...s, [kind]: null }));
    this.imageError.update(s => ({ ...s, [kind]: '' }));
  }
  async uploadImage(kind: ImageKind) {
    const item = this.pending()[kind];
    if (!item || this.busy()) return;
    this.busy.set(true); this.uploading.set(kind);
    this.imageError.update(s => ({ ...s, [kind]: '' }));
    this.imageMessage.update(s => ({ ...s, [kind]: '' }));
    try {
      const { shop } = await firstValueFrom(this.api.shopPhoto(kind, item.file));
      if (this.destroyed) return;
      this.dash.update(d => d && { ...d, shop });
      this.cancelImage(kind);
      this.imageMessage.update(s => ({ ...s, [kind]: `${kind === 'profile' ? 'Profile' : 'Banner'} image updated successfully.` }));
    } catch (e) {
      if (!this.destroyed) this.imageError.update(s => ({ ...s, [kind]: errorText(e) }));
    } finally { this.busy.set(false); this.uploading.set(null); }
  }
  imagePreview(kind: ImageKind): string | null {
    const item = this.pending()[kind];
    if (item) return item.url;
    const s = this.dash()?.shop;
    const path = kind === 'profile' ? s?.profile_image_url : s?.banner_image_url;
    return path ? this.api.media(path) : null;
  }
  private async run(action: () => Promise<void>) {
    if (this.busy()) return;
    this.busy.set(true); this.error.set(''); this.message.set('');
    try { await action(); }
    catch (e) { this.error.set(errorText(e)); }
    finally { this.busy.set(false); }
  }
}
