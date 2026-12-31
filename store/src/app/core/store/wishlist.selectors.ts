import { createFeatureSelector, createSelector } from '@ngrx/store';
import { WishlistState } from './wishlist.reducer';

export const selectWishlistState = createFeatureSelector<WishlistState>('wishlist');

export const selectWishlistProducts = createSelector(
  selectWishlistState,
  (state) => state.products
);

export const selectWishlistCount = createSelector(
  selectWishlistProducts,
  (products) => products.length
);

export const selectWishlistIsLoading = createSelector(
  selectWishlistState,
  (state) => state.isLoading
);

export const selectWishlistIsMutating = createSelector(
  selectWishlistState,
  (state) => state.pendingMutations > 0
);

export const selectWishlistInitialized = createSelector(
  selectWishlistState,
  (state) => state.initialized
);

export const selectWishlistError = createSelector(
  selectWishlistState,
  (state) => state.error
);
