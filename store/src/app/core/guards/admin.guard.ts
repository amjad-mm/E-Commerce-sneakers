import { inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { CanActivateFn, Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { catchError, map, of } from 'rxjs';
import { AuthState } from '../store/auth.reducer';
import { AuthService } from '../service/auth.service';
import { hydrateAuth, logout } from '../store/auth.actions';
import { CartService } from '../service/cart.service';
import { WishlistService } from '../service/wishlist.service';
import { NotificationService } from '../service/notification.service';

export const adminGuard: CanActivateFn = (_route, state) => {
  const store = inject(Store<{ auth: AuthState }>);
  const router = inject(Router);
  const authService = inject(AuthService);
  const cartService = inject(CartService);
  const wishlistService = inject(WishlistService);
  const notificationService = inject(NotificationService);

  if (!authService.hasAccessToken()) {
    authService.clearSession();
    store.dispatch(logout());
    return of(router.createUrlTree(['/login'], {
      queryParams: { returnUrl: state.url }
    }));
  }

  return authService.getCurrentUser().pipe(
    map((currentUser) => {
      store.dispatch(hydrateAuth({ user: currentUser }));

      if (currentUser.role === 'admin') {
        return true;
      }

      return router.createUrlTree(['/']);
    }),
    catchError((error: HttpErrorResponse) => {
      const wasBlocked = error.status === 403 && error.error?.code === 'ACCOUNT_BLOCKED';
      const email = error.error?.email || '';

      authService.clearSession();
      store.dispatch(logout());
      cartService.clearCurrentUser();
      wishlistService.clearCurrentUser();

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
