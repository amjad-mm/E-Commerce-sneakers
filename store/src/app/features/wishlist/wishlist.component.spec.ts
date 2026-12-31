import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideStore } from '@ngrx/store';
import { Subject } from 'rxjs';

import { environment } from '../../../environments/environment';
import { authInterceptor } from '../../core/interceptors/auth.interceptor';
import { CartSnapshot } from '../../core/models/cart.model';
import { Products } from '../../core/models/product.model';
import { WishlistApiResponse } from '../../core/models/wishlist.model';
import { CartService } from '../../core/service/cart.service';
import { NotificationService } from '../../core/service/notification.service';
import { WishlistService } from '../../core/service/wishlist.service';
import { wishlistReducer } from '../../core/store/wishlist.reducer';
import { WishlistComponent } from './wishlist.component';

const PRODUCT: Products = {
  id: 1,
  name: 'Archive Runner',
  brand: 'SoleRaw',
  price: 4000,
  image: '/asset/products/product1.png',
  images: ['/asset/products/product1.png'],
  description: 'Archive product',
  category: 'Running',
  categoryId: 1,
  tag: 'DROP',
  sku: 'SR-001',
  weight: '300G',
  colorway: 'BLACK',
  spec: 'SPEC',
  theme: 'lime'
};

const SECOND_PRODUCT: Products = {
  ...PRODUCT,
  id: 2,
  name: 'Second Runner'
};

function wishlistWith(...products: Products[]): WishlistApiResponse {
  return {
    items: products.map((product) => ({
      product,
      createdAt: '2026-12-31T18:00:00Z'
    })),
    totalItems: products.length
  };
}

describe('WishlistComponent', () => {
  let fixture: ComponentFixture<WishlistComponent>;
  let wishlistService: WishlistService;
  let cartService: jasmine.SpyObj<CartService>;
  let notification: jasmine.SpyObj<NotificationService>;
  let httpMock: HttpTestingController;
  const wishlistUrl = `${environment.apiUrl}/wishlist`;

  beforeEach(async () => {
    localStorage.clear();
    cartService = jasmine.createSpyObj<CartService>('CartService', ['addToCart']);
    notification = jasmine.createSpyObj<NotificationService>('NotificationService', ['show']);

    await TestBed.configureTestingModule({
      imports: [WishlistComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideStore({ wishlist: wishlistReducer }),
        { provide: CartService, useValue: cartService },
        { provide: NotificationService, useValue: notification }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(WishlistComponent);
    wishlistService = TestBed.inject(WishlistService);
    httpMock = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    httpMock.verify();
    localStorage.clear();
  });

  function startSession(email = 'a@example.com', token = 'token-a'): void {
    localStorage.setItem('accessToken', token);
    wishlistService.setUser(email);
    fixture.detectChanges();
  }

  function loadWishlist(...products: Products[]): void {
    const request = httpMock.expectOne(wishlistUrl);
    request.flush(wishlistWith(...products));
    fixture.detectChanges();
  }

  function removeButton(): HTMLButtonElement {
    return fixture.nativeElement.querySelector('.sr-card__remove') as HTMLButtonElement;
  }

  function moveButton(): HTMLButtonElement {
    return fixture.nativeElement.querySelector(
      '.sr-card__bottom button'
    ) as HTMLButtonElement;
  }

  it('shows loading, then a retryable error, then the empty state', () => {
    startSession();
    expect(fixture.nativeElement.textContent).toContain('LOADING YOUR');

    httpMock.expectOne(wishlistUrl).flush('Server unavailable', {
      status: 500,
      statusText: 'Server Error'
    });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('[WISHLIST_SYNC_ERROR]');
    expect(fixture.nativeElement.textContent).not.toContain('YOUR WISHLIST');

    const retry = fixture.nativeElement.querySelector('.sr-error__retry') as HTMLButtonElement;
    retry.click();
    fixture.detectChanges();

    httpMock.expectOne(wishlistUrl).flush(wishlistWith());
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('YOUR WISHLIST');
    expect(fixture.nativeElement.textContent).toContain('EMPTY.');
    expect(fixture.nativeElement.textContent).not.toContain('[WISHLIST_SYNC_ERROR]');
  });

  it('keeps an item visible until the server confirms removal', () => {
    startSession();
    loadWishlist(PRODUCT);

    removeButton().click();
    fixture.detectChanges();

    const request = httpMock.expectOne(`${wishlistUrl}/items/1`);
    expect(request.request.method).toBe('DELETE');
    expect(fixture.nativeElement.textContent).toContain('Archive Runner');
    expect(removeButton().disabled).toBeTrue();

    request.flush(wishlistWith());
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('EMPTY.');
    expect(notification.show).toHaveBeenCalledWith(
      'Archive Runner removed from wishlist'
    );
  });

  it('moves to cart only after cart success and removes from wishlist after the cart confirms', () => {
    const cartResult = new Subject<CartSnapshot>();
    cartService.addToCart.and.returnValue(cartResult.asObservable());
    const cartSnapshot: CartSnapshot = {
      items: [{ product: PRODUCT, quantity: 1 }],
      totalQuantity: 1,
      subtotal: PRODUCT.price,
      total: PRODUCT.price
    };

    startSession();
    loadWishlist(PRODUCT);

    moveButton().click();
    fixture.detectChanges();

    expect(cartService.addToCart).toHaveBeenCalledWith(PRODUCT);
    httpMock.expectNone(`${wishlistUrl}/items/1`);
    expect(fixture.nativeElement.textContent).toContain('MOVING...');
    expect(fixture.nativeElement.textContent).toContain('Archive Runner');

    cartResult.next(cartSnapshot);
    cartResult.complete();
    fixture.detectChanges();

    const removeRequest = httpMock.expectOne(`${wishlistUrl}/items/1`);
    expect(removeRequest.request.method).toBe('DELETE');
    expect(fixture.nativeElement.textContent).toContain('Archive Runner');

    removeRequest.flush(wishlistWith());
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('EMPTY.');
    expect(notification.show).toHaveBeenCalledWith('Archive Runner moved to your bag');
  });

  it('keeps the wishlist item when cart addition fails', () => {
    const cartResult = new Subject<CartSnapshot>();
    cartService.addToCart.and.returnValue(cartResult.asObservable());

    startSession();
    loadWishlist(PRODUCT);

    moveButton().click();
    fixture.detectChanges();

    cartResult.error(new Error('Quantity limit exceeded'));
    fixture.detectChanges();

    httpMock.expectNone(`${wishlistUrl}/items/1`);
    expect(fixture.nativeElement.textContent).toContain('Archive Runner');
    expect(moveButton().disabled).toBeFalse();
    expect(notification.show).toHaveBeenCalledWith('Quantity limit exceeded', 'error');
  });

  it('keeps the wishlist item and reports partial success when cart succeeds but removal fails', () => {
    const cartResult = new Subject<CartSnapshot>();
    cartService.addToCart.and.returnValue(cartResult.asObservable());

    startSession();
    loadWishlist(PRODUCT);

    moveButton().click();
    cartResult.next({
      items: [{ product: PRODUCT, quantity: 1 }],
      totalQuantity: 1,
      subtotal: PRODUCT.price,
      total: PRODUCT.price
    });
    cartResult.complete();
    fixture.detectChanges();

    httpMock.expectOne(`${wishlistUrl}/items/1`).flush('Unavailable', {
      status: 503,
      statusText: 'Service Unavailable'
    });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Archive Runner');
    expect(notification.show).toHaveBeenCalledWith(
      jasmine.stringMatching(/added to your bag, but could not be removed/i),
      'error'
    );
  });
});
