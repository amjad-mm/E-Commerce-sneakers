import { createAction, props } from '@ngrx/store';
import { CartSnapshot } from '../models/cart.model';

export const resetCart = createAction('[Cart] Reset');

export const loadCart = createAction('[Cart] Load Cart');
export const loadCartSuccess = createAction(
  '[Cart] Load Cart Success',
  props<{ cart: CartSnapshot }>()
);
export const loadCartFailure = createAction(
  '[Cart] Load Cart Failure',
  props<{ error: string }>()
);

export const cartMutationStarted = createAction('[Cart] Mutation Started');
export const cartMutationSuccess = createAction(
  '[Cart] Mutation Success',
  props<{ cart: CartSnapshot }>()
);
export const cartMutationFailure = createAction(
  '[Cart] Mutation Failure',
  props<{ error: string }>()
);
