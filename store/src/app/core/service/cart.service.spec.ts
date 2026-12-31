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
import { CartApiResponse, CartSnapshot } from '../models/cart.model';
import { cartReducer, CartState } from '../store/cart.reducer';
import { selectCartItemCount, selectCartIsMutating } from '../store/cart.selectors';
import { CartService } from './cart.service';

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

function emptyCart(): CartApiResponse {
  return {
    items: [],
    totalQuantity: 0,
    subtotal: 0,
    total: 0
  };
}

function cartWith(product: Products, quantity: number): CartApiResponse {
  const lineTotal = product.price * quantity;
  return {
    items: [{
      product,
      quantity,
      unitPrice: product.price,
      lineTotal
    }],
    totalQuantity: quantity,
    subtotal: lineTotal,
    total: lineTotal
  };
}

describe('CartService', () => {
  let service: CartService;
  let store: Store<{ cart: CartState }>;
  let httpMock: HttpTestingController;
  let cartState: CartState;
  const cartUrl = `${environment.apiUrl}/cart`;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideStore({ cart: cartReducer })
      ]
    });
    service = TestBed.inject(CartService);
    store = TestBed.inject(Store);
    httpMock = TestBed.inject(HttpTestingController);
    store.select((state: { cart: CartState }) => state.cart).subscribe((state) => {
      cartState = state;
    });
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  function signInAndLoad(
    email = 'a@example.com',
    token = 'token-a',
    response: CartApiResponse = emptyCart()
  ): void {
    localStorage.setItem('accessToken', token);
    service.setUser(email);
    const request = httpMock.expectOne(cartUrl);
    expect(request.request.method).toBe('GET');
    expect(request.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    request.flush(response);
  }

  it('loads the server cart, exposes server totals and never reads or writes localStorage cart data', () => {
    localStorage.setItem('sole-raw-cart:a@example.com', JSON.stringify([
      { product: PRODUCT_TWO, quantity: 9 }
    ]));

    signInAndLoad(' A@Example.com ', 'token-a', cartWith(PRODUCT_ONE, 2));

    expect(cartState.items.length).toBe(1);
    expect(cartState.items[0].product.id).toBe(1);
    expect(cartState.items[0].quantity).toBe(2);
    expect(cartState.subtotal).toBe(2000);
    expect(cartState.total).toBe(2000);

    let navbarCount = 0;
    store.select(selectCartItemCount).subscribe((count) => {
      navbarCount = count;
    });
    expect(navbarCount).toBe(2);

    const cartKey = 'sole-raw-cart:a@example.com';
    expect(JSON.parse(localStorage.getItem(cartKey) ?? '[]')[0].product.id).toBe(2);
    expect(Object.keys(localStorage).filter((key) => key.startsWith('sole-raw-cart:')).length).toBe(1);
  });

  it('sends only productId and quantity and serializes overlapping mutations', async () => {
    signInAndLoad();

    const firstPromise = firstValueFrom(service.addToCart(PRODUCT_ONE, 2));
    const secondPromise = firstValueFrom(service.addToCart(PRODUCT_TWO, 1));

    const firstRequest = httpMock.expectOne(`${cartUrl}/items`);
    expect(firstRequest.request.method).toBe('POST');
    expect(firstRequest.request.body).toEqual({ productId: 1, quantity: 2 });
    httpMock.expectNone(`${cartUrl}/items`);
    expect(cartState.pendingMutations).toBe(1);

    firstRequest.flush(cartWith(PRODUCT_ONE, 2));
    const firstSnapshot = await firstPromise;
    expect(firstSnapshot.totalQuantity).toBe(2);

    const secondRequest = httpMock.expectOne(`${cartUrl}/items`);
    expect(secondRequest.request.method).toBe('POST');
    expect(secondRequest.request.body).toEqual({ productId: 2, quantity: 1 });

    secondRequest.flush({
      items: [
        { product: PRODUCT_ONE, quantity: 2, unitPrice: 1000, lineTotal: 2000 },
        { product: PRODUCT_TWO, quantity: 1, unitPrice: 2500, lineTotal: 2500 }
      ],
      totalQuantity: 3,
      subtotal: 4500,
      total: 4500
    });

    const secondSnapshot = await secondPromise;
    expect(secondSnapshot.subtotal).toBe(4500);
    expect(cartState.items.map((item) => item.product.id)).toEqual([1, 2]);
    expect(cartState.pendingMutations).toBe(0);
  });

  it('does not clear locally until the backend confirms clear success', async () => {
    signInAndLoad('a@example.com', 'token-a', cartWith(PRODUCT_ONE, 1));

    const clearPromise = firstValueFrom(service.clearCart());
    const request = httpMock.expectOne(cartUrl);
    expect(request.request.method).toBe('DELETE');

    expect(cartState.items.length).toBe(1);
    expect(cartState.totalQuantity).toBe(1);
    let mutating = false;
    store.select(selectCartIsMutating).subscribe((value) => {
      mutating = value;
    });
    expect(mutating).toBeTrue();

    request.flush(emptyCart());
    const snapshot = await clearPromise;
    expect(snapshot.items).toEqual([]);
    expect(cartState.items).toEqual([]);
    expect(cartState.totalQuantity).toBe(0);
  });

  it('clears the prior user immediately and ignores a late response from that session', async () => {
    signInAndLoad('a@example.com', 'token-a', cartWith(PRODUCT_ONE, 1));

    const lateMutation = firstValueFrom(service.addToCart(PRODUCT_ONE)).catch(() => null);
    const lateRequest = httpMock.expectOne(`${cartUrl}/items`);

    service.clearCurrentUser();
    expect(cartState.items).toEqual([]);
    expect(cartState.totalQuantity).toBe(0);

    localStorage.setItem('accessToken', 'token-b');
    service.setUser('b@example.com');
    const bLoad = httpMock.expectOne(cartUrl);
    expect(bLoad.request.headers.get('Authorization')).toBe('Bearer token-b');
    bLoad.flush(cartWith(PRODUCT_TWO, 2));

    expect(cartState.items.length).toBe(1);
    expect(cartState.items[0].product.id).toBe(2);
    expect(cartState.totalQuantity).toBe(2);

    lateRequest.flush(cartWith(PRODUCT_ONE, 9));
    await lateMutation;

    expect(cartState.items.length).toBe(1);
    expect(cartState.items[0].product.id).toBe(2);
    expect(cartState.items[0].quantity).toBe(2);
    expect(cartState.totalQuantity).toBe(2);
  });

  it('preserves the last server state and exposes a ProblemDetails error when a mutation fails', async () => {
    signInAndLoad('a@example.com', 'token-a', cartWith(PRODUCT_ONE, 2));

    const failed = firstValueFrom(service.addToCart(PRODUCT_ONE, 9));
    const request = httpMock.expectOne(`${cartUrl}/items`);
    request.flush({
      status: 409,
      title: 'Quantity limit exceeded',
      detail: 'Too many units',
      code: 'QUANTITY_LIMIT_EXCEEDED'
    }, {
      status: 409,
      statusText: 'Conflict',
      headers: { 'Content-Type': 'application/problem+json' }
    });

    await expectAsync(failed).toBeRejectedWithError(/maximum of 10 units/i);
    expect(cartState.items[0].quantity).toBe(2);
    expect(cartState.subtotal).toBe(2000);
    expect(cartState.error).toContain('maximum of 10 units');
    expect(cartState.pendingMutations).toBe(0);
  });

  it('rejects a mutation without a session and sends no request', async () => {
    const result: CartSnapshot | null = await firstValueFrom(service.addToCart(PRODUCT_ONE))
      .catch(() => null);

    expect(result).toBeNull();
    expect(cartState.items).toEqual([]);
    httpMock.expectNone((request) => request.url.startsWith(cartUrl));
  });
});
