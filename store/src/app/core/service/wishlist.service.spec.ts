import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Store, provideStore } from '@ngrx/store';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { Products } from '../models/product.model';
import {
  WishlistApiResponse,
  WishlistSnapshot
} from '../models/wishlist.model';
import { wishlistReducer, WishlistState } from '../store/wishlist.reducer';
import {
  selectWishlistCount,
  selectWishlistIsMutating
} from '../store/wishlist.selectors';
import { WishlistService } from './wishlist.service';

const PRODUCT_ONE: Products = {
  id: 1,
  name: 'Product One',
  brand: 'SoleRaw',
  price: 1000,
  image: '/asset/products/product1.png',
  images: ['/asset/products/product1.png'],
  description: 'First product',
  category: 'Running',
  categoryId: 1,
  tag: 'DROP',
  sku: 'SR-001',
  weight: '300G',
  colorway: 'BLACK',
  spec: 'SPEC',
  theme: 'lime'
};

const PRODUCT_TWO: Products = {
  ...PRODUCT_ONE,
  id: 2,
  name: 'Product Two',
  price: 2500,
  sku: 'SR-002'
};

function emptyWishlist(): WishlistApiResponse {
  return {
    items: [],
    totalItems: 0
  };
}

function wishlistWith(...products: Products[]): WishlistApiResponse {
  return {
    items: products.map((product) => ({
      product,
      createdAt: '2026-12-31T18:00:00Z'
    })),
    totalItems: products.length
  };
}

