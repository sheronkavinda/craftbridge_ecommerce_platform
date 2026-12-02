import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { AdminService } from './admin.service';

describe('AdminService', () => {
  let service: AdminService;
  let httpMock: HttpTestingController;
  const baseUrl = environment.apiBaseUrl;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(AdminService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('approves a refund via POST /admin/refunds/:id/approve and maps RefundRecord', () => {
    service.approveRefund('ref-100').subscribe((refund) => {
      expect(refund.id).toBe('ref-100');
      expect(refund.status).toBe('COMPLETED');
      expect(refund.amount).toBe(25);
      expect(refund.amount_cents).toBe(2500);
      expect(refund.currency).toBe('USD');
      expect(refund.reviewed_at).toBe('2026-12-02T10:00:00Z');
    });

    const req = httpMock.expectOne(`${baseUrl}/admin/refunds/ref-100/approve`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({});
    req.flush({
      data: {
        id: 'ref-100',
        order_id: '42',
        amount: 25,
        amount_cents: 2500,
        currency: 'USD',
        status: 'COMPLETED',
        reason: 'ARRIVED_DAMAGED',
        created_at: '2026-12-01T10:00:00Z',
        decided_at: '2026-12-02T10:00:00Z',
      },
    });
  });

  it('rejects a refund via PATCH /admin/refunds/:id/status', () => {
    service
      .updateRefundStatus('ref-100', { status: 'REJECTED', reason: 'Outside return window' })
      .subscribe((refund) => {
        expect(refund.status).toBe('REJECTED');
      });

    const req = httpMock.expectOne(`${baseUrl}/admin/refunds/ref-100/status`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ status: 'REJECTED', reason: 'Outside return window' });
    req.flush({
      data: {
        id: 'ref-100',
        order_id: '42',
        amount: 25,
        status: 'REJECTED',
        reason: 'Outside return window',
        created_at: '2026-12-01T10:00:00Z',
      },
    });
  });
});
