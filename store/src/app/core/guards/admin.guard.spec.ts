import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router, UrlTree } from '@angular/router';
import { provideStore } from '@ngrx/store';
import { Observable, firstValueFrom } from 'rxjs';

import { adminGuard } from './admin.guard';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { authReducer } from '../store/auth.reducer';
import { cartReducer } from '../store/cart.reducer';
import { wishlistReducer } from '../store/wishlist.reducer';
import { environment } from '../../../environments/environment';

describe('adminGuard', () => {
  let httpMock: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideStore({ auth: authReducer, cart: cartReducer, wishlist: wishlistReducer }),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting()
      ]
    });
    httpMock = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);

    localStorage.setItem('accessToken', 'cached-token');
    localStorage.setItem('currentUser', JSON.stringify({
      id: 1,
      name: 'Cached Admin',
      email: 'admin@example.com',
      role: 'admin',
      isBlocked: false
    }));
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('rejects a cached admin role when /auth/me returns a customer', async () => {
    const result$ = TestBed.runInInjectionContext(() =>
      adminGuard({} as never, { url: '/admin' } as never)
    ) as Observable<boolean | UrlTree>;

    const resultPromise = firstValueFrom(result$);
    const request = httpMock.expectOne(`${environment.apiUrl}/auth/me`);
    expect(request.request.headers.get('Authorization')).toBe('Bearer cached-token');
    request.flush({ id: 2, name: 'Customer', email: 'customer@example.com', role: 'customer', isBlocked: false });

    const result = await resultPromise;
    expect(result instanceof UrlTree).toBeTrue();
    expect(router.serializeUrl(result as UrlTree)).toBe('/');
  });

  it('allows a server-verified admin and refreshes the cached identity', async () => {
    const result$ = TestBed.runInInjectionContext(() =>
      adminGuard({} as never, { url: '/admin' } as never)
    ) as Observable<boolean | UrlTree>;

    const resultPromise = firstValueFrom(result$);
    const request = httpMock.expectOne(`${environment.apiUrl}/auth/me`);
    request.flush({ id: 1, name: 'Verified Admin', email: 'admin@example.com', role: 'admin', isBlocked: false });

    const result = await resultPromise;
    expect(result).toBeTrue();
    expect(JSON.parse(localStorage.getItem('currentUser') ?? '{}').name).toBe('Verified Admin');
  });

  it('redirects to login when no access token exists', async () => {
    localStorage.removeItem('accessToken');

    const result$ = TestBed.runInInjectionContext(() =>
      adminGuard({} as never, { url: '/admin' } as never)
    ) as Observable<boolean | UrlTree>;

    const result = await firstValueFrom(result$);
    expect(result instanceof UrlTree).toBeTrue();
    expect(router.serializeUrl(result as UrlTree)).toContain('/login');
  });
});
