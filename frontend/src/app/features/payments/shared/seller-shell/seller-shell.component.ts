import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter } from 'rxjs';
import { AccountApiService } from '../../../account/account-api.service';
import { buildInitials } from '../payment-labels';

export type SellerNavItemId =
  | 'dashboard'
  | 'products'
  | 'orders'
  | 'earnings'
  | 'messages'
  | 'reviews'
  | 'shop-settings'
  | 'account-settings';

interface SellerNavItem {
  id: SellerNavItemId;
  label: string;
  route: string | null;
  fragment?: string;
}

@Component({
  selector: 'app-seller-shell',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './seller-shell.component.html',
  styleUrl: './seller-shell.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SellerShellComponent implements OnInit {
  private readonly accountApi = inject(AccountApiService);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);

  readonly activeItem = input<SellerNavItemId>('earnings');
  readonly mobileMenuOpen = signal(false);
  readonly notice = signal('');
  private readonly currentUrl = signal(this.router.url);
  readonly activeNavItem = computed<SellerNavItemId>(() => {
    const url = this.currentUrl();
    if (url.split(/[?#]/)[0] === '/seller/dashboard') {
      const fragment = this.router.parseUrl(url).fragment;
      if (fragment === 'catalog-title') return 'products';
      if (fragment === 'shop-settings') return 'shop-settings';
      return 'dashboard';
    }
    return this.activeItem();
  });

  readonly sellerName = signal(this.readStoredUserName() || 'Seller');
  readonly sellerEmail = signal('');
  readonly initials = computed(() => buildInitials(this.sellerName()));

  readonly navItems: readonly SellerNavItem[] = [
    { id: 'dashboard', label: 'Dashboard', route: '/seller/dashboard' },
    { id: 'products', label: 'My Products', route: '/seller/dashboard', fragment: 'catalog-title' },
    { id: 'orders', label: 'Orders', route: '/seller/orders' },
    { id: 'earnings', label: 'Earnings', route: '/payments/seller-earnings' },
    { id: 'messages', label: 'Messages', route: null },
    { id: 'reviews', label: 'Reviews', route: null },
    { id: 'shop-settings', label: 'Shop Settings', route: '/seller/dashboard', fragment: 'shop-settings' },
    { id: 'account-settings', label: 'Account Settings', route: '/account/profile' },
  ];

  constructor() {
    this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe(() => this.currentUrl.set(this.router.url));
  }

  ngOnInit(): void {
    this.accountApi.me().subscribe({
      next: (user) => {
        const name = user.name?.trim();
        if (name) this.sellerName.set(name);
        const email = user.email?.trim();
        if (email) this.sellerEmail.set(email);
      },
      error: () => {
        // Keep localStorage user_name fallback when profile lookup fails.
      },
    });
  }

  onNavClick(item: SellerNavItem): void {
    this.notice.set('');
    this.mobileMenuOpen.set(false);
    if (this.router.url.split(/[?#]/)[0] !== '/seller/dashboard') return;
    if (item.id === 'dashboard') {
      this.document.defaultView?.scrollTo({ top: 0 });
    } else if (item.fragment) {
      const target = this.document.getElementById(item.fragment);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'start' });
    }
  }

  showComingSoon(item: SellerNavItem): void {
    this.notice.set(item.label + ' coming soon');
    this.mobileMenuOpen.set(false);
  }

  toggleMobileMenu(): void {
    this.mobileMenuOpen.update((open) => !open);
  }

  private readStoredUserName(): string {
    if (typeof localStorage === 'undefined') return '';
    return (localStorage.getItem('user_name') ?? '').trim();
  }
}
