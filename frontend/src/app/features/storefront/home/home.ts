import { DOCUMENT } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { EMPTY, Observable, catchError, expand, forkJoin, map, of, reduce, switchMap } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../../core/auth/auth.service';
import { Header } from '../../../shared/components/header/header';
import { ProductCard, StorefrontProduct } from '../../../shared/components/product-card/product-card';
import { StorefrontApi, PublicCatalogProduct, PublicProductPage } from '../services/storefront-api';
import { WishlistApi } from '../services/wishlist-api';

interface CatalogCategory {
  id: number;
  name: string;
  slug: string;
  is_active: boolean;
}
interface HomeCategory extends CatalogCategory { image: string | null; }

const CATEGORY_IMAGES: Readonly<Record<string, string>> = {
  jewelry: '/images/category-jewelry.jpg',
  'home-decor': '/images/category-home-decor.jpg',
  textiles: '/images/category-textiles.jpg',
  art: '/images/category-art.png',
  artss: '/images/category-art.png',
  gifts: '/images/category-gifts.jpg',
  pottery: '/images/category-pottery.png',
  ring: '/images/category-ring.png',
};

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [RouterLink, Header, ProductCard],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly storefrontApi = inject(StorefrontApi);
  private readonly wishlistApi = inject(WishlistApi);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly baseUrl = environment.apiBaseUrl.replace(/\/+$/, '');
  private readonly mediaOrigin = new URL(this.baseUrl, inject(DOCUMENT).baseURI).origin;

  readonly categories = signal<HomeCategory[]>([]);
  private readonly cards = signal<StorefrontProduct[]>([]);
  private readonly wishlistIds = signal<Set<string>>(new Set());
  readonly featuredProducts = computed(() => this.cards().map(product => ({
    ...product, isWishlisted: this.wishlistIds().has(product.id),
  })));
  readonly loading = signal(false);
  readonly loadError = signal('');
  readonly wishlistLoading = signal(false);
  readonly wishlistReady = signal(false);
  readonly wishlistSignedIn = signal(false);
  readonly wishlistMessage = signal('');
  readonly skeletons = Array.from({ length: 8 }, (_, i) => i);

  ngOnInit(): void {
    this.loadCatalog();
    this.wishlistSignedIn.set(this.auth.isLoggedIn());
    if (this.wishlistSignedIn()) this.loadWishlist();
  }

  loadCatalog(): void {
    if (this.loading()) return;
    this.loading.set(true);
    this.loadError.set('');
    const getPage = (page: number) => this.http.get<PublicProductPage>(
      `${this.baseUrl}/products`, { params: { page, page_size: 50 } }
    );
    const products = getPage(1).pipe(
      expand((page, index) => page.items.length > 0 && page.page_size > 0 &&
        page.page === index + 1 && page.page * page.page_size < page.total
        ? getPage(page.page + 1) : EMPTY),
      reduce((all, page) => all.concat(page.items), [] as PublicCatalogProduct[])
    );
    const categories = this.http.get<{ items: CatalogCategory[] }>(`${this.baseUrl}/categories`);
    forkJoin({ products, categories }).pipe(
      switchMap(result => {
        const active = result.categories.items.filter(c => c.is_active).sort((a, b) => a.id - b.id);
        const activeIds = new Set(active.map(c => c.id));
        const eligible = [...new Map(result.products.filter(p =>
          p.status === 'published' && p.available_qty > 0 && activeIds.has(p.category_id)
        ).map(p => [p.id, p])).values()];
        const selected = this.selectProducts(eligible, active);
        const covers = selected.length ? forkJoin(selected.map(p =>
          this.storefrontApi.getProductImages(p.id).pipe(
            map(({ items }) => {
              const [cover] = [...(items ?? [])].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
              return cover?.image_url ? new URL(cover.image_url, this.mediaOrigin).href : null;
            }),
            catchError(() => of(null))
          )
        )) : of([] as (string | null)[]);
        return covers.pipe(map(images => ({ active, selected, images })));
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: ({ active, selected, images }) => {
        this.categories.set(active.map(category => ({
          ...category,
          image: CATEGORY_IMAGES[category.slug] ??
            images[selected.findIndex(p => p.category_id === category.id)] ?? null,
        })));
        this.cards.set(selected.map((p, i): StorefrontProduct => ({
          id: String(p.id), name: p.title, price: p.price_cents / 100,
          currency: p.currency, artisanName: p.shop_name, imageUrl: images[i] ?? null,
          rating: null, reviewCount: 0, isWishlisted: false,
        })));
        this.loading.set(false);
      },
      error: () => {
        this.loadError.set('We could not load the collection. Please try again.');
        this.loading.set(false);
      },
    });
  }

  private selectProducts(products: PublicCatalogProduct[], categories: CatalogCategory[]): PublicCatalogProduct[] {
    const groups = categories.map(c => products.filter(p => p.category_id === c.id));
    const selected: PublicCatalogProduct[] = [];
    // Take one from each category before adding another round.
    for (let round = 0; selected.length < 8; round++) {
      let added = false;
      for (const group of groups) {
        const product = group[round];
        if (product) { selected.push(product); added = true; }
        if (selected.length === 8) break;
      }
      if (!added) break;
    }
    return selected;
  }

  loadWishlist(): void {
    this.wishlistSignedIn.set(this.auth.isLoggedIn());
    if (!this.wishlistSignedIn() || this.wishlistLoading()) return;
    this.wishlistLoading.set(true);
    this.wishlistReady.set(false);
    this.wishlistMessage.set('');
    this.wishlistApi.getWishlist().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: response => {
        this.wishlistIds.set(new Set((response.items ?? []).map(item => String(item.productId))));
        this.wishlistReady.set(true);
        this.wishlistLoading.set(false);
      },
      error: () => {
        this.wishlistLoading.set(false);
        this.wishlistSignedIn.set(this.auth.isLoggedIn());
        this.wishlistMessage.set('Could not load your wishlist. Please try again.');
      },
    });
  }

  onWishlistClick(productId: string): void {
    this.wishlistSignedIn.set(this.auth.isLoggedIn());
    if (!this.wishlistSignedIn()) {
      this.wishlistMessage.set('Please sign in to manage your wishlist.');
      return;
    }
    if (this.wishlistLoading()) return;
    if (!this.wishlistReady()) { this.loadWishlist(); return; }
    if (!this.cards().some(p => p.id === productId)) return;
    const removing = this.wishlistIds().has(productId);
    this.wishlistLoading.set(true);
    this.wishlistMessage.set('');
    const request: Observable<unknown> = removing ? this.wishlistApi.removeFromWishlist(productId) : this.wishlistApi.addToWishlist(productId);
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.wishlistIds.update(previous => {
          const next = new Set(previous);
          if (removing) next.delete(productId); else next.add(productId);
          return next;
        });
        this.wishlistMessage.set(removing ? 'Removed from wishlist.' : 'Added to wishlist.');
        this.wishlistLoading.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.wishlistLoading.set(false);
        this.wishlistSignedIn.set(this.auth.isLoggedIn());
        this.wishlistMessage.set(err.status === 401 ? 'Please sign in to manage your wishlist.' : 'Unable to update your wishlist. Please try again.');
      },
    });
  }

  onCategoryImageError(categoryId: number): void {
    this.categories.update(items => items.map(c => c.id === categoryId ? { ...c, image: null } : c));
  }
}