describe('WishlistService', () => {
  let service: WishlistService;
  let store: Store<{ wishlist: WishlistState }>;
  let httpMock: HttpTestingController;
  let wishlistState: WishlistState;
  const wishlistUrl = `${environment.apiUrl}/wishlist`;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideStore({ wishlist: wishlistReducer })
      ]
    });
    service = TestBed.inject(WishlistService);
    store = TestBed.inject(Store);
    httpMock = TestBed.inject(HttpTestingController);
    store.select(
      (state: { wishlist: WishlistState }) => state.wishlist
    ).subscribe((state) => {
      wishlistState = state;
    });
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  function signInAndLoad(
    email = 'a@example.com',
    token = 'token-a',
    response: WishlistApiResponse = emptyWishlist()
  ): void {
    localStorage.setItem('accessToken', token);
    service.setUser(email);
    const request = httpMock.expectOne(wishlistUrl);
    expect(request.request.method).toBe('GET');
    expect(request.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    request.flush(response);
  }

  it('loads the server wishlist, exposes the navbar count and never reads or writes legacy localStorage data', () => {
    const legacyKey = 'sole-raw-wishlist:a@example.com';
    localStorage.setItem(legacyKey, JSON.stringify([PRODUCT_TWO]));

    signInAndLoad(' A@Example.com ', 'token-a', wishlistWith(PRODUCT_ONE));

    expect(wishlistState.products.map((product) => product.id)).toEqual([1]);
    expect(wishlistState.initialized).toBeTrue();
    expect(wishlistState.error).toBeNull();

    let navbarCount = 0;
    store.select(selectWishlistCount).subscribe((count) => {
      navbarCount = count;
    });
    expect(navbarCount).toBe(1);

    expect(JSON.parse(localStorage.getItem(legacyKey) ?? '[]')[0].id).toBe(2);
    expect(
      Object.keys(localStorage).filter((key) => key.startsWith('sole-raw-wishlist:')).length
    ).toBe(1);
  });

  it('adds and removes through the API, sends only productId and serializes overlapping mutations', async () => {
    signInAndLoad();

    const addPromise = firstValueFrom(service.add(PRODUCT_ONE));
    const removePromise = firstValueFrom(service.remove(PRODUCT_ONE.id));

    const addRequest = httpMock.expectOne(`${wishlistUrl}/items`);
    expect(addRequest.request.method).toBe('POST');
    expect(addRequest.request.body).toEqual({ productId: 1 });
    httpMock.expectNone(`${wishlistUrl}/items/1`);

    let mutating = false;
    store.select(selectWishlistIsMutating).subscribe((value) => {
      mutating = value;
    });
    expect(mutating).toBeTrue();
    expect(wishlistState.pendingMutations).toBe(1);

    addRequest.flush(wishlistWith(PRODUCT_ONE));
    const addSnapshot = await addPromise;
    expect(addSnapshot.products.map((product) => product.id)).toEqual([1]);

    const removeRequest = httpMock.expectOne(`${wishlistUrl}/items/1`);
    expect(removeRequest.request.method).toBe('DELETE');

    removeRequest.flush(emptyWishlist());
    const removeSnapshot = await removePromise;
    expect(removeSnapshot.products).toEqual([]);
    expect(wishlistState.products).toEqual([]);
    expect(wishlistState.pendingMutations).toBe(0);
  });

  it('toggles using the server-confirmed state', async () => {
    signInAndLoad();

    const addPromise = firstValueFrom(service.toggle(PRODUCT_ONE));
    const addRequest = httpMock.expectOne(`${wishlistUrl}/items`);
    expect(addRequest.request.method).toBe('POST');
    addRequest.flush(wishlistWith(PRODUCT_ONE));
    await addPromise;
    expect(wishlistState.products.length).toBe(1);

    const removePromise = firstValueFrom(service.toggle(PRODUCT_ONE));
    const removeRequest = httpMock.expectOne(`${wishlistUrl}/items/1`);
    expect(removeRequest.request.method).toBe('DELETE');
    removeRequest.flush(emptyWishlist());
    await removePromise;
    expect(wishlistState.products.length).toBe(0);
  });

  it('checks a product status through the contains endpoint', async () => {
    signInAndLoad();

    const containsPromise = firstValueFrom(service.contains(PRODUCT_ONE.id));
    const request = httpMock.expectOne(`${wishlistUrl}/contains/1`);
    expect(request.request.method).toBe('GET');
    request.flush({ productId: 1, isInWishlist: true });

    expect(await containsPromise).toBeTrue();
  });

  it('clears the prior user immediately and ignores a late response from that session', async () => {
    signInAndLoad('a@example.com', 'token-a', wishlistWith(PRODUCT_ONE));

    const lateMutation = firstValueFrom(service.remove(PRODUCT_ONE.id)).catch(() => null);
    const lateRequest = httpMock.expectOne(`${wishlistUrl}/items/1`);

    service.clearCurrentUser();
    expect(wishlistState.products).toEqual([]);
    expect(wishlistState.pendingMutations).toBe(0);
    expect(wishlistState.initialized).toBeFalse();

    localStorage.setItem('accessToken', 'token-b');
    service.setUser('b@example.com');
    const bLoad = httpMock.expectOne(wishlistUrl);
    expect(bLoad.request.headers.get('Authorization')).toBe('Bearer token-b');
    bLoad.flush(wishlistWith(PRODUCT_TWO));

    expect(wishlistState.products.map((product) => product.id)).toEqual([2]);

    lateRequest.flush(emptyWishlist());
    await lateMutation;

    expect(wishlistState.products.map((product) => product.id)).toEqual([2]);
    expect(wishlistState.error).toBeNull();
  });

  it('reloads after logout and login for the same account', () => {
    signInAndLoad('a@example.com', 'token-a', wishlistWith(PRODUCT_ONE));

    service.clearCurrentUser();
    expect(wishlistState.products).toEqual([]);

    localStorage.setItem('accessToken', 'token-a');
    service.setUser('a@example.com');
    const reload = httpMock.expectOne(wishlistUrl);
    reload.flush(wishlistWith(PRODUCT_ONE, PRODUCT_TWO));

    expect(wishlistState.products.map((product) => product.id)).toEqual([1, 2]);
  });

  it('preserves the last server state and exposes a ProblemDetails error when a mutation fails', async () => {
    signInAndLoad('a@example.com', 'token-a', wishlistWith(PRODUCT_TWO));

    const failed = firstValueFrom(service.add(PRODUCT_ONE));
    const request = httpMock.expectOne(`${wishlistUrl}/items`);
    request.flush({
      status: 404,
      title: 'Product not found',
      detail: 'The requested product does not exist.',
      code: 'PRODUCT_NOT_FOUND'
    }, {
      status: 404,
      statusText: 'Not Found',
      headers: { 'Content-Type': 'application/problem+json' }
    });

    await expectAsync(failed).toBeRejectedWithError(/no longer available/i);
    expect(wishlistState.products.map((product) => product.id)).toEqual([2]);
    expect(wishlistState.error).toContain('no longer available');
    expect(wishlistState.pendingMutations).toBe(0);
  });

  it('rejects a mutation without a session and sends no request', async () => {
    const result: WishlistSnapshot | null = await firstValueFrom(service.add(PRODUCT_ONE))
      .catch(() => null);

    expect(result).toBeNull();
    expect(wishlistState.products).toEqual([]);
    httpMock.expectNone((request) => request.url.startsWith(wishlistUrl));
  });
});
