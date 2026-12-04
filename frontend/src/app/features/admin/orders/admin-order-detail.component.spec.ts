import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { AdminOrderDetail } from '../admin.models';
import { AdminService } from '../admin.service';
import { AdminOrderDetailComponent } from './admin-order-detail.component';

describe('AdminOrderDetailComponent', () => {
  let fixture: ComponentFixture<AdminOrderDetailComponent>;
  let api: jasmine.SpyObj<AdminService>;
  const detail: AdminOrderDetail = {
    id: 42, status: 'processing', payment_status: 'paid', subtotal_cents: 3000,
    shipping_total_cents: 0, grand_total_cents: 3000, currency: 'USD', created_at: '2026-12-01T10:00:00Z',
    seller_orders: [
      { id: 1, shop_id: 11, shop_name: 'Seller One', status: 'shipped', subtotal_cents: 1500, shipping_cents: 0,
        shipment_status: 'shipped', carrier: 'Carrier', tracking_reference: 'TRACK-123',
        items: [{ id: 1, product_id: 7, title: 'Historical bowl', unit_price_cents: 1500, quantity: 1, line_total_cents: 1500 }] },
      { id: 2, shop_id: 12, shop_name: 'Seller Two', status: 'processing', subtotal_cents: 1500, shipping_cents: 0,
        shipment_status: null, carrier: null, tracking_reference: null, items: [] },
    ],
    payment: { provider_reference: 'PAY-123', captured_amount_cents: 3000, completed_refund_total_cents: 500,
      net_captured_cents: 2500, remaining_refundable_cents: 2300,
      refunds: [{ id: 'r1', amount_cents: 500, status: 'COMPLETED', reason: 'LATE_DELIVERY', date: '2026-12-02T10:00:00Z' }] },
  };

  beforeEach(async () => {
    api = jasmine.createSpyObj<AdminService>('AdminService', ['getOrderDetail']);
    api.getOrderDetail.and.returnValue(of(detail));
    await TestBed.configureTestingModule({ imports: [AdminOrderDetailComponent], providers: [
      provideRouter([]), { provide: AdminService, useValue: api },
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: '42' }), queryParams: { status: 'processing', offset: 20 } } } },
    ] }).compileComponents();
    fixture = TestBed.createComponent(AdminOrderDetailComponent);
  });

  it('renders multi-seller snapshots, shipment and refund summary with a return link', () => {
    fixture.detectChanges();
    const view = fixture.nativeElement as HTMLElement;
    expect(view.textContent).toContain('Historical bowl');
    expect(view.textContent).toContain('Seller Two');
    expect(view.textContent).toContain('TRACK-123');
    expect(view.textContent).toContain('$25.00 USD');
    expect(view.textContent).toContain('Late delivery');
    expect(view.querySelector('header[aria-label="Order overview"] h1')?.textContent).toContain('Order #42');
    expect(view.querySelector('header[aria-label="Order overview"]')?.textContent).toContain('Order total');
    const totalCard = view.querySelector('header[aria-label="Order overview"] .text-terracotta')?.parentElement;
    expect(totalCard?.textContent?.match(/USD/g)?.length).toBe(1);
    expect(view.querySelector('header[aria-label="Order overview"]')?.textContent).toContain('Processing');
    expect(view.querySelector('header[aria-label="Order overview"]')?.textContent).toContain('Paid');
    expect(view.querySelector('div.lg\\:grid-cols-3')).not.toBeNull();
    const sellerTable = view.querySelector('section[aria-label="Seller suborders"] table');
    expect(sellerTable?.querySelectorAll('thead th').length).toBe(4);
    expect(sellerTable?.textContent).toContain('Unit price');
    const refundTable = view.querySelector('section[aria-label="Payment and refunds"] table');
    expect(refundTable?.querySelectorAll('thead th').length).toBe(4);
    expect(refundTable?.classList.contains('table-fixed')).toBeTrue();
    expect(refundTable?.querySelector('[title="LATE_DELIVERY"]')?.textContent).toContain('Late delivery');
    expect(view.textContent).toContain('View Admin Refunds');
    expect(view.querySelector('a[href^="/admin/orders?"]')?.getAttribute('href')).toContain('offset=20');
    expect(view.textContent).not.toContain('Private Street');
  });

  it('fits refund columns in a desktop sidebar and wraps long reasons', () => {
    const longReason = 'LATE_DELIVERY_WITH_EXTENDED_EXPLANATION';
    api.getOrderDetail.and.returnValue(of({ ...detail, payment: { ...detail.payment,
      refunds: [{ ...detail.payment.refunds[0], reason: longReason }] } }));
    fixture.detectChanges();
    const panel = (fixture.nativeElement as HTMLElement).querySelector('section[aria-label="Payment and refunds"]') as HTMLElement;
    const scroller = panel.querySelector('.overflow-x-auto') as HTMLElement;
    const reason = scroller.querySelector(`td[title="${longReason}"]`) as HTMLElement;
    panel.style.width = '370px';
    expect(reason.classList.contains('break-words')).toBeTrue();
    expect(scroller.scrollWidth).toBeLessThanOrEqual(scroller.clientWidth + 1);
    panel.style.width = '260px';
    expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
  });

  it('shows missing order and request error states', () => {
    api.getOrderDetail.and.returnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Order not found');
    api.getOrderDetail.and.returnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    fixture.componentInstance.load(); fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Could not load order details');
  });

  it('keeps the loading state while the request is pending', () => {
    const pending = new Subject<AdminOrderDetail>();
    api.getOrderDetail.and.returnValue(pending.asObservable());
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="status"]')?.textContent).toContain('Loading order details');
    pending.next(detail);
    pending.complete();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Seller One');
  });

  it('shows empty payment, refund and shipment states', () => {
    api.getOrderDetail.and.returnValue(of({ ...detail, payment_status: 'pending',
      seller_orders: [{ ...detail.seller_orders[0], shipment_status: null, carrier: null, tracking_reference: null }],
      payment: { provider_reference: null, captured_amount_cents: 0, completed_refund_total_cents: 0,
        net_captured_cents: 0, remaining_refundable_cents: 0, refunds: [] } }));
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('No shipment yet');
    expect(text).toContain('No successful payment recorded');
    expect(text).toContain('No refund requests');
    expect(text).toContain('$0.00 USD');
  });
});
