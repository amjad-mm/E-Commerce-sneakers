import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideMockStore } from '@ngrx/store/testing';
import { of } from 'rxjs';

import { AppComponent } from './app.component';
import { CartService } from './core/service/cart.service';
import { WishlistService } from './core/service/wishlist.service';
import { AuthService } from './core/service/auth.service';
import { ProductService } from './core/service/product.service';
import { CategoryService } from './core/service/category.service';
import { initialCartState } from './core/store/cart.reducer';
import { initialWishlistState } from './core/store/wishlist.reducer';

describe('AppComponent', () => {
  beforeEach(async () => {
    localStorage.clear();

    const cartService = jasmine.createSpyObj<CartService>('CartService', [
      'setUser',
      'clearCurrentUser'
    ]);
    const wishlistService = jasmine.createSpyObj<WishlistService>('WishlistService', [
      'setUser',
      'clearCurrentUser'
    ]);
    const authService = jasmine.createSpyObj<AuthService>('AuthService', [
      'hasAccessToken',
      'clearSession',
      'getCurrentUser'
    ]);
    authService.hasAccessToken.and.returnValue(false);

    const productService = jasmine.createSpyObj<ProductService>('ProductService', [
      'getProducts',
      'getProductPage',
      'getBrands'
    ]);
    productService.getProducts.and.returnValue(of([]));
    productService.getProductPage.and.returnValue(of({
      page: 1,
      pageSize: 12,
      totalCount: 0,
      totalPages: 0,
      data: []
    }));
    productService.getBrands.and.returnValue(of([]));

    const categoryService = jasmine.createSpyObj<CategoryService>('CategoryService', [
      'getCategories'
    ]);
    categoryService.getCategories.and.returnValue(of([]));

    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([]),
        provideMockStore({
          initialState: {
            auth: { user: null, isAuthenticated: false },
            cart: { ...initialCartState },
            wishlist: { ...initialWishlistState },
            orders: { orders: [] }
          }
        }),
        { provide: CartService, useValue: cartService },
        { provide: WishlistService, useValue: wishlistService },
        { provide: AuthService, useValue: authService },
        { provide: ProductService, useValue: productService },
        { provide: CategoryService, useValue: categoryService }
      ]
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it(`should have the 'store' title`, () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app.title).toEqual('store');
  });

  it('should render the application shell', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-navbar')).toBeTruthy();
    expect(compiled.querySelector('app-section1')).toBeTruthy();
    expect(compiled.querySelector('app-footer')).toBeTruthy();
  });
});
