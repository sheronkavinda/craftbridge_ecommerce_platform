import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { RefundRecord } from '../admin.models';
import { AdminService } from '../admin.service';
import { RefundsComponent } from './refunds.component';

describe('RefundsComponent', () => {
  let component: RefundsComponent;
  let fixture: ComponentFixture<RefundsComponent>;
  let adminServiceSpy: jasmine.SpyObj<AdminService>;

  const mockRefunds: RefundRecord[] = [
    {
      id: 'refund-001',
      order_id: 'order-001',
      amount: 25.0,
      currency: 'USD',
      status: 'PENDING',
      reason: 'Item arrived damaged',
      created_at: '2026-11-08T10:00:00Z',
    },
    {
      id: 'refund-002',
      order_id: 'order-002',
      amount: 14.0,
      currency: 'USD',
      status: 'PENDING',
      reason: 'Wrong size delivered',
      created_at: '2026-11-09T10:00:00Z',
    },
    {
      id: 'refund-003',
      order_id: 'order-003',
      amount: 5.0,
      currency: 'USD',
      status: 'APPROVED',
      reason: 'Late delivery compensation',
      created_at: '2026-11-07T10:00:00Z',
      reviewed_at: '2026-11-08T12:00:00Z',
    },
    {
      id: 'refund-004',
      order_id: 'order-004',
      amount: 10.0,
      currency: 'USD',
      status: 'COMPLETED',
      reason: 'Missing parts',
      created_at: '2026-11-06T10:00:00Z',
      reviewed_at: '2026-11-07T12:00:00Z',
    },
  ];

  beforeEach(async () => {
    adminServiceSpy = jasmine.createSpyObj<AdminService>('AdminService', [
      'listRefunds',
      'approveRefund',
      'updateRefundStatus',
    ]);
    adminServiceSpy.listRefunds.and.returnValue(of(mockRefunds));
    adminServiceSpy.approveRefund.and.returnValue(
      of({
        ...mockRefunds[0],
        status: 'COMPLETED',
        reviewed_at: '2026-12-02T10:00:00Z',
      }),
    );
    adminServiceSpy.updateRefundStatus.and.returnValue(
      of({
        ...mockRefunds[0],
        status: 'REJECTED',
        reason: 'Return window expired',
      }),
    );

    await TestBed.configureTestingModule({
      imports: [RefundsComponent],
      providers: [{ provide: AdminService, useValue: adminServiceSpy }],
    }).compileComponents();

    fixture = TestBed.createComponent(RefundsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should render pending refunds by default and compute pending summary in USD', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const rows = compiled.querySelectorAll('tbody tr');
    expect(rows.length).toBe(2);
    expect(component.pendingSummary()).toEqual({ count: 2, totalAmount: 39 });
    expect(compiled.textContent).toContain('$39.00 USD');
  });

  it('should approve pending refund via POST /approve and mark it COMPLETED', () => {
    component.openApproveDialog(mockRefunds[0]);
    fixture.detectChanges();

    component.confirmApprove();
    expect(adminServiceSpy.approveRefund).toHaveBeenCalledWith('refund-001');
    expect(component.pendingApproveTarget()).toBeNull();
    expect(component.successMessage()).toContain('COMPLETED');
  });

  it('should show backend error in dialog and reload list when approve fails', () => {
    adminServiceSpy.approveRefund.and.returnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 503,
            error: { error: 'refund payment provider not configured' },
          }),
      ),
    );

    component.openApproveDialog(mockRefunds[0]);
    component.confirmApprove();
    fixture.detectChanges();

    expect(component.dialogError()).toBe('refund payment provider not configured');
    expect(adminServiceSpy.listRefunds).toHaveBeenCalledTimes(2);
  });

  it('should offer Retry refund for APPROVED refunds and hide actions for COMPLETED refunds', () => {
    component.selectTab('APPROVED');
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.textContent).toContain('Retry refund');
    expect(compiled.textContent).toContain('COMPLETED');
  });

  it('should display the empty state when a tab has no refunds', () => {
    component.selectTab('REJECTED');
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.textContent).toContain('No rejected refunds');
  });

  it('should open the reject dialog and require a reason before submitting', () => {
    component.openRejectDialog(mockRefunds[0]);
    fixture.detectChanges();

    const dialog = (fixture.nativeElement as HTMLElement).querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain('Reject refund refund-001?');
    expect(component.rejectForm.invalid).toBeTrue();

    component.rejectForm.controls.reason.setValue('Return window expired');
    expect(component.rejectForm.valid).toBeTrue();

    component.confirmReject();
    expect(adminServiceSpy.updateRefundStatus).toHaveBeenCalledWith('refund-001', {
      status: 'REJECTED',
      reason: 'Return window expired',
    });
  });
});
