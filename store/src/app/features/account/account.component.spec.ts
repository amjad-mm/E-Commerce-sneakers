import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Store, provideStore } from '@ngrx/store';
import { Subject, of, take } from 'rxjs';
import { AccountComponent } from './account.component';
import { AddressService } from '../../core/service/address.service';
import { AuthService } from '../../core/service/auth.service';
import { CartService } from '../../core/service/cart.service';
import { NotificationService } from '../../core/service/notification.service';
import { OrderService } from '../../core/service/order.service';
import { WishlistService } from '../../core/service/wishlist.service';
import { CustomerProfile } from '../../core/models/profile.model';
import { hydrateAuth } from '../../core/store/auth.actions';
import { AuthState, authReducer } from '../../core/store/auth.reducer';
import { OrderState, orderReducer } from '../../core/store/order.reducer';

describe('AccountComponent profile and password', () => {
  let fixture: ComponentFixture<AccountComponent>;
  let component: AccountComponent;
  let store: Store<{ auth: AuthState; orders: OrderState }>;
  let router: Router;

  let currentToken: string | null;
  let hasToken: boolean;
  let profileSubject: Subject<CustomerProfile>;
  let updateSubject: Subject<CustomerProfile>;
  let passwordSubject: Subject<void>;

  const profileA: CustomerProfile = {
    id: 101,
    name: 'Phase Five',
    email: 'phase5@example.com',
    phoneNumber: '+91 98765 43210',
    createdAt: '2026-12-31T18:00:00Z'
  };

  const profileB: CustomerProfile = {
    id: 202,
    name: 'Account Bravo',
    email: 'bravo@example.com',
    phoneNumber: null,
    createdAt: '2026-12-30T12:00:00Z'
  };

  const authService = {
    getAccessToken: jasmine.createSpy('getAccessToken'),
    hasAccessToken: jasmine.createSpy('hasAccessToken'),
    getProfile: jasmine.createSpy('getProfile'),
    updateProfile: jasmine.createSpy('updateProfile'),
    changePassword: jasmine.createSpy('changePassword'),
    clearSession: jasmine.createSpy('clearSession'),
    persistUser: jasmine.createSpy('persistUser')
  };

  const addressService = {
    getAddresses: jasmine.createSpy('getAddresses').and.returnValue(of([]))
  };

  const orderService = {
    getOrdersByUser: jasmine.createSpy('getOrdersByUser').and.returnValue(of([]))
  };

  const notificationService = {
    show: jasmine.createSpy('show')
  };

  const cartService = {
    items$: of([]),
    clearCurrentUser: jasmine.createSpy('clearCurrentUser')
  };

  const wishlistService = {
    products$: of([]),
    clearCurrentUser: jasmine.createSpy('clearCurrentUser')
  };

  function readAuthState(): AuthState {
    let state: AuthState | undefined;
    store.select((root) => root.auth).pipe(take(1)).subscribe((value) => {
      state = value;
    });
    if (!state) {
      throw new Error('Auth state unavailable');
    }
    return state;
  }

  function loadProfile(profile: CustomerProfile): void {
    profileSubject.next(profile);
    profileSubject.complete();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    localStorage.clear();
    currentToken = 'token-a';
    hasToken = true;
    profileSubject = new Subject<CustomerProfile>();
    updateSubject = new Subject<CustomerProfile>();
    passwordSubject = new Subject<void>();

    authService.getAccessToken.calls.reset();
    authService.hasAccessToken.calls.reset();
    authService.getProfile.calls.reset();
    authService.updateProfile.calls.reset();
    authService.changePassword.calls.reset();
    authService.clearSession.calls.reset();
    authService.persistUser.calls.reset();
    addressService.getAddresses.calls.reset();
    orderService.getOrdersByUser.calls.reset();
    notificationService.show.calls.reset();
    cartService.clearCurrentUser.calls.reset();
    wishlistService.clearCurrentUser.calls.reset();

    authService.getAccessToken.and.callFake(() => currentToken);
    authService.hasAccessToken.and.callFake(() => hasToken);
    authService.getProfile.and.returnValue(profileSubject.asObservable());
    authService.updateProfile.and.returnValue(updateSubject.asObservable());
    authService.changePassword.and.returnValue(passwordSubject.asObservable());
    authService.clearSession.and.callFake(() => {
      currentToken = null;
      hasToken = false;
    });

    await TestBed.configureTestingModule({
      imports: [AccountComponent],
      providers: [
        provideRouter([]),
        provideStore({ auth: authReducer, orders: orderReducer }),
        { provide: AuthService, useValue: authService },
        { provide: AddressService, useValue: addressService },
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
        id: 101,
        name: 'Cached Name',
        email: 'phase5@example.com',
        phone: '0000000',
        role: 'customer',
        isBlocked: false
      }
    }));

    fixture = TestBed.createComponent(AccountComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    fixture.destroy();
    localStorage.clear();
  });

  it('shows loading, renders API profile data on success, and syncs auth state', () => {
    fixture.detectChanges();

    expect(component.isLoadingProfile).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('LOADING PROFILE CREDENTIALS');
    expect(authService.getProfile).toHaveBeenCalledTimes(1);

    loadProfile(profileA);

    expect(component.isLoadingProfile).toBeFalse();
    expect(component.profile).toEqual(profileA);
    expect(component.profileError).toBeNull();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Phase Five');
    expect(text).toContain('phase5@example.com');
    expect(text).toContain('+91 98765 43210');
    expect(text).toContain('ACCOUNT CREATED');
    expect(authService.persistUser).toHaveBeenCalledWith(jasmine.objectContaining({
      id: profileA.id,
      name: profileA.name,
      email: profileA.email,
      phone: profileA.phoneNumber,
      role: 'customer'
    }));
    expect(readAuthState().user?.name).toBe('Phase Five');
  });

  it('shows an error state without cached fallback and retries cleanly', () => {
    fixture.detectChanges();
    profileSubject.error({ status: 0 });
    fixture.detectChanges();

    expect(component.profile).toBeNull();
    expect(component.isLoadingProfile).toBeFalse();
    expect(component.profileError).toBe('Unable to reach the store. Please check your connection.');
    expect(fixture.nativeElement.textContent).toContain('PROFILE_SYNC_ERROR');
    const profilePanel = fixture.nativeElement.querySelector('.sr-panel') as HTMLElement;
    expect(profilePanel.textContent).not.toContain('Cached Name');

    const retrySubject = new Subject<CustomerProfile>();
    authService.getProfile.and.returnValue(retrySubject.asObservable());
    component.retryLoadProfile();
    fixture.detectChanges();

    expect(authService.getProfile).toHaveBeenCalledTimes(2);
    expect(component.isLoadingProfile).toBeTrue();
    retrySubject.next(profileA);
    retrySubject.complete();
    fixture.detectChanges();

    expect(component.profile).toEqual(profileA);
    expect(component.profileError).toBeNull();
  });

  it('validates profile input, prevents duplicate saves, and updates only permitted fields', () => {
    fixture.detectChanges();
    loadProfile(profileA);

    component.startEditProfile();
    expect(component.profileForm.getRawValue()).toEqual({
      name: profileA.name,
      email: profileA.email,
      phone: profileA.phoneNumber ?? ''
    });

    component.profileForm.patchValue({ name: 'A' });
    component.saveProfile();
    expect(component.profileForm.controls.name.invalid).toBeTrue();
    expect(authService.updateProfile).not.toHaveBeenCalled();

    component.profileForm.patchValue({
      name: '  Updated Phase Five  ',
      phone: '  +91 98765 43210  '
    });
    component.saveProfile();
    component.saveProfile();

    expect(authService.updateProfile).toHaveBeenCalledTimes(1);
    expect(authService.updateProfile).toHaveBeenCalledWith({
      name: 'Updated Phase Five',
      phoneNumber: '+91 98765 43210'
    });
    expect(component.isSavingProfile).toBeTrue();

    const saved: CustomerProfile = {
      ...profileA,
      name: 'Updated Phase Five',
      phoneNumber: '+91 98765 43210'
    };
    updateSubject.next(saved);
    updateSubject.complete();
    fixture.detectChanges();

    expect(component.profile).toEqual(saved);
    expect(component.isSavingProfile).toBeFalse();
    expect(component.isEditingProfile).toBeFalse();
    expect(component.profileSubmitError).toBe('');
    expect(authService.persistUser).toHaveBeenCalledWith(jasmine.objectContaining({
      id: profileA.id,
      name: 'Updated Phase Five',
      email: profileA.email,
      phone: profileA.phoneNumber
    }));
    expect(notificationService.show).toHaveBeenCalledWith(
      'PROFILE CREDENTIALS UPDATED SUCCESSFULLY.',
      'success'
    );
  });

  it('keeps the edit form open and shows API validation errors when update fails', () => {
    fixture.detectChanges();
    loadProfile(profileA);
    component.startEditProfile();
    component.profileForm.patchValue({ name: 'Server Rejected' });
    component.saveProfile();

    updateSubject.error({
      status: 400,
      error: {
        title: 'One or more validation errors occurred.',
        errors: { name: ['Name is not accepted.'] }
      }
    });
    fixture.detectChanges();

    expect(component.isSavingProfile).toBeFalse();
    expect(component.isEditingProfile).toBeTrue();
    expect(component.profile).toEqual(profileA);
    expect(component.profileSubmitError).toBe('Name is not accepted.');
    expect(fixture.nativeElement.textContent).toContain('Name is not accepted.');
    expect(notificationService.show).toHaveBeenCalledWith('Name is not accepted.', 'error');
  });

  it('validates weak and mismatched passwords before calling the API', () => {
    fixture.detectChanges();

    component.passwordForm.setValue({
      currentPassword: 'OldPassword!1',
      newPassword: 'weak',
      confirmPassword: 'weak'
    });
    component.changePassword();
    expect(component.passwordSubmitted).toBeTrue();
    expect(component.newPasswordError()).toBe('Use at least 8 characters.');
    expect(authService.changePassword).not.toHaveBeenCalled();

    component.passwordForm.setValue({
      currentPassword: 'OldPassword!1',
      newPassword: 'NewPassword!2',
      confirmPassword: 'Different!2'
    });
    component.passwordForm.controls.confirmPassword.markAsTouched();
    expect(component.passwordForm.hasError('passwordMismatch')).toBeTrue();
    expect(component.isPasswordMismatch()).toBeTrue();
    component.changePassword();
    expect(authService.changePassword).not.toHaveBeenCalled();

    component.passwordForm.setValue({
      currentPassword: 'OldPassword!1',
      newPassword: 'NewPassword!2',
      confirmPassword: 'NewPassword!2'
    });
    component.changePassword();
    component.changePassword();
    expect(authService.changePassword).toHaveBeenCalledTimes(1);
    expect(authService.changePassword).toHaveBeenCalledWith({
      currentPassword: 'OldPassword!1',
      newPassword: 'NewPassword!2'
    });
    expect(component.isChangingPassword).toBeTrue();
  });

  it('shows incorrect current password and server policy errors without signing out', () => {
    fixture.detectChanges();
    component.passwordForm.setValue({
      currentPassword: 'WrongPassword!1',
      newPassword: 'NewPassword!2',
      confirmPassword: 'NewPassword!2'
    });
    component.changePassword();

    passwordSubject.error({
      status: 400,
      error: { code: 'INVALID_CURRENT_PASSWORD' }
    });
    fixture.detectChanges();

    expect(component.isChangingPassword).toBeFalse();
    expect(component.passwordSubmitError).toBe('Current password is incorrect.');
    expect(fixture.nativeElement.textContent).toContain('Current password is incorrect.');
    expect(authService.clearSession).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();

    const secondPasswordSubject = new Subject<void>();
    authService.changePassword.and.returnValue(secondPasswordSubject.asObservable());
    component.passwordForm.setValue({
      currentPassword: 'OldPassword!1',
      newPassword: 'NewPassword!2',
      confirmPassword: 'NewPassword!2'
    });
    component.changePassword();
    secondPasswordSubject.error({
      status: 400,
      error: {
        errors: {
          password: ["Passwords must have at least one uppercase ('A'-'Z')."]
        }
      }
    });

    expect(component.isChangingPassword).toBeFalse();
    expect(component.passwordSubmitError).toBe(
      "Passwords must have at least one uppercase ('A'-'Z')."
    );
    expect(notificationService.show).toHaveBeenCalledWith(
      "Passwords must have at least one uppercase ('A'-'Z').",
      'error'
    );
  });

  it('signs out safely after a successful password change', () => {
    fixture.detectChanges();
    loadProfile(profileA);
    component.passwordForm.setValue({
      currentPassword: 'OldPassword!1',
      newPassword: 'NewPassword!2',
      confirmPassword: 'NewPassword!2'
    });
    component.changePassword();
    component.changePassword();

    expect(authService.changePassword).toHaveBeenCalledTimes(1);
    passwordSubject.next();
    passwordSubject.complete();
    fixture.detectChanges();

    expect(component.isChangingPassword).toBeFalse();
    expect(component.passwordForm.getRawValue()).toEqual({
      currentPassword: '',
      newPassword: '',
      confirmPassword: ''
    });
    expect(component.profile).toBeNull();
    expect(authService.clearSession).toHaveBeenCalled();
    expect(cartService.clearCurrentUser).toHaveBeenCalled();
    expect(wishlistService.clearCurrentUser).toHaveBeenCalled();
    expect(readAuthState().user).toBeNull();
    expect(notificationService.show).toHaveBeenCalledWith(
      'PASSWORD CHANGED SUCCESSFULLY. PLEASE SIGN IN AGAIN.',
      'success'
    );
    expect(router.navigate).toHaveBeenCalledWith(['/login']);
  });

  it('clears profile data on logout and ignores stale load and update responses after account switches', () => {
    fixture.detectChanges();
    component.onLogout();

    expect(component.profile).toBeNull();
    expect(component.isLoadingProfile).toBeFalse();
    expect(authService.clearSession).toHaveBeenCalled();
    expect(cartService.clearCurrentUser).toHaveBeenCalled();
    expect(wishlistService.clearCurrentUser).toHaveBeenCalled();
    expect(readAuthState().user).toBeNull();

    profileSubject.next(profileA);
    profileSubject.complete();
    expect(component.profile).toBeNull();
    expect(authService.persistUser).not.toHaveBeenCalled();

    currentToken = 'token-b';
    hasToken = true;
    const profileBSubject = new Subject<CustomerProfile>();
    authService.getProfile.and.returnValue(profileBSubject.asObservable());
    component.loadProfile();
    profileBSubject.next(profileB);
    profileBSubject.complete();
    fixture.detectChanges();

    expect(component.profile).toEqual(profileB);
    expect(authService.persistUser).toHaveBeenCalledTimes(1);
    expect(authService.persistUser).toHaveBeenCalledWith(jasmine.objectContaining({
      id: profileB.id,
      name: profileB.name,
      email: profileB.email,
      phone: undefined
    }));

    const pendingUpdate = new Subject<CustomerProfile>();
    authService.updateProfile.and.returnValue(pendingUpdate.asObservable());
    authService.persistUser.calls.reset();
    component.startEditProfile();
    component.profileForm.patchValue({ name: 'Pending Update' });
    component.saveProfile();
    component.onLogout();
    pendingUpdate.next({ ...profileB, name: 'Stale Update Response' });

    expect(component.profile).toBeNull();
    expect(component.isSavingProfile).toBeFalse();
    expect(authService.persistUser).not.toHaveBeenCalled();
    expect(readAuthState().user).toBeNull();
  });
});
