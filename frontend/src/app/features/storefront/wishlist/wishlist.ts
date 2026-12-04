import { DOCUMENT } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Observable, catchError, from, map, mergeMap, of, switchMap, toArray } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../../core/auth/auth.service';
import { Header } from '../../../shared/components/header/header';
import { StorefrontApi, PublicCatalogProduct } from '../services/storefront-api';
import { WishlistApi, WishlistItem } from '../services/wishlist-api';

type SavedProduct = { id: string; order: number; state: 'ready' | 'unavailable' | 'error'; product: PublicCatalogProduct | null; image: string | null; imageError: boolean };
type ItemAction = 'cart' | 'remove';

function readProduct(response: unknown, id: string): PublicCatalogProduct {
  if (!response || typeof response !== 'object' || !('product' in response)) throw new Error('Missing product');
  const p = response.product as Partial<PublicCatalogProduct> | null;
  if (!p || String(p.id) !== id || typeof p.title !== 'string' || typeof p.currency !== 'string' ||
      typeof p.price_cents !== 'number' || !Number.isFinite(p.price_cents) ||
      typeof p.available_qty !== 'number' || !Number.isFinite(p.available_qty) ||
      typeof p.shop_name !== 'string') throw new Error('Invalid product response');
  return p as PublicCatalogProduct;
}

@Component({ selector: 'app-wishlist', standalone: true, imports: [Header, RouterLink], templateUrl: './wishlist.html', styleUrl: './wishlist.scss' })
export class Wishlist implements OnInit {
  private readonly api = inject(WishlistApi);
  private readonly catalog = inject(StorefrontApi);
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly base = environment.apiBaseUrl.replace(/\/+$/, '');
  private readonly mediaOrigin = new URL(this.base, inject(DOCUMENT).baseURI).origin;
  readonly items = signal<SavedProduct[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly signedIn = signal(false);
  readonly notice = signal('');
  readonly noticeError = signal(false);
  readonly pending = signal<ReadonlyMap<string, ItemAction>>(new Map());
  readonly added = signal<ReadonlySet<string>>(new Set());
  readonly page = signal(1);
  readonly pageSize = 9;
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.items().length / this.pageSize)));
  readonly visible = computed(() => this.items().slice((this.page() - 1) * this.pageSize, this.page() * this.pageSize));
  readonly first = computed(() => this.items().length ? (this.page()-1)*this.pageSize+1 : 0);
  readonly last = computed(() => Math.min(this.page()*this.pageSize, this.items().length));
  readonly hasDetailErrors = computed(() => this.items().some(i => i.state === 'error'));
  ngOnInit(): void { this.loadWishlist(); }

  loadWishlist(): void {
    if (this.loading() || this.pending().size) return;
    this.signedIn.set(this.auth.isLoggedIn());
    this.error.set(''); this.notice.set(''); this.added.set(new Set());
    if (!this.signedIn()) { this.items.set([]); return; }
    this.loading.set(true);
    this.api.getWishlist().pipe(
      switchMap(r => {
        const unique = [...new Map((r.items ?? []).map(i => [String(i.productId), i])).values()];
        return from(unique).pipe(mergeMap((item, index) => this.loadItem(item, index), 4), toArray());
      }), takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: rows => { this.items.set(rows.sort((a,b) => a.order-b.order)); this.page.set(1); this.loading.set(false); },
      error: (e: HttpErrorResponse) => {
        this.loading.set(false); this.items.set([]);
        if (e.status === 401) this.signedIn.set(false);
        else this.error.set('Could not load your saved items. Please try again.');
      }
    });
  }

  private loadItem(item: WishlistItem, order: number): Observable<SavedProduct> {
    const id = String(item.productId);
    const base = { id, order, image: null, imageError: false };
    return this.catalog.getProductById(id).pipe(
      map(r => readProduct(r, id)),
      switchMap(product => {
        if (product.status && product.status !== 'published') return of<SavedProduct>({...base, state:'unavailable', product:null});
        return this.catalog.getProductImages(Number(id)).pipe(
          map(({items}) => {
            const cover = [...(items ?? [])].sort((a,b) => a.sort_order-b.sort_order || a.id-b.id)[0];
            return {image: this.mediaUrl(cover?.image_url ?? null), imageError:false};
          }), catchError(() => of({image:null, imageError:true})),
          map((media): SavedProduct => ({...base,...media, state:'ready', product}))
        );
      }),
      catchError((e: unknown) => of<SavedProduct>({...base, state:e instanceof HttpErrorResponse && [404,410].includes(e.status) ? 'unavailable' : 'error', product:null}))
    );
  }
  private mediaUrl(path: string | null): string | null {
    if (!path) return null;
    try { const u = new URL(path, this.mediaOrigin); return ['http:', 'https:'].includes(u.protocol) ? u.href : null; } catch { return null; }
  }
  imageFailed(id: string): void { this.items.update(rows => rows.map(r => r.id === id ? {...r,image:null,imageError:true} : r)); }
  setPage(n: number): void { if (n >= 1 && n <= this.totalPages()) this.page.set(n); }
  private setPending(id: string, action: ItemAction | null): void {
    this.pending.update(old => { const next = new Map(old); if (action) next.set(id, action); else next.delete(id); return next; });
  }
  private report(message: string, error = false): void { this.notice.set(message); this.noticeError.set(error); }
  private handleError(e: HttpErrorResponse, action: ItemAction): void {
    if (e.status === 401) { this.signedIn.set(false); this.items.set([]); this.added.set(new Set()); return; }
    this.report(action === 'cart'
      ? (e.status === 409 ? 'This item or quantity is unavailable. Check your cart and current stock.' : 'Could not confirm the cart update. Check your cart before retrying.')
      : 'Could not remove this saved item. Please retry or refresh your wishlist.', true);
  }
  removeItem(row: SavedProduct): void {
    if (this.loading() || this.pending().has(row.id) || !this.signedIn()) return;
    this.setPending(row.id, 'remove'); this.notice.set('');
    this.api.removeFromWishlist(row.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.setPending(row.id,null); this.items.update(rows => rows.filter(i => i.id !== row.id)); this.page.set(Math.min(this.page(),this.totalPages())); this.report(`${row.product?.title ?? 'Saved item'} removed from your wishlist.`); },
      error: (e: HttpErrorResponse) => { this.setPending(row.id,null); this.handleError(e,'remove'); }
    });
  }
  addToCart(row: SavedProduct): void {
    if (this.loading() || this.pending().has(row.id) || this.added().has(row.id) || !this.signedIn() || row.state !== 'ready' || !row.product || row.product.available_qty <= 0) return;
    this.setPending(row.id,'cart'); this.notice.set('');
    this.http.post(`${this.base}/me/cart/items`, {product_id:Number(row.id),quantity:1}).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.setPending(row.id,null); this.added.update(ids => new Set([...ids,row.id])); this.report(`${row.product!.title} added to your cart. It is still saved in your wishlist.`); },
      error: (e: HttpErrorResponse) => { this.setPending(row.id,null); this.handleError(e,'cart'); }
    });
  }
}
