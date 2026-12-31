import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideStore, Store } from '@ngrx/store';

import { environment } from '../../../environments/environment';
import { authInterceptor } from '../../core/interceptors/auth.interceptor';
import { Products } from '../../core/models/product.model';
import { user } from '../../core/models/user.models';
import { WishlistApiResponse } from '../../core/models/wishlist.model';
import { CartService } from '../../core/service/cart.service';
import { NotificationService } from '../../core/service/notification.service';
import { WishlistService } from '../../core/service/wishlist.service';
import { loginSuccess } from '../../core/store/auth.actions';
import { authReducer } from '../../core/store/auth.reducer';
import { wishlistReducer } from '../../core/store/wishlist.reducer';
import { ProductDetailsComponent } from './product-details.component';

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

const CUSTOMER: user = {
  id: 7,
  name: 'Customer',
  email: 'customer@example.com',
  role: 'customer',
  isBlocked: false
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

describe('ProductDetailsComponent wishlist state', () => {
  let fixture: ComponentFixture<ProductDetailsComponent>;
  let store: Store;
  let wishlistService: WishlistService;
  let notification: jasmine.SpyObj<NotificationService>;
  let httpMock: HttpTestingController;
  const wishlistUrl = `${environment.apiUrl}/wishlist`;

  beforeEach(async () => {
    localStorage.clear();
    const cartService = jasmine.createSpyObj<CartService>('CartService', ['addToCart']);
    notification = jasmine.createSpyObj<NotificationService>('NotificationService', ['show']);

    await TestBed.configureTestingModule({
      imports: [ProductDetailsComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideStore({ auth: authReducer, wishlist: wishlistReducer }),
        { provide: CartService, useValue: cartService },
        { provide: NotificationService, useValue: notification }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(ProductDetailsComponent);
    store = TestBed.inject(Store);
    wishlistService = TestBed.inject(WishlistService);
    httpMock = TestBed.inject(HttpTestingController);
    fixture.componentInstance.product = PRODUCT;
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    httpMock.verify();
    localStorage.clear();
  });

  function signInAndLoad(...products: Products[]): void {
    localStorage.setItem('accessToken', 'token-a');
    store.dispatch(loginSuccess({ user: CUSTOMER }));
    wishlistService.setUser(CUSTOMER.email);
    httpMock.expectOne(wishlistUrl).flush(wishlistWith(...products));
    fixture.detectChanges();
  }

  function wishlistButton(): HTMLButtonElement {
    return fixture.nativeElement.querySelector('.sr-wishlist-button') as HTMLButtonElement;
  }

  it('reflects the server wishlist state on product cards', () => {
    signInAndLoad(PRODUCT);

    expect(wishlistButton().classList).toContain('sr-wishlist-button--active');
    expect(wishlistButton().getAttribute('aria-label')).toBe('Remove from wishlist');
  });

  it('adds and removes from product cards only after backend confirmation', () => {
    signInAndLoad();

    expect(wishlistButton().classList).not.toContain('sr-wishlist-button--active');
    wishlistButton().click();
    fixture.detectChanges();

    const addRequest = httpMock.expectOne(`${wishlistUrl}/items`);
    expect(addRequest.request.method).toBe('POST');
    expect(addRequest.request.body).toEqual({ productId: 1 });
    expect(wishlistButton().disabled).toBeTrue();
    expect(wishlistButton().classList).not.toContain('sr-wishlist-button--active');

    addRequest.flush(wishlistWith(PRODUCT));
    fixture.detectChanges();

    expect(wishlistButton().classList).toContain('sr-wishlist-button--active');
    expect(notification.show).toHaveBeenCalledWith('Archive Runner added to wishlist');

    wishlistButton().click();
    fixture.detectChanges();

    const removeRequest = httpMock.expectOne(`${wishlistUrl}/items/1`);
    expect(removeRequest.request.method).toBe('DELETE');
    expect(wishlistButton().classList).toContain('sr-wishlist-button--active');

    removeRequest.flush(wishlistWith());
    fixture.detectChanges();

    expect(wishlistButton().classList).not.toContain('sr-wishlist-button--active');
    expect(notification.show).toHaveBeenCalledWith('Archive Runner removed from wishlist');
  });
});
