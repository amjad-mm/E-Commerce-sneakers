import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideMockStore } from '@ngrx/store/testing';

import { AuthService } from '../../core/service/auth.service';
import { CartService } from '../../core/service/cart.service';
import { NotificationService } from '../../core/service/notification.service';
import { WishlistService } from '../../core/service/wishlist.service';
import { LoginComponent } from './login.component';

describe('LoginComponent', () => {
  let component: LoginComponent;
  let fixture: ComponentFixture<LoginComponent>;

  beforeEach(async () => {
    const authService = jasmine.createSpyObj<AuthService>('AuthService', [
      'login',
      'persistUser'
    ]);
    const cartService = jasmine.createSpyObj<CartService>('CartService', ['setUser']);
    const wishlistService = jasmine.createSpyObj<WishlistService>('WishlistService', ['setUser']);
    const notificationService = jasmine.createSpyObj<NotificationService>('NotificationService', [
      'show'
    ]);

    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        provideRouter([]),
        provideMockStore({
          initialState: {
            auth: { user: null, isAuthenticated: false },
            cart: { items: [], totalQuantity: 0, subtotal: 0, total: 0 },
            wishlist: { products: [] }
          }
        }),
        { provide: AuthService, useValue: authService },
        { provide: CartService, useValue: cartService },
        { provide: WishlistService, useValue: wishlistService },
        { provide: NotificationService, useValue: notificationService }
      ]
    })
    .compileComponents();

    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
