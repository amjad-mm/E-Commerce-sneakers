import { createFeatureSelector, createSelector } from '@ngrx/store';
import { CartState } from './cart.reducer';

export const selectCartState = createFeatureSelector<CartState>('cart');

export const selectCartItems = createSelector(
  selectCartState,
  (state) => state.items
);

export const selectCartItemCount = createSelector(
  selectCartState,
  (state) => state.totalQuantity
);

export const selectCartSubtotal = createSelector(
  selectCartState,
  (state) => state.subtotal
);

export const selectCartTotal = createSelector(
  selectCartState,
  (state) => state.total
);

export const selectCartIsLoading = createSelector(
  selectCartState,
  (state) => state.isLoading
);

export const selectCartIsMutating = createSelector(
  selectCartState,
  (state) => state.pendingMutations > 0
);

export const selectCartInitialized = createSelector(
  selectCartState,
  (state) => state.initialized
);

export const selectCartError = createSelector(
  selectCartState,
  (state) => state.error
);
