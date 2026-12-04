import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { DOCUMENT } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, from, forkJoin, map, mergeMap, of, Subscription } from 'rxjs';
import { StorefrontApi } from '../../storefront/services/storefront-api';
import { environment } from '../../../../environments/environment';
import { Header } from '../../../shared/components/header/header';
import { MoneyPipe } from '../../payments/shared/money.pipe';
import { OrdersApiError, OrdersApiService } from '../orders-api.service';
import { BuyerAddress, CartItem, CartSummary } from '../orders.models';

interface CheckoutShopGroup {
  shopId: number;
  shopName: string;
  items: CartItem[];
}

@Component({
  selector: 'app-checkout',
  standalone: true,
  imports: [Header, RouterLink, ReactiveFormsModule, MoneyPipe],
  templateUrl: './checkout.component.html',
  styleUrl: './checkout.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CheckoutComponent implements OnInit {
  private readonly ordersApi = inject(OrdersApiService);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);
  private readonly catalog = inject(StorefrontApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly mediaOrigin = new URL(environment.apiBaseUrl, inject(DOCUMENT).baseURI).origin;
  private imageRequest?: Subscription;
  readonly photos = signal<Record<number, string>>({});
  readonly addressMessage = signal('');
  readonly createdOrderId = signal<number | null>(null);

  readonly loading = signal<boolean>(true);
  readonly loadError = signal<string>('');
  readonly cart = signal<CartSummary | null>(null);
  readonly addresses = signal<BuyerAddress[]>([]);
  readonly selectedAddressId = signal<number | null>(null);
  readonly showNewAddressForm = signal<boolean>(false);
  readonly savingAddress = signal<boolean>(false);
  readonly addressError = signal<string>('');

  readonly returnPolicyAccepted = signal<boolean>(false);
  readonly customsAccepted = signal<boolean>(false);
  readonly submittingCheckout = signal<boolean>(false);
  readonly checkoutError = signal<string>('');

  private activeIdempotencyKey: string | null = null;
  private idempotencyAddressId: number | null = null;

  readonly addressForm = this.fb.nonNullable.group({
    label: ['Home'],
    full_name: ['', [Validators.required, Validators.pattern(/.*\S.*/)]],
    phone: [''],
    address_line1: ['', [Validators.required, Validators.pattern(/.*\S.*/)]],
    address_line2: [''],
    city: ['', [Validators.required, Validators.pattern(/.*\S.*/)]],
    state: ['', [Validators.required, Validators.pattern(/.*\S.*/)]],
    postal_code: ['', [Validators.required, Validators.pattern(/.*\S.*/)]],
    is_default: [false],
  });

  readonly items = computed<CartItem[]>(() => this.cart()?.items ?? []);
  readonly itemCount = computed<number>(() =>
    this.items().reduce((sum, item) => sum + item.quantity, 0),
  );
  readonly subtotalCents = computed<number>(() => this.cart()?.subtotal_cents ?? 0);
  readonly currency = computed<string>(() => this.cart()?.currency || 'USD');

  readonly shopGroups = computed<CheckoutShopGroup[]>(() => {
    const groups = new Map<number, CheckoutShopGroup>();
    for (const item of this.items()) {
      let existing = groups.get(item.shop_id);
      if (!existing) {
        existing = {
          shopId: item.shop_id,
          shopName: item.shop_name || 'Artisan Shop',
          items: [],
        };
        groups.set(item.shop_id, existing);
      }
      existing.items.push(item);
    }
    return Array.from(groups.values());
  });

  readonly selectedAddress = computed(() => this.addresses().find(a => a.id === this.selectedAddressId()) ?? null);
  readonly hasUnavailableItems = computed(() => this.items().some(i => !i.is_available || i.quantity > i.available_qty));
  readonly paymentHint = computed(() => {
    if (this.hasUnavailableItems()) return 'Some items are unavailable. Edit your cart before continuing.';
    if (this.showNewAddressForm() || this.savingAddress()) return 'Save your new address or select a saved address first.';
    if (!this.selectedAddress() || this.selectedAddress()?.country_code !== 'US') return 'Select a U.S. shipping address first.';
    if (!this.returnPolicyAccepted() || !this.customsAccepted()) return 'Confirm both acknowledgements below to continue.';
    return '';
  });

  imageFailed(id: number): void {
    this.photos.update(current => { const next = {...current}; delete next[id]; return next; });
  }

  private loadImages(items: CartItem[]): void {
    this.imageRequest?.unsubscribe();
    this.photos.set({});
    this.imageRequest = from([...new Set(items.map(i => i.product_id))]).pipe(
      mergeMap(id => this.catalog.getProductImages(id).pipe(
        map(({items}) => {
          const first = [...(items ?? [])].sort((a,b) => a.sort_order - b.sort_order || a.id - b.id)[0];
          return {id, url: first?.image_url ? new URL(first.image_url, this.mediaOrigin).href : ''};
        }), catchError(() => of({id, url: ''}))
      ), 6), takeUntilDestroyed(this.destroyRef)
    ).subscribe(({id,url}) => { if (url) this.photos.update(p => ({...p,[id]:url})); });
  }

  readonly canSubmitCheckout = computed<boolean>(
    () =>
      !this.loading() && !this.loadError() &&
      this.items().length > 0 && !this.hasUnavailableItems() &&
      this.selectedAddress()?.country_code === 'US' &&
      !this.showNewAddressForm() && !this.savingAddress() &&
      this.returnPolicyAccepted() &&
      this.customsAccepted() &&
      !this.submittingCheckout() && this.createdOrderId() === null,
  );

  ngOnInit(): void {
    this.loadCheckoutData();
  }

  loadCheckoutData(): void {
    this.loading.set(true);
    this.loadError.set('');
    this.addressMessage.set('');

    forkJoin({
      cart: this.ordersApi.getCart(),
      addresses: this.ordersApi.listAddresses(),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ cart, addresses }) => {
        if (!cart.items || cart.items.length === 0) {
          this.loading.set(false);
          void this.router.navigate(['/cart']);
          return;
        }
        this.cart.set(cart);
        this.loadImages(cart.items);
        this.addresses.set(addresses);

        const defaultAddr =
          addresses.find(a => a.is_default && a.country_code === 'US') ?? addresses.find(a => a.country_code === 'US') ?? null;
        this.selectedAddressId.set(defaultAddr ? defaultAddr.id : null);
        this.showNewAddressForm.set(!defaultAddr);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.loadError.set(
          err instanceof OrdersApiError
            ? err.message
            : 'Could not load checkout details. Please try again.',
        );
      },
    });
  }

  selectAddress(addressId: number): void {
    if (this.submittingCheckout() || this.createdOrderId() !== null || !this.addresses().some(a => a.id === addressId && a.country_code === 'US')) return;
    if (this.idempotencyAddressId !== addressId) {
      this.activeIdempotencyKey = null;
      this.idempotencyAddressId = null;
    }
    this.selectedAddressId.set(addressId);
    this.showNewAddressForm.set(false);
    this.checkoutError.set('');
  }

  toggleNewAddressForm(): void {
    if (this.savingAddress() || this.submittingCheckout() || this.createdOrderId() !== null) return;
    this.showNewAddressForm.update((open) => !open);
    this.addressMessage.set('');
    this.addressError.set('');
  }

  saveNewAddress(): void {
    if (this.addressForm.invalid || this.savingAddress() || this.submittingCheckout() || this.createdOrderId() !== null) {
      this.addressForm.markAllAsTouched();
      if (this.addressForm.invalid) this.addressError.set('Please complete the required fields.');
      return;
    }
    this.savingAddress.set(true);
    this.addressError.set('');

    const raw = this.addressForm.getRawValue();
    this.ordersApi
      .createAddress({
        label: raw.label.trim() || 'Home',
        full_name: raw.full_name.trim(),
        phone: raw.phone.trim(),
        address_line1: raw.address_line1.trim(),
        address_line2: raw.address_line2.trim(),
        city: raw.city.trim(),
        state: raw.state.trim(),
        postal_code: raw.postal_code.trim(),
        country_code: 'US',
        is_default: raw.is_default,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (created) => {
          this.addresses.update(list => [...list.map(a => created.is_default ? {...a, is_default: false} : a), created]);
          this.selectAddress(created.id);
          this.showNewAddressForm.set(false);
          this.addressForm.reset({
            label: 'Home',
            full_name: '',
            phone: '',
            address_line1: '',
            address_line2: '',
            city: '',
            state: '',
            postal_code: '',
            is_default: false,
          });
          this.savingAddress.set(false);
          this.addressMessage.set('Address saved and selected.');
        },
        error: (err: unknown) => {
          this.savingAddress.set(false);
          this.addressError.set(
            err instanceof OrdersApiError
              ? err.message
              : 'Could not save address. Please check the fields and try again.',
          );
        },
      });
  }

  onReturnPolicyChange(checked: boolean): void {
    this.returnPolicyAccepted.set(checked);
  }

  onCustomsChange(checked: boolean): void {
    this.customsAccepted.set(checked);
  }

  submitCheckout(): void {
    const addressId = this.selectedAddressId();
    if (!this.canSubmitCheckout() || addressId === null) {
      return;
    }

    if (!this.activeIdempotencyKey || this.idempotencyAddressId !== addressId) {
      this.activeIdempotencyKey = generateCheckoutKey();
      this.idempotencyAddressId = addressId;
    }

    this.submittingCheckout.set(true);
    this.checkoutError.set('');

    this.ordersApi.checkout(addressId, this.activeIdempotencyKey).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (res) => {
        this.createdOrderId.set(res.order.id);
        void Promise.resolve(this.router.navigate(['/payments/redirect', String(res.order.id)])).then(ok => { if (!ok) { this.submittingCheckout.set(false); this.checkoutError.set('Order created. Use the link below to open payment.'); } }).catch(() => { this.submittingCheckout.set(false); this.checkoutError.set('Order created. Use the link below to open payment.'); });
      },
      error: (err: unknown) => {
        this.submittingCheckout.set(false);
        if (err instanceof OrdersApiError) {
          this.checkoutError.set(err.message);
        } else {
          this.checkoutError.set('Checkout could not be completed. Please try again.');
        }
      },
    });
  }
}

function generateCheckoutKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `chk-${crypto.randomUUID()}`;
  }
  return `chk-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}
