import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Store } from '@ngrx/store';
import {
  AsyncSubject,
  EMPTY,
  Observable,
  Subject,
  Subscription,
  catchError,
  concatMap,
  finalize,
  map,
  tap
} from 'rxjs';
import { Products } from '../models/product.model';
import {
  CartApiResponse,
  CartItem,
  CartSnapshot
} from '../models/cart.model';
import * as CartActions from '../store/cart.actions';
import { CartState } from '../store/cart.reducer';
import {
  selectCartError,
  selectCartInitialized,
  selectCartIsLoading,
  selectCartIsMutating,
  selectCartItems,
  selectCartSubtotal,
  selectCartTotal,
  selectCartItemCount
} from '../store/cart.selectors';
import { MAX_ITEM_QUANTITY } from '../constants/commerce.constants';
import { AuthService } from './auth.service';
import { environment } from '../../../environments/environment';

export type { CartItem } from '../models/cart.model';

interface CartMutationCommand {
  sessionVersion: number;
  request: () => Observable<CartApiResponse>;
  subject: AsyncSubject<CartSnapshot>;
}

@Injectable({
  providedIn: 'root'
})
export class CartService {
  private readonly http = inject(HttpClient);
  private readonly store = inject(Store<{ cart: CartState }>);
  private readonly authService = inject(AuthService);
  private readonly cartUrl = `${environment.apiUrl}/cart`;

  private activeSessionKey: string | null = null;
  private sessionVersion = 0;
  private loadSerial = 0;
  private mutationCount = 0;
  private loadSubscription?: Subscription;

  private readonly mutationQueue = new Subject<CartMutationCommand>();
  private readonly mutationSubscription: Subscription;

  readonly items$: Observable<CartItem[]>;
  readonly totalQuantity$: Observable<number>;
  readonly subtotal$: Observable<number>;
  readonly total$: Observable<number>;
  readonly isLoading$: Observable<boolean>;
  readonly isMutating$: Observable<boolean>;
  readonly initialized$: Observable<boolean>;
  readonly error$: Observable<string | null>;

  constructor() {
    this.items$ = this.store.select(selectCartItems);
    this.totalQuantity$ = this.store.select(selectCartItemCount);
    this.subtotal$ = this.store.select(selectCartSubtotal);
    this.total$ = this.store.select(selectCartTotal);
    this.isLoading$ = this.store.select(selectCartIsLoading);
    this.isMutating$ = this.store.select(selectCartIsMutating);
    this.initialized$ = this.store.select(selectCartInitialized);
    this.error$ = this.store.select(selectCartError);

    this.mutationSubscription = this.mutationQueue
      .pipe(concatMap((command) => this.executeMutation(command)))
      .subscribe();
  }

  setUser(email: string | null): void {
    if (!email || !this.authService.hasAccessToken()) {
      this.clearCurrentUser();
      return;
    }

    const token = this.authService.getAccessToken() ?? '';
    const sessionKey = `${email.trim().toLowerCase()}\u0000${token}`;
    if (sessionKey === this.activeSessionKey) {
      return;
    }

    this.cancelPendingLoad();
    this.sessionVersion += 1;
    this.activeSessionKey = sessionKey;
    this.store.dispatch(CartActions.resetCart());
    this.loadCurrentCart();
  }

  clearCurrentUser(): void {
    this.sessionVersion += 1;
    this.cancelPendingLoad();
    this.activeSessionKey = null;
    this.store.dispatch(CartActions.resetCart());
  }

  refreshCart(): void {
    if (!this.activeSessionKey || this.mutationCount > 0) {
      return;
    }

    this.loadCurrentCart();
  }

  addToCart(product: Products, quantity = 1): Observable<CartSnapshot> {
    const productId = Number(product.id);
    if (!Number.isInteger(productId) || productId <= 0) {
      return this.immediateError('This product is not available.');
    }

    const normalizedQuantity = Math.max(1, Math.floor(quantity || 1));
    return this.enqueueMutation(() =>
      this.http.post<CartApiResponse>(`${this.cartUrl}/items`, {
        productId,
        quantity: normalizedQuantity
      })
    );
  }

  updateQuantity(productId: string | number, quantity: number): Observable<CartSnapshot> {
    const normalizedQuantity = Math.floor(quantity);
    if (normalizedQuantity <= 0) {
      return this.removeFromCart(productId);
    }

    const numericProductId = Number(productId);
    if (!Number.isInteger(numericProductId) || numericProductId <= 0) {
      return this.immediateError('This product is not available.');
    }

    return this.enqueueMutation(() =>
      this.http.put<CartApiResponse>(`${this.cartUrl}/items/${numericProductId}`, {
        quantity: normalizedQuantity
      })
    );
  }

  removeFromCart(productId: string | number): Observable<CartSnapshot> {
    const numericProductId = Number(productId);
    if (!Number.isInteger(numericProductId) || numericProductId <= 0) {
      return this.immediateError('This product is not available.');
    }

    return this.enqueueMutation(() =>
      this.http.delete<CartApiResponse>(`${this.cartUrl}/items/${numericProductId}`)
    );
  }

  clearCart(): Observable<CartSnapshot> {
    return this.enqueueMutation(() =>
      this.http.delete<CartApiResponse>(this.cartUrl)
    );
  }

