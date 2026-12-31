import { Component } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { RouterOutlet } from '@angular/router';
import { FooterComponent, } from './shared/footer/footer.component';
import { NavbarComponent } from './shared/navbar/navbar.component';
import { ProductsComponent } from './features/products/products.component';
import { CatagoriesComponent } from './shared/catagories/catagories.component';
import { Section1Component } from './shared/section1/section1.component';
import { CartComponent } from './features/cart/cart.component';
import { Router } from '@angular/router';
import { RegisterComponent } from './features/register/register.component';
import { LoginComponent } from './features/login/login.component';
import { Store } from '@ngrx/store';
import { hydrateAuth } from './core/store/auth.actions';
import { user } from './core/models/user.models';
import { clearOrders } from './core/store/order.actions';
import { NotificationComponent } from './shared/notification/notification.component';
import { CartService } from './core/service/cart.service';
import { WishlistService } from './core/service/wishlist.service';
import { AuthService } from './core/service/auth.service';
import { NotificationService } from './core/service/notification.service';
import { ProductViewComponent } from './features/product-view/product-view.component';
import { CheckoutComponent } from './features/checkout/checkout.component';
import { OrderSuccessComponent } from './features/order-success/order-success.component';
import { ThemeService } from './core/service/theme.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [FormsModule, RouterOutlet, FooterComponent, NavbarComponent, ProductsComponent, CatagoriesComponent, Section1Component, CartComponent, RegisterComponent, LoginComponent, NotificationComponent, ProductViewComponent, CheckoutComponent, OrderSuccessComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent {
  title = 'store';

  constructor(
    private readonly router: Router,
    private readonly store: Store,
    private readonly cartService: CartService,
    private readonly wishlistService: WishlistService,
    private readonly authService: AuthService,
    private readonly notificationService: NotificationService,
    private readonly themeService: ThemeService
  ) {
    // Orders are authoritative on the backend and scoped to the current JWT.
    // Remove the legacy shared localStorage cache to prevent cross-account leaks.
    try {
      localStorage.removeItem('sole-raw-orders');
    } catch {
      // Ignore storage access failures in restricted browser contexts.
    }
    this.restoreUserSession();
  }

  private restoreUserSession(): void {
    const storedUser = localStorage.getItem('currentUser');
    const hasAccessToken = this.authService.hasAccessToken();
    let currentUser: user | null = null;

    if (storedUser && hasAccessToken) {
      try {
        const parsed = JSON.parse(storedUser) as user & { password?: unknown };
        const { password: _password, ...safeUser } = parsed;
        currentUser = safeUser;
      } catch {
        this.authService.clearSession();
      }
    }

    if (!currentUser) {
      if (storedUser || hasAccessToken) {
        this.authService.clearSession();
      }
      this.clearLocalSessionState();
      return;
    }

    if (currentUser.isBlocked) {
      this.terminateBlockedSession(currentUser.email);
      return;
    }

    this.store.dispatch(hydrateAuth({ user: currentUser }));
    this.cartService.setUser(currentUser.email);
    this.wishlistService.setUser(currentUser.email);

    // Live verification against the authenticated backend identity.
    this.authService.getCurrentUser().subscribe({
      next: (verifiedUser) => {
        if (verifiedUser.isBlocked) {
          this.terminateBlockedSession(verifiedUser.email);
          return;
        }

        this.store.dispatch(hydrateAuth({ user: verifiedUser }));
        this.cartService.setUser(verifiedUser.email);
        this.wishlistService.setUser(verifiedUser.email);
      },
      error: (error: HttpErrorResponse) => {
        if (error.status === 403 && error.error?.code === 'ACCOUNT_BLOCKED') {
          this.terminateBlockedSession(error.error?.email || currentUser?.email || '');
          return;
        }

        this.authService.clearSession();
        this.clearLocalSessionState();
      }
    });
  }

  private clearLocalSessionState(): void {
    this.store.dispatch(hydrateAuth({ user: null }));
    this.store.dispatch(clearOrders());
    this.cartService.setUser(null);
    this.wishlistService.setUser(null);
  }

  private terminateBlockedSession(email: string): void {
    this.authService.clearSession();
    this.clearLocalSessionState();
    this.notificationService.show(
      'Your account has been banned or blocked by administration. Access denied.',
      'error'
    );
    if (!this.isAuthRoute()) {
      void this.router.navigate(['/login'], { queryParams: { banned: 'true', email } });
    }
  }

  isHomeRoute(): boolean {
    const cleanUrl = this.router.url.split('?')[0].split('#')[0];
    return cleanUrl === '/' || cleanUrl === '';
  }

  isAuthRoute(): boolean {
    return this.router.url.startsWith('/register') || this.router.url.startsWith('/login');
  }

  isAdminRoute(): boolean {
    return this.router.url.startsWith('/admin');
  }
}
