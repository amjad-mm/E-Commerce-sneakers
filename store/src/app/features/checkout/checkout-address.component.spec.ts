import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideMockStore } from '@ngrx/store/testing';
import { Observable, Subject, of } from 'rxjs';

import { Address } from '../../core/models/address.model';
import { CartSnapshot } from '../../core/models/cart.model';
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

const ADDRESS_HOME: Address = {
  id: 1,
  fullName: 'Phase Six Customer',
  phoneNumber: '+91 98765 43210',
  addressLine1: '402 Raw Tower, Sector 4',
  addressLine2: 'Near Archive Warehouse',
  landmark: 'Central Monolith',
  city: 'Mumbai',
  state: 'Maharashtra',
  postalCode: '400001',
  country: 'India',
  addressType: 'Home',
  isDefault: true,
  createdAt: '2027-01-01T00:00:00Z',
  updatedAt: '2027-01-01T00:00:00Z'
};

const ADDRESS_WORK: Address = {
  ...ADDRESS_HOME,
  id: 2,
  fullName: 'Phase Six Office',
  phoneNumber: '+91 90000 00000',
  addressLine1: '10 Work Street',
  city: 'Pune',
  postalCode: '411001',
  addressType: 'Work',
  isDefault: false
};

const EMPTY_CART: CartSnapshot = {
  items: [],
  totalQuantity: 0,
  subtotal: 0,
  total: 0
};

