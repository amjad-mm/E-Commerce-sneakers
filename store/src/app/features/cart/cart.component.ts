import { AsyncPipe, CommonModule, CurrencyPipe } from '@angular/common';
import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { CartItem, CartService } from '../../core/service/cart.service';
import { NotificationService } from '../../core/service/notification.service';
import { SettingsService } from '../../core/service/settings.service';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-cart',
  standalone: true,
  imports: [CommonModule, AsyncPipe, CurrencyPipe, RouterLink, FormsModule],
  templateUrl: './cart.component.html',
  styleUrl: './cart.component.css'
})
export class CartComponent implements OnInit {
  private readonly cartService = inject(CartService);
  private readonly notificationService = inject(NotificationService);
  private readonly settingsService = inject(SettingsService);
  private readonly destroyRef = inject(DestroyRef);

  readonly items$ = this.cartService.items$;
  readonly maxItemQuantity = this.cartService.maxItemQuantity;

  standardShippingFee = 250;
  freeShippingThreshold = 10000;
  couponCode = '';

  subtotal = 0;
  totalQuantity = 0;
  isLoading = true;
  isMutating = false;
  initialized = false;
  error: string | null = null;

  ngOnInit(): void {
    this.settingsService.settings$.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((settings) => {
      if (settings?.shipping) {
        this.standardShippingFee = settings.shipping.standardShippingFee;
        this.freeShippingThreshold = settings.shipping.freeShippingThreshold;
      }
    });

    this.cartService.subtotal$.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((subtotal) => {
      this.subtotal = subtotal;
    });

    this.cartService.totalQuantity$.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((totalQuantity) => {
      this.totalQuantity = totalQuantity;
    });

    this.cartService.isLoading$.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((isLoading) => {
      this.isLoading = isLoading;
    });

    this.cartService.isMutating$.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((isMutating) => {
      this.isMutating = isMutating;
    });

    this.cartService.initialized$.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((initialized) => {
      this.initialized = initialized;
    });

    this.cartService.error$.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((error) => {
      this.error = error;
    });
  }

  getItemCount(): number {
    return this.totalQuantity;
  }

  getSubtotal(): number {
    return this.subtotal;
  }

  getShippingFee(): number {
    if (this.subtotal === 0 || this.subtotal >= this.freeShippingThreshold) {
      return 0;
    }
    return this.standardShippingFee;
  }

  getTotal(): number {
    return this.subtotal + this.getShippingFee();
  }

  getShippingProgress(): number {
    if (this.freeShippingThreshold <= 0) return 100;
    return Math.min(100, Math.round((this.subtotal / this.freeShippingThreshold) * 100));
  }

  retryLoad(): void {
    this.cartService.refreshCart();
  }

  updateQuantity(productId: string | number, quantity: number): void {
    if (this.isMutating) {
      return;
    }

    this.cartService.updateQuantity(productId, quantity).subscribe({
      error: (error: unknown) => this.showError(error)
    });
  }

  removeFromCart(productId: string | number): void {
    if (this.isMutating) {
      return;
    }

    this.cartService.removeFromCart(productId).subscribe({
      next: () => {
        this.notificationService.show('Item removed from your bag', 'info');
      },
      error: (error: unknown) => this.showError(error)
    });
  }

  clearCart(): void {
    if (this.isMutating) {
      return;
    }

    this.cartService.clearCart().subscribe({
      next: () => {
        this.notificationService.show('Bag cleared', 'info');
      },
      error: (error: unknown) => this.showError(error)
    });
  }

  applyCoupon(): void {
    this.notificationService.show('Access pass or promotional voucher rejected', 'error');
  }

  onImageError(event: Event): void {
    const img = event.target as HTMLImageElement;
    if (img) {
      img.src = '/asset/products/product1.png';
    }
  }

  trackByProductId(_: number, item: CartItem): string | number {
    return item.product.id;
  }

  private showError(error: unknown): void {
    const message = error instanceof Error
      ? error.message
      : 'Unable to update your bag. Please try again.';
    this.notificationService.show(message, 'error');
  }
}
