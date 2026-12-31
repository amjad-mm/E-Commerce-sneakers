import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Store, provideStore } from '@ngrx/store';
import { Observable, Subject, of } from 'rxjs';

import { Address } from '../../core/models/address.model';
import { CustomerProfile } from '../../core/models/profile.model';
import { AddressService } from '../../core/service/address.service';
import { AuthService } from '../../core/service/auth.service';
import { CartService } from '../../core/service/cart.service';
import { NotificationService } from '../../core/service/notification.service';
import { OrderService } from '../../core/service/order.service';
import { WishlistService } from '../../core/service/wishlist.service';
import { hydrateAuth } from '../../core/store/auth.actions';
import { AuthState, authReducer } from '../../core/store/auth.reducer';
import { OrderState, orderReducer } from '../../core/store/order.reducer';
import { AccountComponent } from './account.component';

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

const PROFILE: CustomerProfile = {
  id: 101,
  name: 'Phase Six Customer',
  email: 'phase6@example.com',
  phoneNumber: '+91 98765 43210',
  createdAt: '2026-12-31T18:00:00Z'
};

describe('AccountComponent address management', () => {
  let fixture: ComponentFixture<AccountComponent>;
  let component: AccountComponent;
  let store: Store<{ auth: AuthState; orders: OrderState }>;
  let router: Router;
  let addressService: jasmine.SpyObj<AddressService>;
  let authService: jasmine.SpyObj<AuthService>;
  let notificationService: jasmine.SpyObj<NotificationService>;
  let cartService: { items$: Observable<unknown[]>; clearCurrentUser: jasmine.Spy };
  let wishlistService: { products$: Observable<unknown[]>; clearCurrentUser: jasmine.Spy };
  let currentToken: string | null;
  let hasToken: boolean;

  beforeEach(async () => {
    localStorage.clear();
    currentToken = 'token-a';
    hasToken = true;

    addressService = jasmine.createSpyObj<AddressService>('AddressService', [
      'getAddresses',
      'addAddress',
      'updateAddress',
      'deleteAddress',
      'setDefaultAddress'
    ]);
    authService = jasmine.createSpyObj<AuthService>('AuthService', [
      'getAccessToken',
      'hasAccessToken',
      'getProfile',
      'clearSession',
      'persistUser'
    ]);
    notificationService = jasmine.createSpyObj<NotificationService>('NotificationService', ['show']);
    cartService = {
      items$: of([]),
      clearCurrentUser: jasmine.createSpy('clearCurrentUser')
    };
    wishlistService = {
      products$: of([]),
      clearCurrentUser: jasmine.createSpy('clearCurrentUser')
    };

    const orderService = {
      getOrdersByUser: jasmine.createSpy('getOrdersByUser').and.returnValue(of([]))
    };

    authService.getAccessToken.and.callFake(() => currentToken);
    authService.hasAccessToken.and.callFake(() => hasToken);
    authService.getProfile.and.returnValue(of(PROFILE));
    authService.clearSession.and.callFake(() => {
      currentToken = null;
      hasToken = false;
    });

    await TestBed.configureTestingModule({
      imports: [AccountComponent],
      providers: [
        provideRouter([]),
        provideStore({ auth: authReducer, orders: orderReducer }),
        { provide: AddressService, useValue: addressService },
        { provide: AuthService, useValue: authService },
        { provide: OrderService, useValue: orderService },
        { provide: NotificationService, useValue: notificationService },
        { provide: CartService, useValue: cartService },
        { provide: WishlistService, useValue: wishlistService }
      ]
    }).compileComponents();

    store = TestBed.inject(Store<{ auth: AuthState; orders: OrderState }>);
    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);
    store.dispatch(hydrateAuth({
      user: {
        id: PROFILE.id,
        name: PROFILE.name,
        email: PROFILE.email,
        phone: PROFILE.phoneNumber ?? undefined,
        role: 'customer',
        isBlocked: false
      }
    }));
  });

  afterEach(() => {
    fixture?.destroy();
    localStorage.clear();
  });

  function createComponent(addresses: Address[] = []): void {
    addressService.getAddresses.and.returnValue(of(addresses));
    fixture = TestBed.createComponent(AccountComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    component.setTab('addresses');
    fixture.detectChanges();
  }

  it('shows loading, retryable error, and empty address states', () => {
    const load = new Subject<Address[]>();
    addressService.getAddresses.and.returnValue(load.asObservable());
    fixture = TestBed.createComponent(AccountComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    component.setTab('addresses');
    fixture.detectChanges();

    expect(component.isLoadingAddresses).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('RETRIEVING ARCHIVAL ADDRESS COORDINATES');

    load.error({ status: 0 });
    fixture.detectChanges();

    expect(component.isLoadingAddresses).toBeFalse();
    expect(component.addressError).toContain('Unable to reach the store');
    expect(fixture.nativeElement.textContent).toContain('ADDRESS_SYNC_ERROR');
    expect(addressService.getAddresses).toHaveBeenCalledTimes(1);

    const retryResult = new Subject<Address[]>();
    addressService.getAddresses.and.returnValue(retryResult.asObservable());
    const retryButton = fixture.nativeElement.querySelector('.sr-profile-error button') as HTMLButtonElement;
    retryButton.click();
    fixture.detectChanges();

    expect(addressService.getAddresses).toHaveBeenCalledTimes(2);
    expect(component.isLoadingAddresses).toBeTrue();
    retryResult.next([]);
    retryResult.complete();
    fixture.detectChanges();

    expect(component.addresses).toEqual([]);
    expect(component.addressError).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('NO SAVED DESTINATIONS YET');
  });

  it('renders saved addresses, adds a validated address, prevents duplicate submits, and reloads', () => {
    createComponent([ADDRESS_HOME]);
    expect(fixture.nativeElement.textContent).toContain('Phase Six Customer');
    expect(fixture.nativeElement.textContent).toContain('DEFAULT ADDRESS');

    component.openAddAddressForm();
    fixture.detectChanges();
    component.addressForm.patchValue({ fullName: 'A', phoneNumber: 'bad', postalCode: '123' });
    component.saveAddress();
    expect(addressService.addAddress).not.toHaveBeenCalled();
    expect(component.addressForm.controls.fullName.touched).toBeTrue();
    expect(component.addressForm.controls.phoneNumber.invalid).toBeTrue();
    expect(component.addressForm.controls.postalCode.invalid).toBeTrue();

    const addResult = new Subject<Address>();
    addressService.addAddress.and.returnValue(addResult.asObservable());
    component.addressForm.setValue({
      addressType: 'Other',
      fullName: '  Phase Six Other  ',
      phoneNumber: '  +91 90000 00000  ',
      addressLine1: '  12 New Street  ',
      addressLine2: '  ',
      city: '  Pune  ',
      state: '  Maharashtra  ',
      postalCode: '411001',
      country: '  India  ',
      landmark: '  ',
      isDefault: true
    });
    component.saveAddress();
    component.saveAddress();

    expect(addressService.addAddress).toHaveBeenCalledTimes(1);
    expect(addressService.addAddress).toHaveBeenCalledWith({
      addressType: 'Other',
      fullName: 'Phase Six Other',
      phoneNumber: '+91 90000 00000',
      addressLine1: '12 New Street',
      addressLine2: null,
      city: 'Pune',
      state: 'Maharashtra',
      postalCode: '411001',
      country: 'India',
      landmark: null,
      isDefault: true
    });
    expect(component.isSavingAddress).toBeTrue();

    const created: Address = {
      ...ADDRESS_HOME,
      id: 3,
      fullName: 'Phase Six Other',
      addressType: 'Other',
      isDefault: true
    };
    addressService.getAddresses.and.returnValue(of([
      created,
      { ...ADDRESS_HOME, isDefault: false }
    ]));
    addResult.next(created);
    addResult.complete();
    fixture.detectChanges();

    expect(component.isSavingAddress).toBeFalse();
    expect(component.showAddressForm).toBeFalse();
    expect(component.addresses[0].id).toBe(3);
    expect(addressService.getAddresses).toHaveBeenCalledTimes(2);
    expect(notificationService.show).toHaveBeenCalledWith('NEW DISPATCH ADDRESS RECORDED.', 'success');
  });

  it('edits an address and displays API validation errors while keeping the form open', () => {
    createComponent([ADDRESS_HOME]);
    component.editAddress(ADDRESS_HOME);
    fixture.detectChanges();

    expect(component.addressForm.getRawValue()).toEqual(jasmine.objectContaining({
      addressType: 'Home',
      fullName: ADDRESS_HOME.fullName,
      phoneNumber: ADDRESS_HOME.phoneNumber,
      postalCode: ADDRESS_HOME.postalCode,
      country: ADDRESS_HOME.country
    }));

    const updateResult = new Subject<Address>();
    addressService.updateAddress.and.returnValue(updateResult.asObservable());
    component.addressForm.patchValue({
      city: '  Nashik  ',
      addressLine2: '  Sector 9  ',
      country: '  India  '
    });
    component.saveAddress();
    component.saveAddress();
    expect(addressService.updateAddress).toHaveBeenCalledTimes(1);
    expect(addressService.updateAddress).toHaveBeenCalledWith(1, jasmine.objectContaining({
      city: 'Nashik',
      addressLine2: 'Sector 9',
      country: 'India'
    }));

    updateResult.error({
      status: 400,
      error: { errors: { PostalCode: ['Postal code must be exactly 6 digits.'] } }
    });
    fixture.detectChanges();

    expect(component.isSavingAddress).toBeFalse();
    expect(component.showAddressForm).toBeTrue();
    expect(component.addressActionError).toBe('Postal code must be exactly 6 digits.');
    expect(fixture.nativeElement.textContent).toContain('Postal code must be exactly 6 digits.');
    expect(notificationService.show).toHaveBeenCalledWith(
      'Postal code must be exactly 6 digits.',
      'error'
    );

    const successfulUpdate = new Subject<Address>();
    addressService.updateAddress.and.returnValue(successfulUpdate.asObservable());
    addressService.getAddresses.and.returnValue(of([{ ...ADDRESS_HOME, city: 'Nashik' }]));
    component.saveAddress();
    successfulUpdate.next({ ...ADDRESS_HOME, city: 'Nashik' });
    successfulUpdate.complete();
    fixture.detectChanges();

    expect(component.showAddressForm).toBeFalse();
    expect(component.addresses[0].city).toBe('Nashik');
    expect(notificationService.show).toHaveBeenCalledWith('ADDRESS COORDINATES UPDATED.', 'success');
  });

  it('sets the default address and deletes addresses with single-flight mutation guards', () => {
    createComponent([ADDRESS_HOME, ADDRESS_WORK]);
    const defaultResult = new Subject<Address>();
    addressService.setDefaultAddress.and.returnValue(defaultResult.asObservable());
    addressService.getAddresses.and.returnValue(of([
      { ...ADDRESS_HOME, isDefault: false },
      { ...ADDRESS_WORK, isDefault: true }
    ]));

    component.makeDefaultAddress(ADDRESS_WORK);
    component.makeDefaultAddress(ADDRESS_WORK);
    expect(addressService.setDefaultAddress).toHaveBeenCalledTimes(1);
    expect(addressService.setDefaultAddress).toHaveBeenCalledWith(2);
    expect(component.isAddressMutating).toBeTrue();

    defaultResult.next({ ...ADDRESS_WORK, isDefault: true });
    defaultResult.complete();
    fixture.detectChanges();

    expect(component.addresses.find((address) => address.isDefault)?.id).toBe(2);
    expect(notificationService.show).toHaveBeenCalledWith('DEFAULT DESTINATION SET TO WORK.', 'success');

    const confirmSpy = spyOn(window, 'confirm').and.returnValue(true);
    const deleteResult = new Subject<void>();
    addressService.deleteAddress.and.returnValue(deleteResult.asObservable());
    addressService.getAddresses.and.returnValue(of([{ ...ADDRESS_HOME, isDefault: true }]));

    component.confirmDeleteAddress(ADDRESS_WORK);
    component.confirmDeleteAddress(ADDRESS_WORK);
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(addressService.deleteAddress).toHaveBeenCalledTimes(1);
    expect(addressService.deleteAddress).toHaveBeenCalledWith(2);
    expect(component.isAddressMutating).toBeTrue();

    deleteResult.next();
    deleteResult.complete();
    fixture.detectChanges();

    expect(component.isAddressMutating).toBeFalse();
    expect(component.addresses.map((address) => address.id)).toEqual([1]);
    expect(notificationService.show).toHaveBeenCalledWith('ADDRESS REMOVED FROM DOSSIER.', 'info');
  });

  it('clears address state on logout and ignores stale load and mutation responses from the old session', () => {
    const staleLoad = new Subject<Address[]>();
    addressService.getAddresses.and.returnValue(staleLoad.asObservable());
    fixture = TestBed.createComponent(AccountComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    component.setTab('addresses');
    fixture.detectChanges();

    component.onLogout();
    fixture.detectChanges();
    expect(component.addresses).toEqual([]);
    expect(component.isLoadingAddresses).toBeFalse();
    expect(component.addressError).toBeNull();
    expect(component.showAddressForm).toBeFalse();
    expect(authService.clearSession).toHaveBeenCalled();

    staleLoad.next([ADDRESS_HOME]);
    staleLoad.complete();
    fixture.detectChanges();
    expect(component.addresses).toEqual([]);

    currentToken = 'token-b';
    hasToken = true;
    const loadB = new Subject<Address[]>();
    addressService.getAddresses.and.returnValue(loadB.asObservable());
    component.loadAddresses();
    loadB.next([ADDRESS_WORK]);
    loadB.complete();
    fixture.detectChanges();
    expect(component.addresses).toEqual([ADDRESS_WORK]);

    const staleUpdate = new Subject<Address>();
    addressService.updateAddress.and.returnValue(staleUpdate.asObservable());
    component.editAddress(ADDRESS_WORK);
    component.addressForm.patchValue({ city: 'Delhi' });
    component.saveAddress();
    component.onLogout();

    staleUpdate.next({ ...ADDRESS_WORK, city: 'Delhi' });
    staleUpdate.complete();
    fixture.detectChanges();

    expect(component.addresses).toEqual([]);
    expect(component.showAddressForm).toBeFalse();
    expect(notificationService.show).not.toHaveBeenCalledWith('ADDRESS COORDINATES UPDATED.', 'success');
  });
});