describe('CheckoutComponent address integration', () => {
  let fixture: ComponentFixture<CheckoutComponent> | null;
  let component: CheckoutComponent;
  let addressService: jasmine.SpyObj<AddressService>;
  let orderService: jasmine.SpyObj<OrderService>;
  let notification: jasmine.SpyObj<NotificationService>;
  let cartService: { resetAfterOrderCompleted: jasmine.Spy };
  let router: Router;

  beforeEach(async () => {
    fixture = null;
    addressService = jasmine.createSpyObj<AddressService>('AddressService', [
      'getAddresses',
      'addAddress'
    ]);
    orderService = jasmine.createSpyObj<OrderService>('OrderService', ['createOrder']);
    notification = jasmine.createSpyObj<NotificationService>('NotificationService', ['show']);
    cartService = {
      resetAfterOrderCompleted: jasmine.createSpy('resetAfterOrderCompleted')
    };

    orderService.createOrder.and.callFake((order: Order) => of({ ...order, id: 'ORD-SERVER-1' }));
    addressService.getAddresses.and.returnValue(of([]));

    const settingsService: Pick<SettingsService, 'settings$'> = {
      settings$: of<AppSettings>(DEFAULT_APP_SETTINGS)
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
                phone: '9876543210',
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
  });

  afterEach(() => {
    fixture?.destroy();
  });

  function createFixture(addresses: Address[] | Observable<Address[]>): void {
    if (Array.isArray(addresses)) {
      addressService.getAddresses.and.returnValue(of(addresses));
    } else {
      addressService.getAddresses.and.returnValue(addresses);
    }
    fixture = TestBed.createComponent(CheckoutComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  it('displays saved addresses, preselects the default, and submits only its address id', () => {
    createFixture([ADDRESS_WORK, ADDRESS_HOME]);

    expect(component.isLoadingAddresses).toBeFalse();
    expect(component.selectedSavedAddress?.id).toBe(ADDRESS_HOME.id);
    expect(component.isEnteringManualAddress).toBeFalse();
    const text = fixture!.nativeElement.textContent as string;
    expect(text).toContain('Phase Six Customer');
    expect(text).toContain('402 Raw Tower');
    expect(text).toContain('400001');
    expect(text).toContain('DEFAULT ADDRESS');

    component.submit();

    expect(orderService.createOrder).toHaveBeenCalledTimes(1);
    const submittedOrder = orderService.createOrder.calls.mostRecent().args[0];
    expect(submittedOrder.addressId).toBe(ADDRESS_HOME.id);
    expect(submittedOrder.paymentMethod).toBe('upi');
    expect(submittedOrder.manualAddress).toBeUndefined();
    expect(orderService.createOrder.calls.mostRecent().args[1]).toBeTruthy();
    expect(cartService.resetAfterOrderCompleted).toHaveBeenCalled();
    expect(notification.show).toHaveBeenCalledWith('ORDER AUTHORIZED & PLACED.', 'success');
    expect(router.navigate).toHaveBeenCalledWith(['/order-success', 'ORD-SERVER-1']);
  });

  it('allows choosing another saved address and blocks submission when no address is selected', () => {
    createFixture([ADDRESS_HOME, ADDRESS_WORK]);

    component.openChangeAddress();
    fixture!.detectChanges();
    const pickerButtons = fixture!.nativeElement.querySelectorAll('.sr-picker-card button');
    expect(pickerButtons.length).toBe(2);
    (pickerButtons[1] as HTMLButtonElement).click();
    fixture!.detectChanges();

    expect(component.selectedSavedAddress?.id).toBe(ADDRESS_WORK.id);
    expect(fixture!.nativeElement.textContent).toContain('10 Work Street');
    expect(fixture!.nativeElement.textContent).toContain('411001');

    component.selectedSavedAddress = null;
    component.isEnteringManualAddress = false;
    component.submit();

    expect(component.errorMessage).toContain('select a delivery address');
    expect(orderService.createOrder).not.toHaveBeenCalled();
  });

  it('shows loading and retryable address-load errors, then recovers with saved addresses', () => {
    const load = new Subject<Address[]>();
    createFixture(load.asObservable());

    expect(component.isLoadingAddresses).toBeTrue();
    expect(fixture!.nativeElement.textContent).toContain('RETRIEVING SAVED DELIVERY COORDINATES');

    load.error({ status: 0 });
    fixture!.detectChanges();

    expect(component.isLoadingAddresses).toBeFalse();
    expect(component.addressLoadError).toContain('Unable to reach the store');
    expect(fixture!.nativeElement.textContent).toContain('RETRY ADDRESS SYNC');
    expect(component.isEnteringManualAddress).toBeTrue();

    addressService.getAddresses.and.returnValue(of([ADDRESS_HOME]));
    const retryButton = fixture!.nativeElement.querySelector('.sr-address-load-error button') as HTMLButtonElement;
    retryButton.click();
    fixture!.detectChanges();

    expect(addressService.getAddresses).toHaveBeenCalledTimes(2);
    expect(component.addressLoadError).toBe('');
    expect(component.selectedSavedAddress?.id).toBe(ADDRESS_HOME.id);
  });

  it('saves a new address during checkout and orders against the created address id', () => {
    createFixture([]);
    const createdAddress: Address = {
      ...ADDRESS_HOME,
      id: 99,
      fullName: 'Checkout New',
      addressLine1: '55 New Street',
      city: 'Delhi',
      state: 'Delhi',
      postalCode: '110001'
    };
    const addResult = new Subject<Address>();
    const orderResult = new Subject<Order>();
    addressService.addAddress.and.returnValue(addResult.asObservable());
    orderService.createOrder.and.returnValue(orderResult.asObservable());
    component.checkoutForm.setValue({
      customerName: '  Checkout New  ',
      phone: ' +91 90000 00000 ',
      address: '  55 New Street  ',
      city: ' Delhi ',
      state: ' Delhi ',
      pincode: '110001',
      paymentMethod: 'card',
      saveAddressForFuture: true
    });

    component.submit();
    component.submit();

    expect(component.isSubmitting).toBeTrue();
    expect(addressService.addAddress).toHaveBeenCalledTimes(1);
    expect(addressService.addAddress).toHaveBeenCalledWith({
      fullName: 'Checkout New',
      phoneNumber: '+91 90000 00000',
      addressLine1: '55 New Street',
      addressLine2: null,
      landmark: null,
      city: 'Delhi',
      state: 'Delhi',
      postalCode: '110001',
      country: 'India',
      addressType: 'Home',
      isDefault: true
    });
    addResult.next(createdAddress);
    addResult.complete();
    expect(orderService.createOrder).toHaveBeenCalledTimes(1);
    const submittedOrder = orderService.createOrder.calls.mostRecent().args[0];
    expect(submittedOrder.addressId).toBe(99);
    expect(submittedOrder.manualAddress).toBeUndefined();
    expect(submittedOrder.paymentMethod).toBe('card');

    orderResult.next({ ...submittedOrder, id: 'ORD-SERVER-1' });
    orderResult.complete();
    fixture!.detectChanges();

    expect(component.isSubmitting).toBeFalse();
    expect(notification.show).toHaveBeenCalledWith('ORDER AUTHORIZED & PLACED.', 'success');
  });

  it('keeps manual checkout working without saving an address when the checkbox is off', () => {
    createFixture([]);
    component.checkoutForm.setValue({
      customerName: 'Manual Customer',
      phone: '9876543210',
      address: '1 Archive Road',
      city: 'Mumbai',
      state: 'MH',
      pincode: '400001',
      paymentMethod: 'cash-on-delivery',
      saveAddressForFuture: false
    });

    component.submit();

    expect(addressService.addAddress).not.toHaveBeenCalled();
    expect(orderService.createOrder).toHaveBeenCalledTimes(1);
    const submittedOrder = orderService.createOrder.calls.mostRecent().args[0];
    expect(submittedOrder.addressId).toBeUndefined();
    expect(submittedOrder.manualAddress).toEqual({
      fullName: 'Manual Customer',
      phoneNumber: '9876543210',
      addressLine1: '1 Archive Road',
      addressLine2: null,
      landmark: null,
      city: 'Mumbai',
      state: 'MH',
      postalCode: '400001',
      country: 'India'
    });
    expect(notification.show).toHaveBeenCalledWith('ORDER AUTHORIZED & PLACED.', 'success');
  });

  it('clears local address selection on destroy and ignores late address responses from an old session', () => {
    const lateLoad = new Subject<Address[]>();
    createFixture(lateLoad.asObservable());

    component.ngOnDestroy();
    lateLoad.next([ADDRESS_HOME]);
    lateLoad.complete();

    expect(component.savedAddresses).toEqual([]);
    expect(component.selectedSavedAddress).toBeNull();
    expect(component.isLoadingAddresses).toBeTrue();
  });
});
