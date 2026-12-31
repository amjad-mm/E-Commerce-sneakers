import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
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
import { environment } from '../../../environments/environment';
import { Products } from '../models/product.model';
import {
  WishlistApiResponse,
  WishlistContainsResponse,
  WishlistSnapshot
} from '../models/wishlist.model';
import * as WishlistActions from '../store/wishlist.actions';
import { WishlistState } from '../store/wishlist.reducer';
import {
  selectWishlistError,
  selectWishlistInitialized,
  selectWishlistIsLoading,
  selectWishlistIsMutating,
  selectWishlistProducts
} from '../store/wishlist.selectors';
import { AuthService } from './auth.service';

interface WishlistMutationCommand {
  sessionVersion: number;
  request: () => Observable<WishlistApiResponse>;
  subject: AsyncSubject<WishlistSnapshot>;
}

@Injectable({
  providedIn: 'root'
})
export class WishlistService {
  private readonly http = inject(HttpClient);
  private readonly store = inject(Store<{ wishlist: WishlistState }>);
  private readonly authService = inject(AuthService);
  private readonly wishlistUrl = `${environment.apiUrl}/wishlist`;

  private activeSessionKey: string | null = null;
  private sessionVersion = 0;
  private loadSerial = 0;
  private mutationCount = 0;
  private loadSubscription?: Subscription;
  private latestProducts: Products[] = [];

  private readonly mutationQueue = new Subject<WishlistMutationCommand>();

  readonly products$: Observable<Products[]>;
  readonly isLoading$: Observable<boolean>;
  readonly isMutating$: Observable<boolean>;
  readonly initialized$: Observable<boolean>;
  readonly error$: Observable<string | null>;

  constructor() {
    this.products$ = this.store.select(selectWishlistProducts);
    this.isLoading$ = this.store.select(selectWishlistIsLoading);
    this.isMutating$ = this.store.select(selectWishlistIsMutating);
    this.initialized$ = this.store.select(selectWishlistInitialized);
    this.error$ = this.store.select(selectWishlistError);

    this.products$.subscribe((products) => {
      this.latestProducts = products;
    });

    this.mutationQueue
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
    this.store.dispatch(WishlistActions.resetWishlist());
    this.loadCurrentWishlist();
  }

  clearCurrentUser(): void {
    this.sessionVersion += 1;
    this.cancelPendingLoad();
    this.activeSessionKey = null;
    this.store.dispatch(WishlistActions.resetWishlist());
  }

  refreshWishlist(): void {
    if (!this.activeSessionKey || this.mutationCount > 0) {
      return;
    }

    this.loadCurrentWishlist();
  }

  add(product: Products): Observable<WishlistSnapshot> {
    const productId = Number(product.id);
    if (!Number.isInteger(productId) || productId <= 0) {
      return this.immediateError('This product is not available.');
    }

    return this.enqueueMutation(() =>
      this.http.post<WishlistApiResponse>(`${this.wishlistUrl}/items`, { productId })
    );
  }

  remove(productId: string | number): Observable<WishlistSnapshot> {
    const numericProductId = Number(productId);
    if (!Number.isInteger(numericProductId) || numericProductId <= 0) {
      return this.immediateError('This product is not available.');
    }

    return this.enqueueMutation(() =>
      this.http.delete<WishlistApiResponse>(`${this.wishlistUrl}/items/${numericProductId}`)
    );
  }

  toggle(product: Products): Observable<WishlistSnapshot> {
    return this.isSaved(this.latestProducts, product.id)
      ? this.remove(product.id)
      : this.add(product);
  }

  contains(productId: string | number): Observable<boolean> {
    const numericProductId = Number(productId);
    if (!this.activeSessionKey) {
      return this.immediateBooleanError('Please sign in to view your wishlist.');
    }
    if (!Number.isInteger(numericProductId) || numericProductId <= 0) {
      return this.immediateBooleanError('This product is not available.');
    }

    return this.http
      .get<WishlistContainsResponse>(`${this.wishlistUrl}/contains/${numericProductId}`)
      .pipe(map((response) => response.isInWishlist));
  }

