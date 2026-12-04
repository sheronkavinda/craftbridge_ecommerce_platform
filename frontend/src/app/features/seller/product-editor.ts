
import {
  Component,
  OnInit,
  OnDestroy,
  inject,
  signal,
} from '@angular/core';

import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, forkJoin } from 'rxjs';

import { Header } from '../../shared/components/header/header';
import { SellerApi, errorText } from './seller-api.service';
import {
  Category,
  Movement,
  Photo,
  Product,
  toCents,
} from './seller.models';

@Component({
  standalone: true,
  imports: [Header, FormsModule, DatePipe, RouterLink],
  templateUrl: './product-editor.html',

  styleUrls: [
    './seller-workspace.css',
    './product-editor-feedback.css',
  ],
})
export class ProductEditor implements OnInit, OnDestroy {

  readonly api = inject(SellerApi);

  private route = inject(ActivatedRoute);
  private router = inject(Router);

  readonly id = Number(
    this.route.snapshot.paramMap.get('id')
  );

  readonly busy = signal(false);
  readonly ready = signal(false);
  readonly error = signal('');
  readonly message = signal('');

  readonly operation = signal<'save' | 'upload' | null>(null);

  readonly item = signal<Product | null>(null);
  readonly categories = signal<Category[]>([]);
  readonly images = signal<Photo[]>([]);
  readonly history = signal<Movement[]>([]);

  private messageTimer: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;

  title = '';
  description = '';
  category: number | null = null;
  price = '';
  stock: number | null = 0;

  delta: number | null = null;
  reason = '';
  alt = '';

  ngOnInit() {
    void this.load();
  }

  ngOnDestroy() {
    this.destroyed = true;
    clearTimeout(this.messageTimer);
  }

  // Display a success notification
  private showSuccess(message: string) {

    if (this.destroyed) return;

    clearTimeout(this.messageTimer);

    this.message.set(message);

    this.messageTimer = setTimeout(() => {
      this.message.set('');
    }, 6000);
  }

  // Close the success notification manually
  dismissMessage() {
    clearTimeout(this.messageTimer);
    this.message.set('');
  }

  // Close the error notification manually
  dismissError() {
    this.error.set('');
  }

  // Load categories and product details
  load() {

    return this.run(async () => {

      if (
        this.route.snapshot.paramMap.has('id') &&
        (!Number.isSafeInteger(this.id) || this.id < 1)
      ) {
        throw Error('Invalid product ID.');
      }

      this.categories.set(
        (await firstValueFrom(this.api.categories())).items ?? []
      );

      if (this.id) {
        await this.refresh(true);
      }

      this.ready.set(true);

    });
  }

  // Refresh product, images and inventory movements
  private async refresh(resetForm: boolean) {

    const { detail, images, ledger } = await firstValueFrom(
      forkJoin({
        detail: this.api.detail(this.id),
        images: this.api.photos(this.id),
        ledger: this.api.ledger(this.id),
      }),
    );

    const p = detail.product;

    this.item.set(p);
    this.images.set(images.items ?? []);
    this.history.set(ledger.items ?? []);

    if (resetForm) {

      this.title = p.title;
      this.description = p.description;
      this.category = p.category_id;
      this.price = (p.price_cents / 100).toFixed(2);

    }
  }

  // Refresh data after a successful operation
  private async refreshAfterSuccess(
    resetForm: boolean,
    actionName: string
  ) {

    try {

      await this.refresh(resetForm);

    } catch {

      this.error.set(
        `${actionName} succeeded, but the latest details could not be loaded. Please refresh the page.`
      );

    }
  }

  // Create or update a product
  save() {

    return this.run(async () => {

      const cents = toCents(this.price);

      if (!this.category || cents === null) {
        throw Error(
          'Choose a category and enter a positive price with up to two decimal places.'
        );
      }

      const details = {
        category_id: this.category,
        title: this.title.trim(),
        description: this.description.trim(),
        price_cents: cents,
      };

      // Create a new product
      if (!this.id) {

        if (
          this.stock === null ||
          !Number.isInteger(this.stock) ||
          this.stock < 0
        ) {
          throw Error('Enter a whole opening quantity.');
        }

        const { product } = await firstValueFrom(
          this.api.create(details, this.stock)
        );

        await this.router.navigate(
          ['/seller/products', product.id],
          { replaceUrl: true }
        );

        return;
      }

      // Update an existing product
      await firstValueFrom(
        this.api.save(this.id, details)
      );

      this.showSuccess('Product updated successfully!');

      await this.refreshAfterSuccess(
        true,
        'Product update'
      );

    }, 'save');
  }

