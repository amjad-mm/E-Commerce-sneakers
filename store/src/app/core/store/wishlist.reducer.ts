import { createReducer, on } from '@ngrx/store';
import { Products } from '../models/product.model';
import * as WishlistActions from './wishlist.actions';

export interface WishlistState {
  products: Products[];
  isLoading: boolean;
  pendingMutations: number;
  initialized: boolean;
  error: string | null;
}

export const initialWishlistState: WishlistState = {
  products: [],
  isLoading: false,
  pendingMutations: 0,
  initialized: false,
  error: null
};

export const wishlistReducer = createReducer(
  initialWishlistState,
  on(WishlistActions.resetWishlist, () => ({ ...initialWishlistState })),
  on(WishlistActions.loadWishlist, (state) => ({
    ...state,
    isLoading: true,
    error: null
  })),
  on(WishlistActions.loadWishlistSuccess, (state, { products }) => ({
    ...state,
    products,
    isLoading: false,
    initialized: true,
    error: null
  })),
  on(WishlistActions.loadWishlistFailure, (state, { error }) => ({
    ...state,
    isLoading: false,
    error
  })),
  on(WishlistActions.wishlistMutationStarted, (state) => ({
    ...state,
    isLoading: false,
    pendingMutations: state.pendingMutations + 1,
    error: null
  })),
  on(WishlistActions.wishlistMutationSuccess, (state, { products }) => ({
    ...state,
    products,
    pendingMutations: Math.max(0, state.pendingMutations - 1),
    initialized: true,
    error: null
  })),
  on(WishlistActions.wishlistMutationFailure, (state, { error }) => ({
    ...state,
    pendingMutations: Math.max(0, state.pendingMutations - 1),
    error
  }))
);
