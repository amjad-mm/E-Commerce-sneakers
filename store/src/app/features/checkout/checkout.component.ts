import { AsyncPipe, CurrencyPipe } from '@angular/common';
import { Component, DestroyRef, OnDestroy, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import { combineLatest, switchMap, take } from 'rxjs';
import { Address, AddressRequest, ManualOrderAddress } from '../../core/models/address.model';
import { CartItem } from '../../core/models/cart.model';
import { Order } from '../../core/models/order.model';
import { AddressService } from '../../core/service/address.service';
import { CartService } from '../../core/service/cart.service';
import { NotificationService } from '../../core/service/notification.service';
import { OrderService } from '../../core/service/order.service';
import { SettingsService } from '../../core/service/settings.service';
import { AuthState } from '../../core/store/auth.reducer';
import { selectCurrentUser } from '../../core/store/auth.selectors';
import { CartState } from '../../core/store/cart.reducer';
import {
  selectCartError,
  selectCartIsLoading,
  selectCartItems,
  selectCartSubtotal
} from '../../core/store/cart.selectors';
import { placeOrder } from '../../core/store/order.actions';
import { OrderState } from '../../core/store/order.reducer';

@Component({
  selector: 'app-checkout',
  standalone: true,
  imports: [AsyncPipe, CurrencyPipe, ReactiveFormsModule, RouterLink],
  templateUrl: './checkout.component.html',
  styleUrl: './checkout.component.css'
})
export class CheckoutComponent implements OnInit, OnDestroy {
  private readonly store = inject(Store<{ auth: AuthState; cart: CartState; orders: OrderState }>);
  private readonly router = inject(Router);
  private readonly formBuilder = inject(FormBuilder);
  private readonly cartService = inject(CartService);
  private readonly orderService = inject(OrderService);
  private readonly addressService = inject(AddressService);
  private readonly notificationService = inject(NotificationService);
  private readonly settingsService = inject(SettingsService);
  private readonly destroyRef = inject(DestroyRef);
  private sessionVersion = 0;
  private pendingIdempotencyKey: string | null = null;

  readonly items$ = this.store.select(selectCartItems);
  readonly currentUser$ = this.store.select(selectCurrentUser);

  readonly checkoutForm = this.formBuilder.nonNullable.group({
    customerName: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
    phone: ['', [Validators.required, Validators.pattern(/^[0-9+() -]{7,20}$/)]],
    address: ['', [Validators.required, Validators.minLength(5), Validators.maxLength(200)]],
    city: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(60)]],
    state: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(60)]],
    pincode: ['', [Validators.required, Validators.pattern(/^\d{6}$/)]],
    paymentMethod: ['upi' as Order['paymentMethod'], Validators.required],
    saveAddressForFuture: [false]
  });

  savedAddresses: Address[] = [];
  selectedSavedAddress: Address | null = null;
  isLoadingAddresses = true;
  addressLoadError = '';
  isChangingAddress = false;
  isEnteringManualAddress = false;

  subtotal = 0;
  shippingFee = 0;
  standardShippingFee = 250;
  freeShippingThreshold = 10000;
  total = 0;
  isSubmitting = false;
  isCartLoading = true;
  cartError: string | null = null;
  errorMessage = '';

  constructor() {
    this.store.select(selectCartSubtotal).subscribe((subtotal) => {
      this.subtotal = subtotal;
      this.recalculateShipping();
    });

    this.store.select(selectCartIsLoading).subscribe((isLoading) => {
      this.isCartLoading = isLoading;
    });

    this.store.select(selectCartError).subscribe((error) => {
      this.cartError = error;
    });

    this.settingsService.settings$.subscribe((settings) => {
      if (settings?.shipping) {
        this.standardShippingFee = settings.shipping.standardShippingFee;
        this.freeShippingThreshold = settings.shipping.freeShippingThreshold;
        this.recalculateShipping();
      }
    });
  }

  private recalculateShipping(): void {
    if (this.subtotal === 0) {
      this.shippingFee = 0;
      this.total = 0;
      return;
    }
    if (this.subtotal >= this.freeShippingThreshold) {
      this.shippingFee = 0;
    } else {
      this.shippingFee = this.standardShippingFee;
    }
    this.total = this.subtotal + this.shippingFee;
  }

  ngOnInit(): void {
    this.currentUser$.pipe(take(1)).subscribe((currentUser) => {
      if (currentUser) {
        // Pre-fill recipient credentials
        this.checkoutForm.patchValue({
          customerName: currentUser.name || '',
          phone: currentUser.phone || ''
        });

        this.loadAddresses();
      } else {
        this.clearAddressState();
        this.isLoadingAddresses = false;
        this.isEnteringManualAddress = true;
      }
    });
  }

  ngOnDestroy(): void {
    this.sessionVersion += 1;
  }

  getAddressTypeLabel(addressType: Address['addressType']): string {
    if (addressType === 'Home') return '⌂ HOME';
    if (addressType === 'Work') return '🏢 WORK';
    return '⌖ OTHER';
  }

  loadAddresses(): void {
    const sessionVersion = this.sessionVersion;
    this.isLoadingAddresses = true;
    this.addressLoadError = '';

    this.addressService.getAddresses().pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: (addresses) => {
        if (sessionVersion !== this.sessionVersion) {
          return;
        }

        this.savedAddresses = addresses || [];
        this.isLoadingAddresses = false;
        this.addressLoadError = '';

        if (this.savedAddresses.length > 0) {
          const defaultAddr = this.savedAddresses.find((address) => address.isDefault) || this.savedAddresses[0];
          this.chooseSavedAddress(defaultAddr);
        } else {
          this.selectedSavedAddress = null;
          this.isEnteringManualAddress = true;
        }
      },
      error: (error: unknown) => {
        if (sessionVersion !== this.sessionVersion) {
          return;
        }

        this.savedAddresses = [];
        this.selectedSavedAddress = null;
        this.isLoadingAddresses = false;
        this.addressLoadError = this.describeAddressLoadError(error);
        this.isEnteringManualAddress = true;
      }
    });
  }

  retryLoadAddresses(): void {
    if (this.isLoadingAddresses) {
      return;
    }
    this.loadAddresses();
  }

  chooseSavedAddress(addr: Address): void {
    this.selectedSavedAddress = addr;
    this.isChangingAddress = false;
    this.isEnteringManualAddress = false;
    this.checkoutForm.patchValue({
      customerName: addr.fullName,
      phone: addr.phoneNumber,
      address: addr.addressLine1 +
        (addr.addressLine2 ? `, ${addr.addressLine2}` : '') +
        (addr.landmark ? ` (Near ${addr.landmark})` : ''),
      city: addr.city,
      state: addr.state,
      pincode: addr.postalCode
    });
  }

  openChangeAddress(): void {
    this.isChangingAddress = true;
  }

  switchToManualAddress(): void {
    this.selectedSavedAddress = null;
    this.isChangingAddress = false;
    this.isEnteringManualAddress = true;
    this.checkoutForm.patchValue({
      address: '',
      city: '',
      state: '',
      pincode: '',
      saveAddressForFuture: false
    });
  }

  cancelManualAddress(): void {
    if (this.savedAddresses.length > 0) {
      const defaultAddr = this.savedAddresses.find((address) => address.isDefault) || this.savedAddresses[0];
      this.chooseSavedAddress(defaultAddr);
    }
  }

  onImgError(event: Event): void {
    const target = event.target as HTMLImageElement;
    if (target) {
      target.src = '/asset/products/product1.png';
    }
  }

  submit(): void {
    if (this.isSubmitting) {
      return;
    }

    this.checkoutForm.markAllAsTouched();
    this.errorMessage = '';
    if (this.isCartLoading) {
      this.errorMessage = 'Your bag is still loading. Please wait.';
      return;
    }
    if (this.cartError) {
      this.errorMessage = 'Your bag could not be synchronized. Please return to the bag and retry.';
      return;
    }
    if (this.isLoadingAddresses) {
      this.errorMessage = 'Your saved addresses are still loading. Please wait.';
      return;
    }
    if (!this.isEnteringManualAddress && !this.selectedSavedAddress) {
      this.errorMessage = 'Please select a delivery address before continuing.';
      return;
    }
    if (this.checkoutForm.invalid) return;

    const sessionVersion = this.sessionVersion;
    this.isSubmitting = true;
    combineLatest([
      this.currentUser$,
      this.items$
    ]).pipe(take(1)).subscribe(([currentUser, items]) => {
      if (sessionVersion !== this.sessionVersion) {
        return;
      }

      if (!currentUser || items.length === 0) {
        this.errorMessage = items.length === 0 ? 'Your bag is empty.' : 'Please sign in before checkout.';
        this.isSubmitting = false;
        return;
      }

      const formValues = this.checkoutForm.getRawValue();
      const selectedAddress = this.isEnteringManualAddress ? null : this.selectedSavedAddress;

      if (!this.isEnteringManualAddress && !selectedAddress) {
        this.errorMessage = 'Please select a delivery address before continuing.';
        this.isSubmitting = false;
        return;
      }

      const manualAddress: ManualOrderAddress = {
        fullName: formValues.customerName.trim(),
        phoneNumber: formValues.phone.trim(),
        addressLine1: formValues.address.trim(),
        addressLine2: null,
        landmark: null,
        city: formValues.city.trim(),
        state: formValues.state.trim(),
        postalCode: formValues.pincode.trim(),
        country: 'India'
      };

      const orderBase: Order = {
        id: '',
        userEmail: currentUser.email,
        customerName: selectedAddress?.fullName ?? manualAddress.fullName,
        phone: selectedAddress?.phoneNumber ?? manualAddress.phoneNumber,
        deliveryAddress: selectedAddress
          ? this.formatSavedAddress(selectedAddress)
          : `${manualAddress.addressLine1}, ${manualAddress.city}, ${manualAddress.state} - ${manualAddress.postalCode}`,
        city: selectedAddress?.city ?? manualAddress.city,
        state: selectedAddress?.state ?? manualAddress.state,
        pincode: selectedAddress?.postalCode ?? manualAddress.postalCode,
        addressId: selectedAddress?.id,
        manualAddress: selectedAddress ? undefined : manualAddress,
        items: items as CartItem[],
        total: this.total,
        paymentMethod: formValues.paymentMethod,
        status: 'placed',
        createdAt: new Date().toISOString()
      };
      const idempotencyKey = this.getSubmissionIdempotencyKey();

      if (!selectedAddress && formValues.saveAddressForFuture) {
        const newAddressRequest: AddressRequest = {
          ...manualAddress,
          addressType: 'Home',
          isDefault: this.savedAddresses.length === 0
        };

        this.addressService.addAddress(newAddressRequest).pipe(
          take(1),
          switchMap((createdAddress) => {
            this.savedAddresses = [
              createdAddress,
              ...this.savedAddresses.map((address) => ({
                ...address,
                isDefault: createdAddress.isDefault ? false : address.isDefault
              }))
            ];
            return this.orderService.createOrder({
              ...orderBase,
              addressId: createdAddress.id,
              manualAddress: undefined
            }, idempotencyKey);
          })
        ).subscribe({
          next: (savedOrder) => {
            if (sessionVersion !== this.sessionVersion) {
              return;
            }
            this.handleOrderSuccess(savedOrder);
          },
          error: (error: unknown) => {
            if (sessionVersion !== this.sessionVersion) {
              return;
            }
            this.isSubmitting = false;
            this.errorMessage = this.describeOrderError(error);
          }
        });
        return;
      }

      this.orderService.createOrder(orderBase, idempotencyKey).subscribe({
        next: (savedOrder) => {
          if (sessionVersion !== this.sessionVersion) {
            return;
          }
          this.handleOrderSuccess(savedOrder);
        },
        error: (error: unknown) => {
          if (sessionVersion !== this.sessionVersion) {
            return;
          }
          this.isSubmitting = false;
          this.errorMessage = this.describeOrderError(error);
        }
      });
    });
  }

  private handleOrderSuccess(savedOrder: Order): void {
    this.store.dispatch(placeOrder({ order: savedOrder }));
    this.pendingIdempotencyKey = null;
    this.cartService.resetAfterOrderCompleted();
    this.isSubmitting = false;
    this.notificationService.show('ORDER AUTHORIZED & PLACED.', 'success');
    void this.router.navigate(['/order-success', savedOrder.id]);
  }

  private getSubmissionIdempotencyKey(): string {
    if (!this.pendingIdempotencyKey) {
      const cryptoApi = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
      this.pendingIdempotencyKey = cryptoApi && typeof cryptoApi.randomUUID === 'function'
        ? cryptoApi.randomUUID()
        : `order-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    }

    return this.pendingIdempotencyKey;
  }

  private formatSavedAddress(address: Address): string {
    const street = address.addressLine1 +
      (address.addressLine2 ? `, ${address.addressLine2}` : '') +
      (address.landmark ? ` (Near ${address.landmark})` : '');
    return `${street}, ${address.city}, ${address.state} - ${address.postalCode}, ${address.country}`;
  }

  private clearAddressState(): void {
    this.savedAddresses = [];
    this.selectedSavedAddress = null;
    this.addressLoadError = '';
    this.isChangingAddress = false;
  }

  private describeAddressLoadError(error: unknown): string {
    const httpError = error as { status?: number; error?: { code?: string } };
    if (httpError?.status === 401 || httpError?.error?.code === 'INVALID_SESSION') {
      return 'Your session has expired. Please sign in again.';
    }
    if (httpError?.status === 0) {
      return 'Unable to reach the store. Please check your connection and retry.';
    }
    return 'Unable to load your saved addresses. Please try again or enter a delivery address.';
  }

  private describeOrderError(error: unknown): string {
    const httpError = error as { status?: number; error?: { code?: string; detail?: string } };
    if (httpError?.error?.code === 'ADDRESS_NOT_FOUND') {
      return 'The selected delivery address is not available for this account. Please choose another address.';
    }
    if (httpError?.error?.code === 'CART_EMPTY') {
      return 'Your bag is empty or was already submitted. Please review your orders.';
    }
    if (httpError?.status === 400 && httpError.error?.detail) {
      return httpError.error.detail;
    }
    if (httpError?.status === 401) {
      return 'Your session has expired. Please sign in again.';
    }
    if (httpError?.status === 409 && httpError.error?.detail) {
      return httpError.error.detail;
    }
    if (httpError?.status === 429) {
      return 'Too many checkout attempts. Please wait briefly and try again.';
    }
    if (httpError?.status === 0) {
      return 'Unable to confirm the order response. Please retry; duplicate submission protection is active.';
    }
    return 'Unable to place your order. Please try again.';
  }
}
