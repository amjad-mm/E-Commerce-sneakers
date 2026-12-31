import { createAction, props } from '@ngrx/store';
import { Products } from '../models/product.model';

export const resetWishlist = createAction('[Wishlist] Reset');

export const loadWishlist = createAction('[Wishlist] Load Wishlist');
export const loadWishlistSuccess = createAction(
  '[Wishlist] Load Wishlist Success',
  props<{ products: Products[] }>()
);
export const loadWishlistFailure = createAction(
  '[Wishlist] Load Wishlist Failure',
  props<{ error: string }>()
);

export const wishlistMutationStarted = createAction('[Wishlist] Mutation Started');
export const wishlistMutationSuccess = createAction(
  '[Wishlist] Mutation Success',
  props<{ products: Products[] }>()
);
export const wishlistMutationFailure = createAction(
  '[Wishlist] Mutation Failure',
  props<{ error: string }>()
);
