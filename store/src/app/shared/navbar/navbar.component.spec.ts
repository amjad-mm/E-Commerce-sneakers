import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideStore, Store } from '@ngrx/store';

import { Products } from '../../core/models/product.model';
import { AuthService } from '../../core/service/auth.service';
import { CartService } from '../../core/service/cart.service';
import { ThemeService } from '../../core/service/theme.service';
import { WishlistService } from '../../core/service/wishlist.service';
import * as CartActions from '../../core/store/cart.actions';
import { cartReducer } from '../../core/store/cart.reducer';
import { authReducer } from '../../core/store/auth.reducer';
import * as WishlistActions from '../../core/store/wishlist.actions';
import { wishlistReducer } from '../../core/store/wishlist.reducer';
import { NavbarComponent } from './navbar.component';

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

describe('NavbarComponent wishlist count', () => {
  let fixture: ComponentFixture<NavbarComponent>;
  let store: Store;
  let authService: jasmine.SpyObj<AuthService>;
  let cartService: jasmine.SpyObj<CartService>;
  let wishlistService: jasmine.SpyObj<WishlistService>;

  beforeEach(async () => {
    localStorage.clear();
    authService = jasmine.createSpyObj<AuthService>('AuthService', ['clearSession']);
    cartService = jasmine.createSpyObj<CartService>('CartService', ['clearCurrentUser']);
    wishlistService = jasmine.createSpyObj<WishlistService>('WishlistService', [
      'clearCurrentUser'
    ]);

    await TestBed.configureTestingModule({
      imports: [NavbarComponent],
      providers: [
        provideRouter([]),
        provideStore({
          auth: authReducer,
          cart: cartReducer,
          wishlist: wishlistReducer
        }),
        { provide: AuthService, useValue: authService },
        { provide: CartService, useValue: cartService },
        { provide: WishlistService, useValue: wishlistService }
      ]
    }).compileComponents();

    store = TestBed.inject(Store);
    fixture = TestBed.createComponent(NavbarComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    TestBed.inject(ThemeService).setTheme('light');
    localStorage.clear();
  });

  it('synchronizes the saved-item badge from server-backed wishlist state', () => {
    const badge = () => fixture.nativeElement.querySelector(
      '.sr-wishlist-btn .sr-badge-count'
    ) as HTMLElement;

    expect(badge().textContent?.trim()).toBe('[0]');

    store.dispatch(WishlistActions.loadWishlistSuccess({
      products: [PRODUCT, { ...PRODUCT, id: 2, name: 'Second Runner' }]
    }));
    fixture.detectChanges();
    expect(badge().textContent?.trim()).toBe('[2]');

    store.dispatch(WishlistActions.wishlistMutationSuccess({
      products: [PRODUCT]
    }));
    fixture.detectChanges();
    expect(badge().textContent?.trim()).toBe('[1]');

    store.dispatch(WishlistActions.resetWishlist());
    fixture.detectChanges();
    expect(badge().textContent?.trim()).toBe('[0]');
  });

  it('keeps the wishlist and cart counts independent', () => {
    store.dispatch(WishlistActions.loadWishlistSuccess({ products: [PRODUCT] }));
    store.dispatch(CartActions.cartMutationSuccess({
      cart: {
        items: [],
        totalQuantity: 3,
        subtotal: 0,
        total: 0
      }
    }));
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('.sr-badge-count').textContent.trim()
    ).toBe('[1]');
    expect(
      fixture.nativeElement.querySelector('.sr-bag-count-pill').textContent.trim()
    ).toBe('3');
  });
});
