import { CartSnapshot } from '../models/cart.model';
import * as CartActions from './cart.actions';
import {
  cartReducer,
  initialCartState
} from './cart.reducer';

const SNAPSHOT: CartSnapshot = {
  items: [],
  totalQuantity: 3,
  subtotal: 18000,
  total: 18000
};

describe('cartReducer', () => {
  it('stores server totals on successful load', () => {
    const state = cartReducer(
      initialCartState,
      CartActions.loadCartSuccess({ cart: SNAPSHOT })
    );

    expect(state.totalQuantity).toBe(3);
    expect(state.subtotal).toBe(18000);
    expect(state.initialized).toBeTrue();
    expect(state.isLoading).toBeFalse();
  });

  it('tracks queued mutations without mutating items on failure', () => {
    let state = cartReducer(
      initialCartState,
      CartActions.loadCartSuccess({ cart: SNAPSHOT })
    );
    state = cartReducer(state, CartActions.cartMutationStarted());
    state = cartReducer(state, CartActions.cartMutationStarted());
    expect(state.pendingMutations).toBe(2);

    state = cartReducer(
      state,
      CartActions.cartMutationFailure({ error: 'Quantity limit exceeded' })
    );

    expect(state.pendingMutations).toBe(1);
    expect(state.items).toEqual(SNAPSHOT.items);
    expect(state.subtotal).toBe(18000);
    expect(state.error).toBe('Quantity limit exceeded');
  });

  it('resets all user-specific state', () => {
    let state = cartReducer(
      initialCartState,
      CartActions.loadCartSuccess({ cart: SNAPSHOT })
    );
    state = cartReducer(state, CartActions.resetCart());

    expect(state).toEqual(initialCartState);
  });
});
