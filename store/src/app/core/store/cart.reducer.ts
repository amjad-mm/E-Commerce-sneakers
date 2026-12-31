import { createReducer, on } from '@ngrx/store';
import { CartSnapshot } from '../models/cart.model';
import * as CartActions from './cart.actions';

export interface CartState extends CartSnapshot {
  isLoading: boolean;
  pendingMutations: number;
  initialized: boolean;
  error: string | null;
}

export const initialCartState: CartState = {
  items: [],
  totalQuantity: 0,
  subtotal: 0,
  total: 0,
  isLoading: false,
  pendingMutations: 0,
  initialized: false,
  error: null
};

export const cartReducer = createReducer(
  initialCartState,
  on(CartActions.resetCart, () => ({ ...initialCartState })),
  on(CartActions.loadCart, (state) => ({
    ...state,
    isLoading: true,
    error: null
  })),
  on(CartActions.loadCartSuccess, (state, { cart }) => ({
    ...state,
    ...cart,
    isLoading: false,
    initialized: true,
    error: null
  })),
  on(CartActions.loadCartFailure, (state, { error }) => ({
    ...state,
    isLoading: false,
    error
  })),
  on(CartActions.cartMutationStarted, (state) => ({
    ...state,
    isLoading: false,
    pendingMutations: state.pendingMutations + 1,
    error: null
  })),
  on(CartActions.cartMutationSuccess, (state, { cart }) => ({
    ...state,
    ...cart,
    pendingMutations: Math.max(0, state.pendingMutations - 1),
    initialized: true,
    error: null
  })),
  on(CartActions.cartMutationFailure, (state, { error }) => ({
    ...state,
    pendingMutations: Math.max(0, state.pendingMutations - 1),
    error
  }))
);