  canEdit(): boolean {
    const status = this.item()?.status;
    return !this.id || status === 'draft' || status === 'rejected';
  }

  canSubmit(): boolean {
    const product = this.item();
    if (!product) return false;
    if (product.status === 'draft') return true;
    return product.status === 'rejected' && Boolean(
      product.updated_at && product.reviewed_at &&
      Date.parse(product.updated_at) > Date.parse(product.reviewed_at)
    );
  }

  submitForReview(): void {
    if (!this.id || !this.canSubmit()) return;
    void this.run(async () => {
      await firstValueFrom(this.api.submit(this.id));
      this.showSuccess('Product submitted for admin review.');
      await this.refreshAfterSuccess(true, 'Product submission');
    });
  }

  // Archive a product
  archive() {

    if (
      !window.confirm(
        'Archive this product and remove it from the public catalog?'
      )
    ) {
      return;
    }

    void this.run(async () => {

      await firstValueFrom(
        this.api.archive(this.id)
      );

      await this.router.navigate(
        ['/seller/dashboard']
      );

    });
  }

  // Record an inventory adjustment
  adjust() {

    return this.run(async () => {

      if (
        !this.delta ||
        !Number.isInteger(this.delta) ||
        !this.reason.trim()
      ) {
        throw Error(
          'Enter a non-zero whole quantity and a reason.'
        );
      }

      await firstValueFrom(
        this.api.adjust(
          this.id,
          this.delta,
          this.reason.trim()
        )
      );

      this.delta = null;
      this.reason = '';

      this.showSuccess(
        'Stock adjustment recorded successfully!'
      );

      await this.refreshAfterSuccess(
        false,
        'Stock adjustment'
      );

    });
  }

  // Open the file selection window
  openFilePicker(input: HTMLInputElement) {

    if (
      this.busy() ||
      !this.item() ||
      this.item()?.status === 'archived' ||
      this.images().length >= 8
    ) {
      return;
    }

    input.click();
  }

  // Automatically upload the selected image
  upload(input: HTMLInputElement) {

    const f = input.files?.[0];

    if (!f) return;

    // Allow the same image to be selected again
    input.value = '';

    if (
      this.busy() ||
      !this.item() ||
      this.item()?.status === 'archived' ||
      this.images().length >= 8
    ) {
      return;
    }

    void this.run(async () => {

      const allowedTypes = [
        'image/jpeg',
        'image/png',
        'image/webp',
      ];

      const maxSize = 5 * 1024 * 1024;

      // Validate image format
      if (
        f.type &&
        !allowedTypes.includes(f.type)
      ) {
        throw Error(
          'Please select a JPEG, PNG or WebP image.'
        );
      }

      // Validate image size
      if (f.size === 0) {
        throw Error(
          'The selected image is empty.'
        );
      }

      if (f.size > maxSize) {
        throw Error(
          'Image size must not exceed 5 MB.'
        );
      }

      // Upload through the existing seller API
      await firstValueFrom(
        this.api.upload(
          this.id,
          f,
          this.alt.trim()
        )
      );

      this.alt = '';

      this.showSuccess(
        'Image uploaded successfully!'
      );

      await this.refreshAfterSuccess(
        false,
        'Image upload'
      );

    }, 'upload');
  }

  // Remove a product image
  remove(image: Photo) {

    if (
      !window.confirm('Remove this product image?')
    ) {
      return;
    }

    void this.run(async () => {

      await firstValueFrom(
        this.api.removePhoto(image.id)
      );

      this.images.update((items) =>
        items.filter((i) => i.id !== image.id)
      );

      this.showSuccess(
        'Image removed successfully!'
      );

      await this.refreshAfterSuccess(false, 'Image removal');

    });
  }

  // Common API operation handler
  private async run(
    action: () => Promise<void>,
    operation: 'save' | 'upload' | null = null
  ) {

    if (this.busy()) return;

    this.busy.set(true);
    this.operation.set(operation);

    this.error.set('');
    this.dismissMessage();

    try {

      await action();

    } catch (e) {

      this.error.set(errorText(e));

    } finally {

      this.busy.set(false);
      this.operation.set(null);

    }
  }
}
