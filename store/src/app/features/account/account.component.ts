import { AsyncPipe, CurrencyPipe, DatePipe, UpperCasePipe } from '@angular/common';
import { Component, DestroyRef, OnDestroy, OnInit, inject } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators
} from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import { combineLatest, map, take } from 'rxjs';
import { Address, AddressRequest, AddressType } from '../../core/models/address.model';
import { Order } from '../../core/models/order.model';
import { CustomerProfile } from '../../core/models/profile.model';
import { user } from '../../core/models/user.models';
import { AddressService } from '../../core/service/address.service';
import { AuthService } from '../../core/service/auth.service';
import { CartService } from '../../core/service/cart.service';
import { NotificationService } from '../../core/service/notification.service';
import { OrderService } from '../../core/service/order.service';
import { WishlistService } from '../../core/service/wishlist.service';
import { hydrateAuth, logout } from '../../core/store/auth.actions';
import { AuthState } from '../../core/store/auth.reducer';
import { selectCurrentUser } from '../../core/store/auth.selectors';
import { OrderState } from '../../core/store/order.reducer';
import { selectOrders } from '../../core/store/order.selectors';

@Component({
  selector: 'app-account',
  standalone: true,
  imports: [AsyncPipe, CurrencyPipe, DatePipe, UpperCasePipe, ReactiveFormsModule, RouterLink],
  templateUrl: './account.component.html',
  styleUrl: './account.component.css'
})
export class AccountComponent implements OnInit, OnDestroy {
  private readonly store = inject(Store<{ auth: AuthState; orders: OrderState }>);
  private readonly authService = inject(AuthService);
  private readonly addressService = inject(AddressService);
  private readonly orderService = inject(OrderService);
  private readonly notificationService = inject(NotificationService);
  private readonly cartService = inject(CartService);
  private readonly wishlistService = inject(WishlistService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private sessionVersion = 0;

  readonly currentUser$ = this.store.select(selectCurrentUser);
  readonly storeOrders$ = this.store.select(selectOrders);

  // Tab State
  activeTab: 'profile' | 'addresses' | 'orders' = 'profile';

  readonly cartCount$ = this.cartService.items$.pipe(
    map((items) => items.reduce((total, item) => total + item.quantity, 0))
  );

  readonly wishlistCount$ = this.wishlistService.products$.pipe(
    map((items) => items.length)
  );

  // Profile State
  profile: CustomerProfile | null = null;
  isLoadingProfile = true;
  profileError: string | null = null;
  profileSubmitError = '';
  isEditingProfile = false;
  isSavingProfile = false;
  readonly profileForm = this.formBuilder.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
    email: ['', [Validators.required, Validators.email]],
    phone: ['', [Validators.pattern(/^[0-9+() -]{7,20}$/)]]
  });

  // Password State
  passwordSubmitted = false;
  isChangingPassword = false;
  passwordSubmitError = '';
  readonly passwordForm = this.formBuilder.nonNullable.group({
    currentPassword: ['', [Validators.required]],
    newPassword: ['', passwordValidator],
    confirmPassword: ['', [Validators.required]]
  }, { validators: passwordsMatchValidator });

  // Address State
  addresses: Address[] = [];
  isLoadingAddresses = true;
  addressError: string | null = null;
  addressActionError = '';
  showAddressForm = false;
  editingAddressId: number | null = null;
  isSavingAddress = false;
  isAddressMutating = false;

  readonly addressForm = this.formBuilder.nonNullable.group({
    addressType: ['Home' as AddressType, Validators.required],
    fullName: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
    phoneNumber: ['', [Validators.required, Validators.pattern(/^[0-9+() -]{7,20}$/)]],
    addressLine1: ['', [Validators.required, Validators.minLength(5), Validators.maxLength(200)]],
    addressLine2: ['', [Validators.maxLength(200)]],
    city: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(60)]],
    state: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(60)]],
    postalCode: ['', [Validators.required, Validators.pattern(/^\d{6}$/)]],
    country: ['India', [Validators.required, Validators.minLength(2), Validators.maxLength(80)]],
    landmark: ['', [Validators.maxLength(200)]],
    isDefault: [false]
  });

  // Orders State
  userOrders: Order[] = [];
  isLoadingOrders = true;

  setTab(tab: 'profile' | 'addresses' | 'orders'): void {
    this.activeTab = tab;
  }

  getUserInitials(name?: string, email?: string): string {
    if (name && name.trim()) {
      const parts = name.trim().split(/\s+/);
      if (parts.length >= 2) {
        return (parts[0][0] + parts[1][0]).toUpperCase();
      }
      return name.slice(0, 2).toUpperCase();
    }
    if (email && email.trim()) {
      return email.slice(0, 2).toUpperCase();
    }
    return 'SR';
  }

  getMemberId(email?: string): string {
    if (!email) return 'SR-MBR-2026';
    let hash = 0;
    for (let i = 0; i < email.length; i++) {
      hash = (hash * 31 + email.charCodeAt(i)) % 90000;
    }
    return `SR-CADRE-${10000 + Math.abs(hash)}`;
  }

  ngOnInit(): void {
    this.loadProfile();
    this.currentUser$.pipe(take(1)).subscribe((currentUser) => {
      if (currentUser) {
        this.loadAddresses();
        this.loadUserOrders(currentUser.email);
      } else {
        this.addresses = [];
        this.isLoadingAddresses = false;
        this.isLoadingOrders = false;
      }
    });
  }

  ngOnDestroy(): void {
    this.sessionVersion += 1;
  }

  // --- Profile Actions ---
  loadProfile(): void {
    const sessionToken = this.authService.getAccessToken();
    const sessionVersion = this.sessionVersion;
    this.isLoadingProfile = true;
    this.profileError = null;

    if (!sessionToken) {
      this.profile = null;
      this.isLoadingProfile = false;
      this.profileError = 'Your session has expired. Please sign in again.';
      return;
    }

    this.authService.getProfile().pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: (profile) => {
        if (!this.isCurrentSession(sessionToken, sessionVersion)) {
          return;
        }

        this.profile = profile;
        this.isLoadingProfile = false;
        this.profileError = null;
        this.syncAuthenticatedUser(profile);
      },
      error: (error: unknown) => {
        if (!this.isCurrentSession(sessionToken, sessionVersion)) {
          return;
        }

        this.profile = null;
        this.isLoadingProfile = false;
        this.profileError = this.describeProfileLoadError(error);
      }
    });
  }

  retryLoadProfile(): void {
    if (this.isLoadingProfile) {
      return;
    }
    this.loadProfile();
  }

  startEditProfile(): void {
    if (!this.profile || this.isSavingProfile) {
      return;
    }

    this.profileForm.setValue({
      name: this.profile.name,
      email: this.profile.email,
      phone: this.profile.phoneNumber ?? ''
    });
    this.profileSubmitError = '';
    this.isEditingProfile = true;
  }

  cancelEditProfile(): void {
    if (this.isSavingProfile) {
      return;
    }
    this.profileSubmitError = '';
    this.isEditingProfile = false;
  }

  saveProfile(): void {
    if (this.isSavingProfile) {
      return;
    }

    this.profileSubmitError = '';
    if (this.profileForm.invalid) {
      this.profileForm.markAllAsTouched();
      return;
    }

    if (!this.profile) {
      this.profileSubmitError = 'Profile data is not available. Please retry loading your profile.';
      return;
    }

    const sessionToken = this.authService.getAccessToken();
    const sessionVersion = this.sessionVersion;
    if (!sessionToken) {
      this.profileSubmitError = 'Your session has expired. Please sign in again.';
      return;
    }

    const formValues = this.profileForm.getRawValue();
    this.isSavingProfile = true;
    this.authService.updateProfile({
      name: formValues.name.trim(),
      phoneNumber: formValues.phone.trim() || null
    }).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: (savedProfile) => {
        if (!this.isCurrentSession(sessionToken, sessionVersion)) {
          return;
        }

        this.profile = savedProfile;
        this.isSavingProfile = false;
        this.isEditingProfile = false;
        this.profileSubmitError = '';
        this.syncAuthenticatedUser(savedProfile);
        this.notificationService.show('PROFILE CREDENTIALS UPDATED SUCCESSFULLY.', 'success');
      },
      error: (error: unknown) => {
        if (!this.isCurrentSession(sessionToken, sessionVersion)) {
          return;
        }

        this.isSavingProfile = false;
        const message = this.describeProfileMutationError(error);
        this.profileSubmitError = message;
        this.notificationService.show(message, 'error');
      }
    });
  }

  isPasswordMismatch(): boolean {
    return this.passwordForm.hasError('passwordMismatch') &&
      (this.passwordForm.controls.confirmPassword.touched || this.passwordSubmitted);
  }

  newPasswordError(): string {
    const errors = this.passwordForm.controls.newPassword.errors;
    if (!errors) {
      return '';
    }
    if (errors['required']) {
      return 'New password is required.';
    }
    if (errors['minlength']) {
      return 'Use at least 8 characters.';
    }
    if (errors['maxlength']) {
      return 'Use no more than 128 characters.';
    }
    if (errors['uppercase']) {
      return 'Include one uppercase letter.';
    }
    if (errors['lowercase']) {
      return 'Include one lowercase letter.';
    }
    if (errors['number']) {
      return 'Include one number.';
    }
    return 'Include one special character.';
  }

  changePassword(): void {
    if (this.isChangingPassword) {
      return;
    }

    this.passwordSubmitError = '';
    this.passwordSubmitted = true;
    this.passwordForm.markAllAsTouched();
    if (this.passwordForm.invalid) {
      return;
    }

    const sessionToken = this.authService.getAccessToken();
    const sessionVersion = this.sessionVersion;
    if (!sessionToken) {
      this.passwordSubmitError = 'Your session has expired. Please sign in again.';
      return;
    }

    const { currentPassword, newPassword } = this.passwordForm.getRawValue();
    this.isChangingPassword = true;
    this.authService.changePassword({
      currentPassword,
      newPassword
    }).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        if (!this.isCurrentSession(sessionToken, sessionVersion)) {
          return;
        }

        this.isChangingPassword = false;
        this.passwordSubmitted = false;
        this.passwordForm.reset();
        this.notificationService.show(
          'PASSWORD CHANGED SUCCESSFULLY. PLEASE SIGN IN AGAIN.',
          'success'
        );
        this.clearSessionState();
        void this.router.navigate(['/login']);
      },
      error: (error: unknown) => {
        if (!this.isCurrentSession(sessionToken, sessionVersion)) {
          return;
        }

        this.isChangingPassword = false;
        const message = this.describePasswordError(error);
        this.passwordSubmitError = message;
        this.notificationService.show(message, 'error');
      }
    });
  }

  // --- Address Actions ---
  loadAddresses(silent = false): void {
    const sessionToken = this.authService.getAccessToken();
    const sessionVersion = this.sessionVersion;
    if (!sessionToken) {
      this.addresses = [];
      this.isLoadingAddresses = false;
      this.addressError = 'Your session has expired. Please sign in again.';
      return;
    }

    if (!silent) {
      this.isLoadingAddresses = true;
    }
    this.addressError = null;

    this.addressService.getAddresses().pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: (data) => {
        if (!this.isCurrentSession(sessionToken, sessionVersion)) {
          return;
        }

        this.addresses = data || [];
        this.isLoadingAddresses = false;
        this.addressError = null;
      },
      error: (error: unknown) => {
        if (!this.isCurrentSession(sessionToken, sessionVersion)) {
          return;
        }

        if (!silent) {
          this.addresses = [];
        }
        this.isLoadingAddresses = false;
        this.addressError = this.describeAddressLoadError(error);
      }
    });
  }

  retryLoadAddresses(): void {
    if (this.isLoadingAddresses) {
      return;
    }
    this.loadAddresses();
  }

  openAddAddressForm(): void {
    if (this.isSavingAddress || this.isAddressMutating) {
      return;
    }
    this.editingAddressId = null;
    this.addressActionError = '';
    this.currentUser$.pipe(take(1)).subscribe((currentUser) => {
      this.addressForm.reset({
        addressType: 'Home',
        fullName: currentUser?.name || '',
        phoneNumber: currentUser?.phone || '',
        addressLine1: '',
        addressLine2: '',
        city: '',
        state: '',
        postalCode: '',
        country: 'India',
        landmark: '',
        isDefault: this.addresses.length === 0
      });
      this.showAddressForm = true;
    });
  }

  editAddress(addr: Address): void {
    if (this.isSavingAddress || this.isAddressMutating) {
      return;
    }
    this.editingAddressId = addr.id;
    this.addressActionError = '';
    this.addressForm.setValue({
      addressType: addr.addressType,
      fullName: addr.fullName,
      phoneNumber: addr.phoneNumber,
      addressLine1: addr.addressLine1,
      addressLine2: addr.addressLine2 || '',
      city: addr.city,
      state: addr.state,
      postalCode: addr.postalCode,
      country: addr.country || 'India',
      landmark: addr.landmark || '',
      isDefault: addr.isDefault
    });
    this.showAddressForm = true;
  }

  closeAddressForm(): void {
    if (this.isSavingAddress) {
      return;
    }
    this.showAddressForm = false;
    this.editingAddressId = null;
    this.addressActionError = '';
    this.addressForm.reset();
  }

  saveAddress(): void {
    if (this.isSavingAddress || this.isAddressMutating) {
      return;
    }
    if (this.addressForm.invalid) {
      this.addressForm.markAllAsTouched();
      return;
    }

    const sessionToken = this.authService.getAccessToken();
    const sessionVersion = this.sessionVersion;
    if (!sessionToken) {
      this.addressActionError = 'Your session has expired. Please sign in again.';
      return;
    }

    const formVal = this.addressForm.getRawValue();
    const request: AddressRequest = {
      addressType: formVal.addressType,
      fullName: formVal.fullName.trim(),
      phoneNumber: formVal.phoneNumber.trim(),
      addressLine1: formVal.addressLine1.trim(),
      addressLine2: formVal.addressLine2.trim() || null,
      city: formVal.city.trim(),
      state: formVal.state.trim(),
      postalCode: formVal.postalCode.trim(),
      country: formVal.country.trim(),
      landmark: formVal.landmark.trim() || null,
      isDefault: formVal.isDefault || (this.editingAddressId === null && this.addresses.length === 0)
    };

    this.isSavingAddress = true;
    this.addressActionError = '';
    const request$ = this.editingAddressId !== null
      ? this.addressService.updateAddress(this.editingAddressId, request)
      : this.addressService.addAddress(request);

    request$.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        if (!this.isCurrentSession(sessionToken, sessionVersion)) {
          return;
        }

        const message = this.editingAddressId !== null
          ? 'ADDRESS COORDINATES UPDATED.'
          : 'NEW DISPATCH ADDRESS RECORDED.';
        this.isSavingAddress = false;
        this.closeAddressForm();
        this.loadAddresses(true);
        this.notificationService.show(message, 'success');
      },
      error: (error: unknown) => {
        if (!this.isCurrentSession(sessionToken, sessionVersion)) {
          return;
        }

        this.isSavingAddress = false;
        const message = this.describeAddressMutationError(error, 'Unable to save the address. Please try again.');
        this.addressActionError = message;
        this.notificationService.show(message, 'error');
      }
    });
  }

  makeDefaultAddress(addr: Address): void {
    if (this.isAddressMutating || this.isSavingAddress) {
      return;
    }
    const sessionToken = this.authService.getAccessToken();
    const sessionVersion = this.sessionVersion;
    if (!sessionToken) {
      this.notificationService.show('Your session has expired. Please sign in again.', 'error');
      return;
    }

    this.isAddressMutating = true;
    this.addressActionError = '';
    this.addressService.setDefaultAddress(addr.id).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        if (!this.isCurrentSession(sessionToken, sessionVersion)) {
          return;
        }

        this.isAddressMutating = false;
        this.loadAddresses(true);
        this.notificationService.show(
          `DEFAULT DESTINATION SET TO ${addr.addressType.toUpperCase()}.`,
          'success'
        );
      },
      error: (error: unknown) => {
        if (!this.isCurrentSession(sessionToken, sessionVersion)) {
          return;
        }

        this.isAddressMutating = false;
        const message = this.describeAddressMutationError(
          error,
          'Unable to update the default address. Please try again.'
        );
        this.addressActionError = message;
        this.notificationService.show(message, 'error');
      }
    });
  }

  confirmDeleteAddress(addr: Address): void {
    if (this.isAddressMutating || this.isSavingAddress) {
      return;
    }
    if (!confirm(`REMOVE ${addr.addressType.toUpperCase()} ADDRESS (${addr.fullName}) FROM SAVED COORDINATES?`)) {
      return;
    }

    const sessionToken = this.authService.getAccessToken();
    const sessionVersion = this.sessionVersion;
    if (!sessionToken) {
      this.notificationService.show('Your session has expired. Please sign in again.', 'error');
      return;
    }

    this.isAddressMutating = true;
    this.addressActionError = '';
    this.addressService.deleteAddress(addr.id).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        if (!this.isCurrentSession(sessionToken, sessionVersion)) {
          return;
        }

        this.isAddressMutating = false;
        if (this.editingAddressId === addr.id) {
          this.showAddressForm = false;
          this.editingAddressId = null;
          this.addressForm.reset();
        }
        this.loadAddresses(true);
        this.notificationService.show('ADDRESS REMOVED FROM DOSSIER.', 'info');
      },
      error: (error: unknown) => {
        if (!this.isCurrentSession(sessionToken, sessionVersion)) {
          return;
        }

        this.isAddressMutating = false;
        const message = this.describeAddressMutationError(
          error,
          'Failed to delete the address. Please try again.'
        );
        this.addressActionError = message;
        this.notificationService.show(message, 'error');
      }
    });
  }

  loadUserOrders(userEmail: string): void {
    this.isLoadingOrders = true;
    combineLatest([
      this.orderService.getOrdersByUser(userEmail),
      this.storeOrders$
    ]).pipe(take(1)).subscribe({
      next: ([apiOrders, storeOrders]) => {
        const storeUserOrders = (storeOrders || []).filter((o) => o.userEmail === userEmail);
        const map = new Map<string, Order>();
        [...storeUserOrders, ...(apiOrders || [])].forEach((ord) => map.set(ord.id, ord));
        this.userOrders = Array.from(map.values()).sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
        this.isLoadingOrders = false;
      },
      error: () => {
        this.storeOrders$.pipe(take(1)).subscribe((storeOrders) => {
          this.userOrders = (storeOrders || []).filter((o) => o.userEmail === userEmail);
          this.isLoadingOrders = false;
        });
      }
    });
  }

  onLogout(): void {
    this.clearSessionState();
    this.notificationService.show('SESSION TERMINATED. SIGNED OUT.', 'info');
    void this.router.navigate(['/login']);
  }

  private clearSessionState(): void {
    this.sessionVersion += 1;
    this.profile = null;
    this.isLoadingProfile = false;
    this.profileError = null;
    this.profileSubmitError = '';
    this.isEditingProfile = false;
    this.isSavingProfile = false;
    this.passwordSubmitted = false;
    this.isChangingPassword = false;
    this.passwordSubmitError = '';
    this.passwordForm.reset();
    this.profileForm.reset();
    this.addresses = [];
    this.isLoadingAddresses = false;
    this.addressError = null;
    this.addressActionError = '';
    this.showAddressForm = false;
    this.editingAddressId = null;
    this.isSavingAddress = false;
    this.isAddressMutating = false;
    this.addressForm.reset();
    this.authService.clearSession();
    this.cartService.clearCurrentUser();
    this.wishlistService.clearCurrentUser();
    this.store.dispatch(logout());
  }

  private isCurrentSession(sessionToken: string, sessionVersion: number): boolean {
    return sessionVersion === this.sessionVersion &&
      this.authService.hasAccessToken() &&
      this.authService.getAccessToken() === sessionToken;
  }

  private syncAuthenticatedUser(profile: CustomerProfile): void {
    this.currentUser$.pipe(
      take(1),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((currentUser) => {
      const verifiedUser: user = {
        ...(currentUser ?? { name: profile.name, email: profile.email }),
        id: profile.id,
        name: profile.name,
        email: profile.email,
        phone: profile.phoneNumber ?? undefined
      };
      this.authService.persistUser(verifiedUser);
      this.store.dispatch(hydrateAuth({ user: verifiedUser }));
    });
  }

  private describeAddressLoadError(error: unknown): string {
    const httpError = error as { status?: number; error?: { code?: string } };
    if (httpError?.status === 401 || httpError?.error?.code === 'INVALID_SESSION') {
      return 'Your session has expired. Please sign in again.';
    }
    if (httpError?.status === 0) {
      return 'Unable to reach the store. Please check your connection and retry.';
    }
    return 'Unable to load your saved addresses. Please try again.';
  }

  private describeAddressMutationError(error: unknown, fallback: string): string {
    const httpError = error as {
      status?: number;
      error?: { code?: string; detail?: string; errors?: Record<string, string[]> };
    };
    const validationMessage = this.extractValidationMessage(httpError?.error?.errors);
    if (validationMessage) {
      return validationMessage;
    }
    if (httpError?.status === 401 || httpError?.error?.code === 'INVALID_SESSION') {
      return 'Your session has expired. Please sign in again.';
    }
    if (httpError?.status === 404 || httpError?.error?.code === 'ADDRESS_NOT_FOUND') {
      return 'This address is no longer available. Please refresh your saved addresses.';
    }
    if (httpError?.status === 0) {
      return 'Unable to reach the store. Please check your connection.';
    }
    if (httpError?.status === 400 && httpError.error?.detail) {
      return httpError.error.detail;
    }
    return fallback;
  }

  private describeProfileLoadError(error: unknown): string {
    const httpError = error as { status?: number; error?: { code?: string } };
    if (httpError?.status === 401 || httpError?.error?.code === 'INVALID_SESSION') {
      return 'Your session has expired. Please sign in again.';
    }
    if (httpError?.status === 403) {
      return 'Your account is not permitted to access this profile.';
    }
    if (httpError?.status === 0) {
      return 'Unable to reach the store. Please check your connection.';
    }
    return 'Unable to load your profile. Please try again.';
  }

  private describeProfileMutationError(error: unknown): string {
    const httpError = error as {
      status?: number;
      error?: { code?: string; errors?: Record<string, string[]> };
    };
    const validationMessage = this.extractValidationMessage(httpError?.error?.errors);
    if (validationMessage) {
      return validationMessage;
    }
    if (httpError?.status === 401 || httpError?.error?.code === 'INVALID_SESSION') {
      return 'Your session has expired. Please sign in again.';
    }
    if (httpError?.status === 0) {
      return 'Unable to reach the store. Please check your connection.';
    }
    return 'Unable to update your profile. Please try again.';
  }

  private describePasswordError(error: unknown): string {
    const httpError = error as {
      status?: number;
      error?: {
        code?: string;
        detail?: string;
        errors?: Record<string, string[]>;
      };
    };
    if (httpError?.error?.code === 'INVALID_CURRENT_PASSWORD') {
      return 'Current password is incorrect.';
    }
    const validationMessage = this.extractValidationMessage(httpError?.error?.errors);
    if (validationMessage) {
      return validationMessage;
    }
    if (httpError?.status === 401 || httpError?.error?.code === 'INVALID_SESSION') {
      return 'Your session has expired. Please sign in again.';
    }
    if (httpError?.status === 0) {
      return 'Unable to reach the store. Please check your connection.';
    }
    if (httpError?.status === 400 && httpError.error?.detail) {
      return httpError.error.detail;
    }
    return 'Unable to change your password. Please try again.';
  }

  private extractValidationMessage(errors?: Record<string, string[]>): string {
    if (!errors) {
      return '';
    }
    for (const messages of Object.values(errors)) {
      if (Array.isArray(messages) && messages.length > 0) {
        return messages[0];
      }
    }
    return '';
  }
}

const passwordsMatchValidator: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  const password = control.get('newPassword')?.value;
  const confirmPassword = control.get('confirmPassword')?.value;
  return password === confirmPassword ? null : { passwordMismatch: true };
};

const passwordValidator: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  const value = String(control.value ?? '');
  if (!value) return { required: true };
  if (value.length < 8) return { minlength: true };
  if (value.length > 128) return { maxlength: true };
  if (!/[A-Z]/.test(value)) return { uppercase: true };
  if (!/[a-z]/.test(value)) return { lowercase: true };
  if (!/\d/.test(value)) return { number: true };
  return /[^A-Za-z0-9]/.test(value) ? null : { specialCharacter: true };
};
