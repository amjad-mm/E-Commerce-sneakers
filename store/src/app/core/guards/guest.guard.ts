import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { catchError, map, of, switchMap, take } from 'rxjs';
import { AuthState } from '../store/auth.reducer';
import { selectIsAuthenticated } from '../store/auth.selectors';
import { hydrateAuth, logout } from '../store/auth.actions';
import { AuthService } from '../service/auth.service';

export const guestGuard: CanActivateFn = () => {
  const store = inject(Store<{ auth: AuthState }>);
  const router = inject(Router);
  const authService = inject(AuthService);

  return store.select(selectIsAuthenticated).pipe(
    take(1),
    switchMap((isAuthenticated) => {
      if (!authService.hasAccessToken()) {
        if (isAuthenticated) {
          authService.clearSession();
          store.dispatch(logout());
        }
        return of(true);
      }

      return authService.getCurrentUser().pipe(
        map((currentUser) => {
          store.dispatch(hydrateAuth({ user: currentUser }));
          return router.createUrlTree(['/']);
        }),
        catchError(() => {
          authService.clearSession();
          store.dispatch(logout());
          return of(true);
        })
      );
    })
  );
};
