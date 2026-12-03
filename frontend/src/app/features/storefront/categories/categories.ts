import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { EMPTY, catchError, expand, forkJoin, map, of, reduce, switchMap } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { Header } from '../../../shared/components/header/header';
import { PublicCatalogProduct, PublicProductPage, StorefrontApi } from '../services/storefront-api';

interface CatalogCategory {
  id: number;
  name: string;
  slug: string;
  description: string;
  is_active: boolean;
}
interface CategoryCard extends CatalogCategory {
  image: string | null;
  count: number;
}
const CATEGORY_IMAGES: Readonly<Record<string, string>> = {
  jewelry: '/images/category-jewelry.jpg',
  'home-decor': '/images/category-home-decor.jpg',
  textiles: '/images/category-textiles.jpg',
  art: '/images/category-art.jpg',
  gifts: '/images/category-gifts.jpg',
};

@Component({
  selector: 'app-categories',
  standalone: true,
  imports: [Header, RouterLink],
  templateUrl: './categories.html',
  styleUrl: './categories.scss',
})
export class Categories implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly api = inject(StorefrontApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly baseUrl = environment.apiBaseUrl.replace(/\/+$/, '');
  private readonly mediaOrigin = new URL(this.baseUrl, inject(DOCUMENT).baseURI).origin;
  readonly categories = signal<CategoryCard[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly skeletons = [1, 2, 3, 4, 5, 6];

  ngOnInit(): void { this.loadCategories(); }

  loadCategories(): void {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set('');
    const getPage = (page: number) => this.http.get<PublicProductPage>(`${this.baseUrl}/products`, {
      params: { page, page_size: 50 },
    });
    const products = getPage(1).pipe(
      expand((page, index) => page.items.length > 0 && page.page_size > 0 &&
        page.page === index + 1 && page.page * page.page_size < page.total
        ? getPage(page.page + 1) : EMPTY),
      reduce((all, page) => all.concat(page.items), [] as PublicCatalogProduct[]),
      map(items => [...new Map(items.filter(p => p.status === 'published').map(p => [p.id, p])).values()]),
    );
    const categories = this.http.get<{ items: CatalogCategory[] }>(`${this.baseUrl}/categories`);
    forkJoin({ products, categories }).pipe(
      switchMap(result => {
        const active = result.categories.items.filter(c => c.is_active).sort((a, b) => a.id - b.id);
        if (!active.length) return of([] as CategoryCard[]);
        return forkJoin(active.map(category => {
          const matching = result.products.filter(p => p.category_id === category.id);
          const card: CategoryCard = { ...category, count: matching.length, image: CATEGORY_IMAGES[category.slug] ?? null };
          const sample = matching.find(p => p.available_qty > 0) ?? matching[0];
          if (card.image || !sample) return of(card);
          return this.api.getProductImages(sample.id).pipe(
            map(({ items }): CategoryCard => {
              const [cover] = [...items].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
              return { ...card, image: cover?.image_url ? new URL(cover.image_url, this.mediaOrigin).href : null };
            }),
            catchError(() => of(card)),
          );
        }));
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: cards => { this.categories.set(cards); this.loading.set(false); },
      error: () => { this.error.set('Could not load the collections. Please try again.'); this.loading.set(false); },
    });
  }

  onImageError(id: number): void {
    this.categories.update(items => items.map(c => c.id === id ? { ...c, image: null } : c));
  }
}
