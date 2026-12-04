import { TestBed } from '@angular/core/testing';
import { Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { authGuard } from './auth.guard';

describe('authGuard payment return', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { isLoggedIn: () => false } },
      ],
    });
  });

  it('carries the internal result and its query string to login', () => {
    const router = TestBed.inject(Router);
    const result = TestBed.runInInjectionContext(() =>
      authGuard({} as never, { url: '/payments/result?attempt=att-1&status=cancel' } as RouterStateSnapshot),
    ) as UrlTree;
    expect(router.serializeUrl(result)).toBe(
      '/login?returnUrl=%2Fpayments%2Fresult%3Fattempt%3Datt-1%26status%3Dcancel',
    );
  });

  it('does not carry an external return URL', () => {
    const router = TestBed.inject(Router);
    const result = TestBed.runInInjectionContext(() =>
      authGuard({} as never, { url: '//attacker.example' } as RouterStateSnapshot),
    ) as UrlTree;
    expect(router.serializeUrl(result)).toBe('/login');
  });
});
