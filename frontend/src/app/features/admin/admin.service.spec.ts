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

  it('loads pending product moderation and posts a rejection reason', () => {
    service.listPendingProducts(20, 40).subscribe((page) => expect(page.total).toBe(1));
    const list = httpMock.expectOne((request) => request.url === `${baseUrl}/admin/products/pending`);
    expect(list.request.params.get('limit')).toBe('20');
    expect(list.request.params.get('offset')).toBe('40');
    list.flush({ data: { items: [], total: 1, limit: 20, offset: 40 } });
    service.decideProduct(7, 'reject', 'Poor quality photos').subscribe((product) => expect(product.id).toBe(7));
    const decision = httpMock.expectOne(`${baseUrl}/admin/products/7/decision`);
    expect(decision.request.method).toBe('POST');
    expect(decision.request.body).toEqual({ decision: 'reject', reason: 'Poor quality photos' });
    decision.flush({ data: { id: 7 } });
  });

  it('sends validated Admin Orders filter and pagination parameters', () => {
    service.listOrders('processing', 'paid', 20, 40).subscribe((page) => {
      expect(page.total).toBe(1);
      expect(page.items[0].seller_order_count).toBe(2);
    });
    const req = httpMock.expectOne((request) => request.url === `${baseUrl}/admin/orders`);
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('status')).toBe('processing');
    expect(req.request.params.get('payment_status')).toBe('paid');
    expect(req.request.params.get('limit')).toBe('20');
    expect(req.request.params.get('offset')).toBe('40');
    req.flush({ data: { items: [{ id: 42, status: 'processing', payment_status: 'paid', grand_total_cents: 3000, currency: 'USD', created_at: '2026-12-01T10:00:00Z', seller_order_count: 2 }], total: 1, limit: 20, offset: 40 } });
  });

  it('loads a single admin order detail without query filters', () => {
    service.getOrderDetail(42).subscribe((detail) => expect(detail.id).toBe(42));
    const req = httpMock.expectOne(`${baseUrl}/admin/orders/42`);
    expect(req.request.method).toBe('GET');
    req.flush({ data: { id: 42 } });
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
