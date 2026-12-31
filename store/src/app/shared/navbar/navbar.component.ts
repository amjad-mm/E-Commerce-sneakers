import { AsyncPipe, UpperCasePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { Store } from '@ngrx/store';
import { CartState } from '../../core/store/cart.reducer';
import { selectCartItemCount } from '../../core/store/cart.selectors';
import { AuthState } from '../../core/store/auth.reducer';
import { logout } from '../../core/store/auth.actions';
import { clearOrders } from '../../core/store/order.actions';
import { selectCurrentUser } from '../../core/store/auth.selectors';
import { WishlistState } from '../../core/store/wishlist.reducer';
import { selectWishlistCount } from '../../core/store/wishlist.selectors';
import { CartService } from '../../core/service/cart.service';
import { WishlistService } from '../../core/service/wishlist.service';
import { ThemeService } from '../../core/service/theme.service';
import { AuthService } from '../../core/service/auth.service';

@Component({
  selector: 'app-navbar',
  standalone: true,
  imports: [AsyncPipe, UpperCasePipe, RouterLink, RouterLinkActive],
  templateUrl: './navbar.component.html',
  styleUrl: './navbar.component.css'
})
export class NavbarComponent {
  private readonly store = inject(Store<{ cart: CartState; auth: AuthState; wishlist: WishlistState }>);
  private readonly cartService = inject(CartService);
  private readonly wishlistService = inject(WishlistService);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  readonly themeService = inject(ThemeService);

  readonly cartCount$ = this.store.select(selectCartItemCount);
  readonly currentUser$ = this.store.select(selectCurrentUser);
  readonly wishlistCount$ = this.store.select(selectWishlistCount);

  isMobileMenuOpen = false;

  get isDark(): boolean {
    return this.themeService.isDark;
  }

  toggleTheme(): void {
    this.themeService.toggleTheme();
  }

  toggleMobileMenu(): void {
    this.isMobileMenuOpen = !this.isMobileMenuOpen;
  }

  closeMobileMenu(): void {
    this.isMobileMenuOpen = false;
  }

  logout(): void {
    this.authService.clearSession();
    this.cartService.clearCurrentUser();
    this.wishlistService.clearCurrentUser();
    this.store.dispatch(clearOrders());
    this.store.dispatch(logout());
    this.closeMobileMenu();
    void this.router.navigate(['/login']);
  }
}
