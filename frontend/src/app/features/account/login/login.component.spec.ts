import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { CartCountService } from '../../../core/cart/cart-count.service';
import { AuthResponse } from '../../../core/auth/auth.models';
import { LoginComponent } from './login.component';

describe('LoginComponent', () => {
  let fixture: ComponentFixture<LoginComponent>;
  let auth: jasmine.SpyObj<AuthService>;
  let returnUrl: string | null;

  beforeEach(async () => {
    returnUrl = null;
    auth = jasmine.createSpyObj<AuthService>('AuthService', ['login', 'isLoggedIn']);
    auth.isLoggedIn.and.returnValue(false);
    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: CartCountService, useValue: { count: signal<number | null>(null), refresh: () => {} } },
        { provide: ActivatedRoute, useValue: {
          snapshot: { queryParamMap: { get: (key: string) => key === 'returnUrl' ? returnUrl : null } },
        } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();
  });

  it('explains invalid fields instead of silently ignoring submission', () => {
    fixture.componentInstance.submit();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Enter your email address');
    expect(fixture.nativeElement.textContent).toContain('Enter your password');
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('resumes the internal PayHere result with cancel query parameters after login', () => {
    returnUrl = '/payments/result?attempt=att-1&status=cancel';
    auth.login.and.returnValue(of({} as AuthResponse));
    const router = TestBed.inject(Router);
    spyOn(router, 'navigateByUrl').and.resolveTo(true);
    fixture.componentInstance.form.setValue({ email: 'buyer@example.test', password: 'password' });

    fixture.componentInstance.submit();

    expect(router.navigateByUrl).toHaveBeenCalledWith(returnUrl);
  });

  it('rejects external return URLs and preserves normal login navigation', () => {
    returnUrl = 'https://attacker.example/payments/result';
    auth.login.and.returnValue(of({} as AuthResponse));
    const router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);
    spyOn(router, 'navigateByUrl').and.resolveTo(true);
    fixture.componentInstance.form.setValue({ email: 'buyer@example.test', password: 'password' });

    fixture.componentInstance.submit();

    expect(router.navigate).toHaveBeenCalledWith(['/']);
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });
});
