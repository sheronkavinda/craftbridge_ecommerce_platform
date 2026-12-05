import { DOCUMENT, DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { EMPTY, Observable, Subject, catchError, distinctUntilChanged, forkJoin, map, merge, of, switchMap } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../../core/auth/auth.service';
import { Header } from '../../../shared/components/header/header';
import { PublicShop, StorefrontApi } from '../services/storefront-api';
import { WishlistApi } from '../services/wishlist-api';
import { PublicReviews, ReviewApi } from '../services/review-api';

interface GalleryImage { url: string; alt: string; }
interface ProductDetailData {
  id: string; name: string; price: number; currency: string;
  sellerName: string; shopId: number | null; category: string;
  stockQuantity: number; description: string; images: GalleryImage[];
  shop: PublicShop | null; galleryError: boolean;
}

function readCatalogProduct(response: unknown) {
  if (!response || typeof response !== 'object' || !('product' in response)) throw new Error('Missing product.');
  const p = response.product;
  if (!p || typeof p !== 'object' || !('id' in p) || typeof p.id !== 'number' ||
      !('title' in p) || typeof p.title !== 'string' || !('price_cents' in p) || typeof p.price_cents !== 'number' ||
      !('currency' in p) || typeof p.currency !== 'string' || !('shop_name' in p) || typeof p.shop_name !== 'string' ||
      !('available_qty' in p) || typeof p.available_qty !== 'number') throw new Error('Invalid catalog response.');
  return { id: String(p.id), name: p.title, price: p.price_cents / 100, currency: p.currency,
    sellerName: p.shop_name, stockQuantity: Math.max(0, p.available_qty),
    shopId: 'shop_id' in p && typeof p.shop_id === 'number' ? p.shop_id : null,
    category: 'category_name' in p && typeof p.category_name === 'string' ? p.category_name : '',
    description: 'description' in p && typeof p.description === 'string' ? p.description : '' };
}

@Component({ selector: 'app-product-detail', standalone: true, imports: [Header, RouterLink, DatePipe, DecimalPipe],
  templateUrl: './product-detail.html', styleUrl: './product-detail.scss' })
export class ProductDetail implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(StorefrontApi);
  private readonly wishlistApi = inject(WishlistApi);
  private readonly reviewApi = inject(ReviewApi);
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly base = environment.apiBaseUrl.replace(/\/+$/, '');
  private readonly mediaOrigin = new URL(this.base, inject(DOCUMENT).baseURI).origin;
  private readonly retry = new Subject<string>();
  readonly product = signal<ProductDetailData | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly selectedImageIndex = signal(0);
  readonly failedImages = signal<ReadonlySet<string>>(new Set<string>());
  readonly logoFailed = signal(false);
  readonly quantity = signal(1);
  readonly cartPending = signal(false);
  readonly cartMessage = signal('');
  readonly cartSuccess = signal(false);
  readonly wishlistLoading = signal(false);
  readonly wishlistReady = signal(false);
  readonly isWishlisted = signal(false);
  readonly wishlistMessage = signal('');
  readonly signInRequired = signal(false);
  readonly reviews = signal<PublicReviews | null>(null);
  readonly reviewsLoading = signal(false);
  readonly reviewsError = signal('');
  readonly maximum = computed(() => Math.min(this.product()?.stockQuantity ?? 0, 99));
  readonly selectedImage = computed(() => this.product()?.images[this.selectedImageIndex()] ?? null);
  readonly subtotal = computed(() => (this.product()?.price ?? 0) * this.quantity());
  get productId(): string | null { return this.route.snapshot.paramMap.get('id'); }

  ngOnInit(): void {
    merge(this.route.paramMap.pipe(map(p => p.get('id')?.trim() ?? ''), distinctUntilChanged()), this.retry).pipe(
      switchMap(id => {
        this.product.set(null); this.loading.set(true); this.error.set('');
        this.selectedImageIndex.set(0); this.failedImages.set(new Set()); this.logoFailed.set(false);
        this.quantity.set(1); this.cartPending.set(false); this.cartMessage.set(''); this.cartSuccess.set(false);
        this.wishlistLoading.set(false); this.wishlistReady.set(false); this.isWishlisted.set(false);
        this.reviews.set(null); this.reviewsLoading.set(false); this.reviewsError.set('');
        this.wishlistMessage.set(''); this.signInRequired.set(false);
        if (!id) { this.error.set('Invalid product ID.'); this.loading.set(false); return EMPTY; }
        return this.api.getProductById(id).pipe(
          map(readCatalogProduct),
          switchMap(p => forkJoin({
            gallery: this.api.getProductImages(Number(p.id)).pipe(
              map(({ items }) => ({ images: [...(items ?? [])].sort((a,b) => a.sort_order-b.sort_order || a.id-b.id)
                .map(i => ({url: this.mediaUrl(i.image_url), alt: i.alt_text?.trim() || p.name})).filter(i => !!i.url), galleryError: false })),
              catchError(() => of({images: [] as GalleryImage[], galleryError: true}))),
            shop: p.shopId === null ? of(null) : this.http.get<{items: PublicShop[]}>(`${this.base}/shops`).pipe(
              map(r => (r.items ?? []).find(s => s.id === p.shopId) ?? null), catchError(() => of(null)))
          }).pipe(map(({gallery,shop}): ProductDetailData => ({...p,...gallery,shop})))),
          catchError((e: unknown) => {
            this.error.set(e instanceof HttpErrorResponse && e.status === 404 ? 'This product is no longer available.' : 'Could not load this product. Please try again.');
            this.loading.set(false); return EMPTY;
          })
        );
      }), takeUntilDestroyed(this.destroyRef)
    ).subscribe(p => { this.product.set(p); this.loading.set(false); this.loadWishlist(); this.loadReviews(p.id); });
  }
  loadReviews(productId: string): void {
    this.reviewsLoading.set(true); this.reviewsError.set('');
    this.reviewApi.list(productId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: reviews => {
        if (this.product()?.id !== productId) return;
        this.reviews.set(reviews); this.reviewsLoading.set(false);
      },
      error: () => {
        if (this.product()?.id !== productId) return;
        this.reviewsLoading.set(false); this.reviewsError.set('Could not load reviews. Please try again.');
      },
    });
  }
  retryReviews(): void { const id = this.product()?.id; if (id) this.loadReviews(id); }
  reload(): void { if (!this.loading()) this.retry.next(this.productId ?? ''); }
  mediaUrl(path: string | null): string {
    if (!path) return '';
    try { const url = new URL(path, this.mediaOrigin); return ['http:', 'https:'].includes(url.protocol) ? url.href : ''; }
    catch { return ''; }
  }
  selectImage(index: number): void { if (index >= 0 && index < (this.product()?.images.length ?? 0)) this.selectedImageIndex.set(index); }
  imageFailed(url: string): void { this.failedImages.update(ids => new Set([...ids,url])); }
  increaseQuantity(): void { if (this.quantity() < this.maximum() && !this.cartPending()) this.quantity.update(n => n+1); }
  decreaseQuantity(): void { if (!this.cartPending()) this.quantity.update(n => Math.max(1,n-1)); }
  openGallery(dialog: HTMLDialogElement): void { if (!dialog.open && this.selectedImage() && !this.failedImages().has(this.selectedImage()!.url)) dialog.showModal(); }
  closeGallery(dialog: HTMLDialogElement): void { if (dialog.open) dialog.close(); }
  galleryKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault(); this.selectImage(this.selectedImageIndex() + (event.key === 'ArrowLeft' ? -1 : 1));
    }
  }
  loadWishlist(): void {
    const p = this.product();
    if (!p || this.wishlistLoading() || !this.auth.isLoggedIn()) return;
    this.wishlistLoading.set(true); this.wishlistReady.set(false); this.wishlistMessage.set('');
    this.wishlistApi.getWishlist().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: r => { if (this.product() !== p) return; this.isWishlisted.set((r.items ?? []).some(i => String(i.productId) === p.id)); this.wishlistReady.set(true); this.wishlistLoading.set(false); },
      error: () => { if (this.product() !== p) return; this.wishlistLoading.set(false); this.wishlistMessage.set('Could not check saved items. Select the heart to retry.'); }
    });
  }
  toggleWishlist(): void {
    const p = this.product(); if (!p || this.wishlistLoading()) return;
    if (!this.auth.isLoggedIn()) { this.signInRequired.set(true); this.wishlistMessage.set('Sign in to save this product.'); return; }
    if (!this.wishlistReady()) { this.loadWishlist(); return; }
    this.wishlistLoading.set(true); this.wishlistMessage.set(''); this.signInRequired.set(false);
    const removing = this.isWishlisted();
    const req: Observable<unknown> = removing ? this.wishlistApi.removeFromWishlist(p.id) : this.wishlistApi.addToWishlist(p.id);
    req.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { if (this.product() !== p) return; this.isWishlisted.set(!removing); this.wishlistLoading.set(false); this.wishlistMessage.set(removing ? 'Removed from your wishlist.' : 'Saved to your wishlist.'); },
      error: (e: HttpErrorResponse) => { if (this.product() !== p) return; this.wishlistLoading.set(false); this.wishlistReady.set(false); this.signInRequired.set(e.status === 401); this.wishlistMessage.set(e.status === 401 ? 'Sign in to save this product.' : 'Could not update your wishlist. Select the heart to retry.'); }
    });
  }
  addToCart(): void {
    const p = this.product(); if (!p || this.cartPending()) return;
    this.cartSuccess.set(false); this.cartMessage.set(''); this.signInRequired.set(false);
    if (!this.auth.isLoggedIn()) { this.signInRequired.set(true); this.cartMessage.set('Sign in to add items to your cart.'); return; }
    const qty = this.quantity();
    if (qty < 1 || qty > this.maximum() || !Number.isInteger(qty)) { this.cartMessage.set('This quantity is not available.'); return; }
    this.cartPending.set(true);
    this.http.post(`${this.base}/me/cart/items`, {product_id: Number(p.id), quantity: qty}).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { if (this.product() !== p) return; this.cartPending.set(false); this.cartSuccess.set(true); this.cartMessage.set(`Added ${qty} ${qty === 1 ? 'item' : 'items'} to your cart.`); },
      error: (e: HttpErrorResponse) => { if (this.product() !== p) return; this.cartPending.set(false); this.signInRequired.set(e.status === 401);
        this.cartMessage.set(e.status === 401 ? 'Sign in to add items to your cart.' : e.status === 409 ? 'This quantity is unavailable. Check your cart and current stock.' : e.status === 0 ? 'Connection lost. Check your cart before trying again.' : 'Could not add this item. Check your cart before retrying.'); }
    });
  }
}
