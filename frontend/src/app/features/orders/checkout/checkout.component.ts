import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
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
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CheckoutComponent implements OnInit {
  private readonly ordersApi = inject(OrdersApiService);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);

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
    full_name: ['', Validators.required],
    phone: [''],
    address_line1: ['', Validators.required],
    address_line2: [''],
    city: ['', Validators.required],
    state: ['', Validators.required],
    postal_code: ['', Validators.required],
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

  readonly canSubmitCheckout = computed<boolean>(
    () =>
      !this.loading() &&
      this.items().length > 0 &&
      this.selectedAddressId() !== null &&
      this.returnPolicyAccepted() &&
      this.customsAccepted() &&
      !this.submittingCheckout(),
  );

  ngOnInit(): void {
    this.loadCheckoutData();
  }

  loadCheckoutData(): void {
    this.loading.set(true);
    this.loadError.set('');

    forkJoin({
      cart: this.ordersApi.getCart(),
      addresses: this.ordersApi.listAddresses(),
    }).subscribe({
      next: ({ cart, addresses }) => {
        if (!cart.items || cart.items.length === 0) {
          this.loading.set(false);
          void this.router.navigate(['/cart']);
          return;
        }
        this.cart.set(cart);
        this.addresses.set(addresses);

        const defaultAddr =
          addresses.find((a) => a.is_default) ?? addresses[0] ?? null;
        this.selectedAddressId.set(defaultAddr ? defaultAddr.id : null);
        this.showNewAddressForm.set(addresses.length === 0);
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
    if (this.idempotencyAddressId !== addressId) {
      this.activeIdempotencyKey = null;
      this.idempotencyAddressId = null;
    }
    this.selectedAddressId.set(addressId);
    this.checkoutError.set('');
  }

  toggleNewAddressForm(): void {
    this.showNewAddressForm.update((open) => !open);
    this.addressError.set('');
  }

  saveNewAddress(): void {
    if (this.addressForm.invalid || this.savingAddress()) {
      this.addressForm.markAllAsTouched();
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
      .subscribe({
        next: (created) => {
          this.addresses.update((list) => [...list, created]);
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

    this.ordersApi.checkout(addressId, this.activeIdempotencyKey).subscribe({
      next: (res) => {
        this.submittingCheckout.set(false);
        void this.router.navigate(['/payments/redirect', String(res.order.id)]);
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
