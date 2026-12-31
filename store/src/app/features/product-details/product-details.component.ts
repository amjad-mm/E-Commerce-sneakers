import { Component, Input } from '@angular/core';
import { Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { finalize, take } from 'rxjs';
import { Products } from '../../core/models/product.model';
import { CartService } from '../../core/service/cart.service';
import { AuthState } from '../../core/store/auth.reducer';
import { selectIsAuthenticated } from '../../core/store/auth.selectors';
import { WishlistState } from '../../core/store/wishlist.reducer';
import { WishlistService } from '../../core/service/wishlist.service';
import { selectWishlistProducts } from '../../core/store/wishlist.selectors';
import { NotificationService } from '../../core/service/notification.service';

import { CurrencyPipe } from '@angular/common';

@Component({
  selector: 'app-product-details',
  standalone: true,
  imports: [CurrencyPipe],
  templateUrl: './product-details.component.html',
  styleUrl: './product-details.component.css'
})
export class ProductDetailsComponent {
  @Input() product!: Products;

  wishlistProductIds = new Set<number | string>();
  isAddingToCart = false;
  isWishlistMutating = false;

  constructor(
    private readonly cartService: CartService,
    private readonly router: Router,
    private readonly store: Store<{ auth: AuthState; wishlist: WishlistState }>,
    private readonly wishlistService: WishlistService,
    private readonly notificationService: NotificationService
  ) {
    this.store.select(selectWishlistProducts).subscribe((products) => {
      this.wishlistProductIds = new Set(products.map((p) => String(p.id)));
    });

    this.wishlistService.isMutating$.subscribe((isMutating) => {
      this.isWishlistMutating = isMutating;
    });
  }

  isWishlisted(productId: number | string): boolean {
    return this.wishlistProductIds.has(String(productId));
  }

  addtocart(): void {
    if (this.isAddingToCart) {
      return;
    }

    this.store.select(selectIsAuthenticated).pipe(take(1)).subscribe((isAuthenticated) => {
      if (!isAuthenticated) {
        void this.router.navigate(['/login'], {
          queryParams: { returnUrl: '/cart' }
        });
        return;
      }

      this.isAddingToCart = true;
      this.cartService.addToCart(this.product).pipe(
        finalize(() => {
          this.isAddingToCart = false;
        })
      ).subscribe({
        next: () => {
          this.notificationService.show(`${this.product.name} added to cart`);
        },
        error: (error: unknown) => {
          this.notificationService.show(
            error instanceof Error ? error.message : 'Unable to add this product to your bag.',
            'error'
          );
        }
      });
    });
  }

  toggleWishlist(): void {
    if (this.isWishlistMutating) {
      return;
    }

    this.store.select(selectIsAuthenticated).pipe(take(1)).subscribe((isAuthenticated) => {
      if (!isAuthenticated) {
        void this.router.navigate(['/login'], {
          queryParams: { returnUrl: '/wishlist' }
        });
        return;
      }

      const isAlreadyWishlisted = this.isWishlisted(this.product.id);
      this.wishlistService.toggle(this.product).subscribe({
        next: () => {
          this.notificationService.show(
            isAlreadyWishlisted
              ? `${this.product.name} removed from wishlist`
              : `${this.product.name} added to wishlist`
          );
        },
        error: (error: unknown) => {
          this.notificationService.show(
            error instanceof Error ? error.message : 'Unable to update your wishlist.',
            'error'
          );
        }
      });
    });
  }

  onImgError(event: Event): void {
    const img = event.target as HTMLImageElement;
    if (img) {
      img.src = '/asset/products/product1.png';
    }
  }
}