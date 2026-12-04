import { Component, OnInit, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, IsActiveMatchOptions } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { CartCountService } from '../../../core/cart/cart-count.service';
import { AuthService } from '../../../core/auth/auth.service';

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, FormsModule],
  templateUrl: './header.html',
  styleUrl: './header.scss',
})
export class Header implements OnInit {
  private readonly cartCounter = inject(CartCountService);
  readonly cartCount = this.cartCounter.count;
  ngOnInit(): void { this.cartCounter.refresh(); }
  readonly auth = inject(AuthService);
  readonly menuOpen = signal(false);

  searchQuery = '';
  readonly pageMatch: IsActiveMatchOptions = { paths: 'exact', queryParams: 'ignored', matrixParams: 'ignored', fragment: 'ignored' };
  readonly sectionMatch: IsActiveMatchOptions = { ...this.pageMatch, fragment: 'exact' };

  isArtisanPage(): boolean {
    return this.router.isActive('/artisans', { ...this.pageMatch, paths: 'subset' }) ||
      this.router.isActive(this.router.createUrlTree(['/'], { fragment: 'makers' }), this.sectionMatch);
  }

  constructor(private router: Router) {}

  searchProducts(): void {
    const query = this.searchQuery.trim();

    if (query) {
      this.menuOpen.set(false);

      this.router.navigate(['/shop'], {
        queryParams: { search: query },
      });
    }
  }

  toggleMenu(): void {
    this.menuOpen.update((open) => !open);
  }

  closeMenu(): void {
    this.menuOpen.set(false);
  }
}
