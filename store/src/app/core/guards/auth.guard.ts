import { inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { CanActivateFn, Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { catchError, map, of } from 'rxjs';
import { AuthState } from '../store/auth.reducer';
import { hydrateAuth, logout } from '../store/auth.actions';
import { AuthService } from '../service/auth.service';
import { CartService } from '../service/cart.service';
import { WishlistService } from '../service/wishlist.service';
import { NotificationService } from '../service/notification.service';

function clearClientSession(
  store: Store<{ auth: AuthState }>,
  authService: AuthService,
  cartService: CartService,
  wishlistService: WishlistService
): void {
  authService.clearSession();
  store.dispatch(logout());
  cartService.clearCurrentUser();
  wishlistService.clearCurrentUser();
}

export const authGuard: CanActivateFn = (_route, state) => {
  const store = inject(Store<{ auth: AuthState }>);
  const router = inject(Router);
  const authService = inject(AuthService);
  const cartService = inject(CartService);
  const wishlistService = inject(WishlistService);
  const notificationService = inject(NotificationService);

  if (!authService.hasAccessToken()) {
    clearClientSession(store, authService, cartService, wishlistService);
    return of(router.createUrlTree(['/login'], {
      queryParams: { returnUrl: state.url }
    }));
  }

  return authService.getCurrentUser().pipe(
    map((currentUser) => {
      if (currentUser.isBlocked) {
        clearClientSession(store, authService, cartService, wishlistService);
        notificationService.show(
          'Your account has been banned or blocked by administration. Access denied.',
          'error'
        );
        return router.createUrlTree(['/login'], {
          queryParams: { banned: 'true', email: currentUser.email }
        });
      }

      store.dispatch(hydrateAuth({ user: currentUser }));
      cartService.setUser(currentUser.email);
      wishlistService.setUser(currentUser.email);
      return true;
    }),
    catchError((error: HttpErrorResponse) => {
      const wasBlocked = error.status === 403 && error.error?.code === 'ACCOUNT_BLOCKED';
      const email = error.error?.email || '';
      clearClientSession(store, authService, cartService, wishlistService);

      if (wasBlocked) {
        notificationService.show(
          'Your account has been banned or blocked by administration. Access denied.',
          'error'
        );
        return of(router.createUrlTree(['/login'], {
          queryParams: { banned: 'true', email }
        }));
      }

      return of(router.createUrlTree(['/login'], {
        queryParams: { returnUrl: state.url }
      }));
    })
  );
};