  /**
   * The backend clears the cart in the same transaction that persists the
   * order. Once checkout succeeds, mirror that server state locally without
   * issuing a second clear request or waiting for another network round-trip.
   */
  resetAfterOrderCompleted(): void {
    this.sessionVersion += 1;
    this.cancelPendingLoad();
    this.mutationCount = 0;
    this.store.dispatch(CartActions.loadCartSuccess({
      cart: {
        items: [],
        totalQuantity: 0,
        subtotal: 0,
        total: 0
      }
    }));
  }

  getTotalQuantity(items: CartItem[]): number {
    return items.reduce((total, item) => total + item.quantity, 0);
  }

  getSubtotal(items: CartItem[]): number {
    return items.reduce((total, item) => total + item.product.price * item.quantity, 0);
  }

  get maxItemQuantity(): number {
    return MAX_ITEM_QUANTITY;
  }

  private loadCurrentCart(): void {
    if (!this.activeSessionKey) {
      return;
    }

    this.cancelPendingLoad();
    const sessionVersion = this.sessionVersion;
    const loadId = ++this.loadSerial;

    this.store.dispatch(CartActions.loadCart());
    this.loadSubscription = this.http.get<CartApiResponse>(this.cartUrl).subscribe({
      next: (response) => {
        if (sessionVersion !== this.sessionVersion || loadId !== this.loadSerial) {
          return;
        }

        this.store.dispatch(CartActions.loadCartSuccess({
          cart: this.toSnapshot(response)
        }));
      },
      error: (error: unknown) => {
        if (sessionVersion !== this.sessionVersion || loadId !== this.loadSerial) {
          return;
        }

        this.store.dispatch(CartActions.loadCartFailure({
          error: this.describeError(error)
        }));
      }
    });
  }

  private enqueueMutation(request: () => Observable<CartApiResponse>): Observable<CartSnapshot> {
    const subject = new AsyncSubject<CartSnapshot>();

    if (!this.activeSessionKey) {
      subject.error(new Error('Please sign in to manage your bag.'));
      return subject.asObservable();
    }

    this.cancelPendingLoad();
    this.mutationCount += 1;
    this.mutationQueue.next({
      sessionVersion: this.sessionVersion,
      request,
      subject
    });

    return subject.asObservable();
  }

  private executeMutation(command: CartMutationCommand): Observable<unknown> {
    if (command.sessionVersion !== this.sessionVersion) {
      this.mutationCount = Math.max(0, this.mutationCount - 1);
      command.subject.complete();
      return EMPTY;
    }

    this.store.dispatch(CartActions.cartMutationStarted());

    return command.request().pipe(
      map((response) => this.toSnapshot(response)),
      tap({
        next: (snapshot) => {
          if (command.sessionVersion !== this.sessionVersion) {
            command.subject.complete();
            return;
          }

          this.store.dispatch(CartActions.cartMutationSuccess({ cart: snapshot }));
          command.subject.next(snapshot);
          command.subject.complete();
        }
      }),
      catchError((error: unknown) => {
        if (command.sessionVersion === this.sessionVersion) {
          const message = this.describeError(error);
          this.store.dispatch(CartActions.cartMutationFailure({ error: message }));
          command.subject.error(new Error(message));
        } else {
          command.subject.complete();
        }

        return EMPTY;
      }),
      finalize(() => {
        this.mutationCount = Math.max(0, this.mutationCount - 1);
      })
    );
  }

  private cancelPendingLoad(): void {
    this.loadSerial += 1;
    if (this.loadSubscription && !this.loadSubscription.closed) {
      this.loadSubscription.unsubscribe();
    }
    this.loadSubscription = undefined;
  }

  private toSnapshot(response: CartApiResponse): CartSnapshot {
    const items: CartItem[] = (response.items ?? []).map((item) => ({
      product: item.product,
      quantity: item.quantity
    }));

    const fallbackQuantity = items.reduce((total, item) => total + item.quantity, 0);

    return {
      items,
      totalQuantity: Number.isFinite(Number(response.totalQuantity))
        ? Number(response.totalQuantity)
        : fallbackQuantity,
      subtotal: Number.isFinite(Number(response.subtotal))
        ? Number(response.subtotal)
        : 0,
      total: Number.isFinite(Number(response.total))
        ? Number(response.total)
        : 0
    };
  }

  private immediateError(message: string): Observable<CartSnapshot> {
    const subject = new AsyncSubject<CartSnapshot>();
    subject.error(new Error(message));
    return subject.asObservable();
  }

  private describeError(error: unknown): string {
    const httpError = error as HttpErrorResponse;
    const code = httpError?.error?.code;

    if (code === 'PRODUCT_NOT_FOUND') {
      return 'This product is no longer available.';
    }
    if (code === 'CART_ITEM_NOT_FOUND') {
      return 'This item is no longer in your bag.';
    }
    if (code === 'QUANTITY_LIMIT_EXCEEDED') {
      return `A maximum of ${MAX_ITEM_QUANTITY} units is allowed per item.`;
    }
    if (code === 'CART_BUSY' || code === 'CART_CONFLICT') {
      return 'Your bag changed while updating. Please try again.';
    }
    if (code === 'INVALID_QUANTITY' || httpError?.status === 400) {
      return `Choose a quantity between 1 and ${MAX_ITEM_QUANTITY}.`;
    }
    if (httpError?.status === 401) {
      return 'Your session has expired. Please sign in again.';
    }
    if (httpError?.status === 429) {
      return 'Too many bag updates. Please try again shortly.';
    }
    if (httpError?.status === 0) {
      return 'Unable to reach the store. Please check your connection.';
    }

    return 'Unable to update your bag. Please try again.';
  }
}
