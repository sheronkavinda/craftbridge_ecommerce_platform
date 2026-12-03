import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { environment } from '../../../../environments/environment';
import { Header } from '../../../shared/components/header/header';
import { PublicShop } from '../services/storefront-api';

interface ArtisanShop extends PublicShop {
  product_count: number;
  cover_image_url: string | null;
}
interface ArtisanCard extends ArtisanShop {
  image: string | null;
}

@Component({
  selector: 'app-artisans',
  standalone: true,
  imports: [Header, RouterLink],
  templateUrl: './artisans.html',
  styleUrl: './artisans.scss',
})
export class Artisans implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly baseUrl = environment.apiBaseUrl.replace(/\/+$/, '');
  private readonly mediaOrigin = new URL(this.baseUrl, inject(DOCUMENT).baseURI).origin;
  readonly shops = signal<ArtisanCard[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly search = signal('');
  readonly skeletons = [1, 2, 3];
  readonly filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    return this.shops().filter(s => !q || `${s.name} ${s.description} ${s.country_code}`.toLowerCase().includes(q));
  });

  ngOnInit(): void { this.loadShops(); }

  loadShops(): void {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set('');
    this.http.get<{ items: ArtisanShop[]; total: number }>(`${this.baseUrl}/shops`)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: response => {
          this.shops.set(response.items.map(shop => ({ ...shop,
            image: this.mediaUrl(shop.banner_image_url) ?? this.mediaUrl(shop.profile_image_url) ?? this.mediaUrl(shop.cover_image_url),
          })));
          this.loading.set(false);
        },
        error: () => {
          this.error.set('Could not load the artisan directory. Please try again.');
          this.loading.set(false);
        },
      });
  }

  onImageError(shop: ArtisanCard): void {
    const options = [shop.banner_image_url, shop.profile_image_url, shop.cover_image_url]
      .map(path => this.mediaUrl(path)).filter((url): url is string => url !== null);
    const unique = [...new Set(options)];
    const next = unique[unique.indexOf(shop.image ?? '') + 1] ?? null;
    this.shops.update(items => items.map(s => s.id === shop.id ? { ...s, image: next } : s));
  }

  private mediaUrl(path: string | null): string | null {
    if (!path?.trim()) return null;
    try {
      const url = new URL(path, this.mediaOrigin);
      return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
    } catch { return null; }
  }
}
