import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { provideRouter } from '@angular/router';
import { AdminOrderPage } from '../admin.models';
import { AdminService } from '../admin.service';
import { AdminOrdersComponent } from './admin-orders.component';

describe('AdminOrdersComponent', () => {
  let fixture: ComponentFixture<AdminOrdersComponent>;
  let component: AdminOrdersComponent;
  let adminService: jasmine.SpyObj<AdminService>;
  const page: AdminOrderPage = {
    items: [
      { id: 42, status: 'processing', payment_status: 'paid', grand_total_cents: 12345, currency: 'USD', created_at: '2026-12-01T10:00:00Z', seller_order_count: 2 },
      { id: 41, status: 'pending_payment', payment_status: 'pending', grand_total_cents: 550, currency: 'LKR', created_at: '2026-12-01T09:00:00Z', seller_order_count: 1 },
    ],
    total: 21, limit: 20, offset: 0,
  };

  beforeEach(async () => {
    adminService = jasmine.createSpyObj<AdminService>('AdminService', ['listOrders']);
    adminService.listOrders.and.returnValue(of(page));
    await TestBed.configureTestingModule({
      imports: [AdminOrdersComponent],
      providers: [provideRouter([]), { provide: AdminService, useValue: adminService }],
    }).compileComponents();
    fixture = TestBed.createComponent(AdminOrdersComponent);
    component = fixture.componentInstance;
  });

  it('renders one row per parent order with row currency and no actions', () => {
    fixture.detectChanges();
    const view = fixture.nativeElement as HTMLElement;
    expect(view.querySelectorAll('tbody tr').length).toBe(2);
    expect(view.textContent).toContain('#42');
    expect(view.textContent).toContain('$123.45 USD');
    expect(view.textContent).toContain('LKR 5.50');
    expect(view.textContent).toContain('Seller suborders');
    expect(view.textContent).toContain('Page 1 of 2');
    expect(view.querySelector('tbody a')?.getAttribute('href')).toContain('/admin/orders/42');
    expect(adminService.listOrders).toHaveBeenCalledWith('', '', 20, 0);
  });

  it('paginates and resets to page one when either filter changes', () => {
    fixture.detectChanges();
    component.nextPage();
    expect(adminService.listOrders).toHaveBeenCalledWith('', '', 20, 20);
    component.setStatus('processing');
    expect(component.offset()).toBe(0);
    expect(adminService.listOrders).toHaveBeenCalledWith('processing', '', 20, 0);
    component.nextPage();
    component.setPaymentStatus('paid');
    expect(component.offset()).toBe(0);
    expect(adminService.listOrders).toHaveBeenCalledWith('processing', 'paid', 20, 0);
  });

  it('shows loading, empty, and error states', () => {
    const pending = new Subject<AdminOrderPage>();
    adminService.listOrders.and.returnValue(pending.asObservable());
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Loading orders');
    pending.next({ items: [], total: 0, limit: 20, offset: 0 });
    pending.complete();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No orders match these filters');
    adminService.listOrders.and.returnValue(throwError(() => new Error('network')));
    component.load();
    fixture.detectChanges();
    const view = fixture.nativeElement as HTMLElement;
    expect(view.querySelector('[role="alert"]')?.textContent).toContain('Could not load orders');
    expect(view.textContent).toContain('Retry');
  });
});
