import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideMockStore } from '@ngrx/store/testing';
import { Subject, of } from 'rxjs';

import { Order } from '../../core/models/order.model';
import { Products } from '../../core/models/product.model';
import { AppSettings, DEFAULT_APP_SETTINGS } from '../../core/models/settings.model';
import { AddressService } from '../../core/service/address.service';
import { CartService } from '../../core/service/cart.service';
import { NotificationService } from '../../core/service/notification.service';
import { OrderService } from '../../core/service/order.service';
import { SettingsService } from '../../core/service/settings.service';
import { initialCartState } from '../../core/store/cart.reducer';
import { CheckoutComponent } from './checkout.component';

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

function createServerOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'ORD-SERVER-9',
    orderNumber: 'ORD-SERVER-9',
    userEmail: 'customer@example.com',
    customerName: 'Customer',
    phone: '9876543210',
    deliveryAddress: '1 Archive Road, Mumbai, MH - 400001, India',
    city: 'Mumbai',
    state: 'MH',
    pincode: '400001',
    items: [{ product: PRODUCT, quantity: 1, unitPrice: PRODUCT.price, lineTotal: PRODUCT.price }],
    subtotal: PRODUCT.price,
    shippingCharge: 250,
    total: PRODUCT.price + 250,
    paymentMethod: 'upi',
    paymentStatus: 'pending',
    status: 'placed',
    createdAt: '2027-01-01T00:00:00Z',
    ...overrides
  };
}

describe('CheckoutComponent persistent order submission', () => {
  let fixture: ComponentFixture<CheckoutComponent>;
  let component: CheckoutComponent;
  let orderService: jasmine.SpyObj<OrderService>;
  let notification: jasmine.SpyObj<NotificationService>;
  let cartService: { resetAfterOrderCompleted: jasmine.Spy };
  let router: Router;

  beforeEach(async () => {
    orderService = jasmine.createSpyObj<OrderService>('OrderService', ['createOrder']);
    notification = jasmine.createSpyObj<NotificationService>('NotificationService', ['show']);
    cartService = {
      resetAfterOrderCompleted: jasmine.createSpy('resetAfterOrderCompleted')
    };

    const settingsService: Pick<SettingsService, 'settings$'> = {
      settings$: of<AppSettings>(DEFAULT_APP_SETTINGS)
    };
    const addressService = {
      getAddresses: jasmine.createSpy('getAddresses').and.returnValue(of([]))
    };

    await TestBed.configureTestingModule({
      imports: [CheckoutComponent],
      providers: [
        provideRouter([]),
        provideMockStore({
          initialState: {
            auth: {
              user: {
                id: 7,
                name: 'Customer',
                email: 'customer@example.com',
                role: 'customer',
                isBlocked: false
              },
              isAuthenticated: true
            },
            cart: {
              ...initialCartState,
              items: [{ product: PRODUCT, quantity: 1 }],
              totalQuantity: 1,
              subtotal: PRODUCT.price,
              total: PRODUCT.price,
              initialized: true
            },
            orders: { orders: [] }
          }
        }),
        { provide: CartService, useValue: cartService },
        { provide: OrderService, useValue: orderService },
        { provide: AddressService, useValue: addressService },
        { provide: SettingsService, useValue: settingsService },
        { provide: NotificationService, useValue: notification }
      ]
    }).compileComponents();

    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);

    fixture = TestBed.createComponent(CheckoutComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    component.checkoutForm.setValue({
      customerName: 'Customer',
      phone: '9876543210',
      address: '1 Archive Road',
      city: 'Mumbai',
      state: 'MH',
      pincode: '400001',
      paymentMethod: 'upi',
      saveAddressForFuture: false
    });
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('submits once with an idempotency key, resets local cart after success, and navigates', () => {
    const orderSubject = new Subject<Order>();
    orderService.createOrder.and.returnValue(orderSubject.asObservable());

    component.submit();

    expect(orderService.createOrder).toHaveBeenCalledTimes(1);
    const idempotencyKey = orderService.createOrder.calls.mostRecent().args[1];
    expect(idempotencyKey).toBeTruthy();
    expect(component.errorMessage).toBe('');
    expect(component.isSubmitting).toBeTrue();
    component.submit();
    expect(orderService.createOrder).toHaveBeenCalledTimes(1);
    expect(cartService.resetAfterOrderCompleted).not.toHaveBeenCalled();

    orderSubject.next(createServerOrder());
    orderSubject.complete();

    expect(cartService.resetAfterOrderCompleted).toHaveBeenCalledTimes(1);
    expect(component.isSubmitting).toBeFalse();
    expect(notification.show).toHaveBeenCalledWith('ORDER AUTHORIZED & PLACED.', 'success');
    expect(router.navigate).toHaveBeenCalledWith(['/order-success', 'ORD-SERVER-9']);
  });

  it('reuses the same idempotency key when retrying an ambiguous failure', () => {
    const firstAttempt = new Subject<Order>();
    const secondAttempt = new Subject<Order>();
    orderService.createOrder.and.returnValues(
      firstAttempt.asObservable(),
      secondAttempt.asObservable()
    );

    component.submit();
    const firstKey = orderService.createOrder.calls.mostRecent().args[1];
    firstAttempt.error({ status: 0 });

    expect(component.isSubmitting).toBeFalse();
    expect(component.errorMessage).toContain('duplicate submission protection');
    expect(cartService.resetAfterOrderCompleted).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();

    component.submit();
    const secondKey = orderService.createOrder.calls.mostRecent().args[1];
    expect(orderService.createOrder).toHaveBeenCalledTimes(2);
    expect(secondKey).toBe(firstKey);
    expect(component.isSubmitting).toBeTrue();
  });
});
