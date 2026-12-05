import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { BuyerPayment } from '../payments.models';
import { PaymentsApiService } from '../payments-api.service';
import { PaymentsShellComponent } from '../shared/payments-shell/payments-shell.component';
import { TestPaymentComponent } from './test-payment.component';

describe('TestPaymentComponent', () => {
  const pending: BuyerPayment = {
    id: 'att-test', order_id: '42', order_number: 'CB-42', status: 'PENDING',
    amount_cents: 12345, amount: '123.45', currency: 'USD', provider: 'local_mock',
    created_at: '2026-01-01T00:00:00Z',
  };
  let api: jasmine.SpyObj<PaymentsApiService>;
  let router: Router;

  function create(payment: BuyerPayment = pending) {
    api.getPayment.and.returnValue(of(payment));
    const fixture = TestBed.createComponent(TestPaymentComponent);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    api = jasmine.createSpyObj<PaymentsApiService>('PaymentsApiService', ['getPayment', 'resolveMockPayment']);
    TestBed.configureTestingModule({
      imports: [TestPaymentComponent],
      providers: [
        provideRouter([]),
        { provide: PaymentsApiService, useValue: api },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ attemptId: 'att-test' }) } } },
      ],
    });
    TestBed.overrideComponent(PaymentsShellComponent, { set: { template: '<ng-content />', imports: [] } });
    router = TestBed.inject(Router);
  });

  it('shows stored amount and resolves success only after a button press', () => {
    const nav = spyOn(router, 'navigate').and.resolveTo(true);
    api.resolveMockPayment.and.returnValue(of({ ...pending, status: 'SUCCESS' }));
    const fixture = create();
    expect(fixture.nativeElement.textContent).toContain('Test Payment');
    expect(fixture.nativeElement.textContent).toContain('$123.45');
    expect(api.resolveMockPayment).not.toHaveBeenCalled();
    (fixture.nativeElement.querySelector('button.primary') as HTMLButtonElement).click();
    expect(api.resolveMockPayment).toHaveBeenCalledOnceWith('att-test', 'success');
    expect(nav).toHaveBeenCalledWith(['/payments/result'], { queryParams: { attempt: 'att-test' } });
  });

  it('resolves failure through the buyer endpoint', () => {
    spyOn(router, 'navigate').and.resolveTo(true);
    api.resolveMockPayment.and.returnValue(of({ ...pending, status: 'FAILED' }));
    const fixture = create();
    (fixture.nativeElement.querySelector('button.secondary') as HTMLButtonElement).click();
    expect(api.resolveMockPayment).toHaveBeenCalledOnceWith('att-test', 'failure');
  });

  it('does not offer mock actions for PayHere attempts or completed attempts', () => {
    const payhere = create({ ...pending, provider: 'payhere_sandbox' });
    expect(payhere.nativeElement.querySelector('button')).toBeNull();
    payhere.destroy();
    const complete = create({ ...pending, status: 'SUCCESS' });
    expect(complete.nativeElement.querySelector('button')).toBeNull();
  });

  it('shows a recoverable error when resolution fails', () => {
    api.resolveMockPayment.and.returnValue(throwError(() => new Error('conflict')));
    const fixture = create();
    (fixture.nativeElement.querySelector('button.primary') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('Could not resolve');
  });
});
