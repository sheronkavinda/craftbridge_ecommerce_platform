import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../../core/auth/auth.service';
import { finalize } from 'rxjs';
import { Header } from '../../../../shared/components/header/header';
import { AccountApiService } from '../../../account/account-api.service';
import { buildInitials } from '../payment-labels';

export type AccountNavItemId =
  | 'orders'
  | 'payments'
  | 'refunds'
  | 'returns'
  | 'addresses'
  | 'notifications'
  | 'settings';

interface AccountNavItem {
  id: AccountNavItemId;
  label: string;
  /** Null means the feature is not available yet. */
  route: string | null;
  icon: 'box' | 'card' | 'refresh' | 'pin' | 'bell' | 'user';
}

@Component({
  selector: 'app-account-shell',
  standalone: true,
  imports: [RouterLink, NgTemplateOutlet, Header],
  templateUrl: './account-shell.component.html',
  styleUrl: './account-shell.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountShellComponent implements OnInit {
  private readonly accountApi = inject(AccountApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly signingOut = signal(false);

  readonly activeItem = input<AccountNavItemId | null>(null);
  readonly showShippingInfo = input<boolean>(false);

  readonly userName = signal<string>(this.readStoredUserName() || 'My Account');
  readonly userEmail = signal<string>('');
  readonly initials = computed(() => buildInitials(this.userName()));

  ngOnInit(): void {
    this.accountApi.me().subscribe({
      next: (user) => {
        const name = user.name?.trim();
        if (name) {
          this.userName.set(name);
        }
        const email = user.email?.trim();
        if (email) {
          this.userEmail.set(email);
        }
      },
      error: () => {
        // Keep localStorage user_name fallback when profile lookup fails.
      },
    });
  }

  private readStoredUserName(): string {
    if (typeof localStorage === 'undefined') {
      return '';
    }
    return (localStorage.getItem('user_name') ?? '').trim();
  }

  readonly navItems: AccountNavItem[] = [
    { id: 'orders', label: 'Orders', route: '/orders', icon: 'box' },
    { id: 'payments', label: 'Payments', route: '/payments/history', icon: 'card' },
    { id: 'refunds', label: 'Returns & Refunds', route: '/payments/refunds', icon: 'refresh' },
    // Notifications has no route yet.
    { id: 'addresses', label: 'Addresses', route: '/account/addresses', icon: 'pin' },
    { id: 'notifications', label: 'Notifications', route: null, icon: 'bell' },
    { id: 'settings', label: 'Account Settings', route: '/account/profile', icon: 'user' },
  ];

  signOut(): void {
    if (this.signingOut()) return;
    this.signingOut.set(true);
    this.auth.logout().pipe(finalize(() => this.signingOut.set(false))).subscribe({
      next: () => { void this.router.navigate(['/login']); },
      error: () => { void this.router.navigate(['/login']); },
    });
  }

  isActive(id: AccountNavItemId): boolean {
    const active = this.activeItem();
    if (id === 'refunds' && (active === 'refunds' || active === 'returns')) {
      return true;
    }
    return active === id;
  }
}