  isSaved(products: Products[], productId: string | number): boolean {
    return products.some((product) => String(product.id) === String(productId));
  }

  private loadCurrentWishlist(): void {
    if (!this.activeSessionKey) {
      return;
    }

    this.cancelPendingLoad();
    const sessionVersion = this.sessionVersion;
    const loadId = ++this.loadSerial;

    this.store.dispatch(WishlistActions.loadWishlist());
    this.loadSubscription = this.http.get<WishlistApiResponse>(this.wishlistUrl).subscribe({
      next: (response) => {
        if (sessionVersion !== this.sessionVersion || loadId !== this.loadSerial) {
          return;
        }

        this.store.dispatch(WishlistActions.loadWishlistSuccess({
          products: this.toProducts(response)
        }));
      },
      error: (error: unknown) => {
        if (sessionVersion !== this.sessionVersion || loadId !== this.loadSerial) {
          return;
        }

        this.store.dispatch(WishlistActions.loadWishlistFailure({
          error: this.describeError(error)
        }));
      }
    });
  }

  private enqueueMutation(request: () => Observable<WishlistApiResponse>): Observable<WishlistSnapshot> {
    const subject = new AsyncSubject<WishlistSnapshot>();

    if (!this.activeSessionKey) {
      subject.error(new Error('Please sign in to manage your wishlist.'));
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

  private executeMutation(command: WishlistMutationCommand): Observable<unknown> {
    if (command.sessionVersion !== this.sessionVersion) {
      this.mutationCount = Math.max(0, this.mutationCount - 1);
      command.subject.complete();
      return EMPTY;
    }

    this.store.dispatch(WishlistActions.wishlistMutationStarted());

    return command.request().pipe(
      map((response) => ({ products: this.toProducts(response) })),
      tap({
        next: (snapshot) => {
          if (command.sessionVersion !== this.sessionVersion) {
            command.subject.complete();
            return;
          }

          this.store.dispatch(WishlistActions.wishlistMutationSuccess({
            products: snapshot.products
          }));
          command.subject.next(snapshot);
          command.subject.complete();
        }
      }),
      catchError((error: unknown) => {
        if (command.sessionVersion === this.sessionVersion) {
          const message = this.describeError(error);
          this.store.dispatch(WishlistActions.wishlistMutationFailure({ error: message }));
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

  private toProducts(response: WishlistApiResponse): Products[] {
    return (response.items ?? []).map((item) => item.product);
  }

  private immediateError(message: string): Observable<WishlistSnapshot> {
    const subject = new AsyncSubject<WishlistSnapshot>();
    subject.error(new Error(message));
    return subject.asObservable();
  }

  private immediateBooleanError(message: string): Observable<boolean> {
    const subject = new AsyncSubject<boolean>();
    subject.error(new Error(message));
    return subject.asObservable();
  }

  private describeError(error: unknown): string {
    const httpError = error as HttpErrorResponse;
    const code = httpError?.error?.code;

    if (code === 'PRODUCT_NOT_FOUND') {
      return 'This product is no longer available.';
    }
    if (code === 'WISHLIST_BUSY' || code === 'WISHLIST_CONFLICT') {
      return 'Your wishlist changed while updating. Please try again.';
    }
    if (code === 'WISHLIST_ITEM_NOT_FOUND') {
      return 'This item is no longer in your wishlist.';
    }
    if (httpError?.status === 400) {
      return 'This product cannot be added to your wishlist.';
    }
    if (httpError?.status === 401) {
      return 'Your session has expired. Please sign in again.';
    }
    if (httpError?.status === 429) {
      return 'Too many wishlist updates. Please try again shortly.';
    }
    if (httpError?.status === 0) {
      return 'Unable to reach the store. Please check your connection.';
    }

    return 'Unable to update your wishlist. Please try again.';
  }
}
