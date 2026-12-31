import { Products } from '../models/product.model';
import * as WishlistActions from './wishlist.actions';
import {
  initialWishlistState,
  wishlistReducer
} from './wishlist.reducer';
import {
  selectWishlistCount,
  selectWishlistError,
  selectWishlistIsMutating
} from './wishlist.selectors';

const PRODUCT: Products = {
  id: 1,
  name: 'Archive Runner',
  brand: 'SoleRaw',
  price: 4000,
  image: '/asset/products/product1.png',
  images: ['/asset/products/product1.png'],
  description: 'Archive product',
  category: 'Running',
  categoryId: 1,
  tag: 'DROP',
  sku: 'SR-001',
  weight: '300G',
  colorway: 'BLACK',
  spec: 'SPEC',
  theme: 'lime'
};

describe('wishlistReducer', () => {
  it('stores the server wishlist and count on successful load', () => {
    const state = wishlistReducer(
      initialWishlistState,
      WishlistActions.loadWishlistSuccess({ products: [PRODUCT] })
    );

    expect(state.products.length).toBe(1);
    expect(state.initialized).toBeTrue();
    expect(state.isLoading).toBeFalse();
    expect(selectWishlistCount.projector(state.products)).toBe(1);
  });

  it('tracks queued mutations and preserves products on failure', () => {
    let state = wishlistReducer(
      initialWishlistState,
      WishlistActions.loadWishlistSuccess({ products: [PRODUCT] })
    );
    state = wishlistReducer(state, WishlistActions.wishlistMutationStarted());
    state = wishlistReducer(state, WishlistActions.wishlistMutationStarted());
    expect(state.pendingMutations).toBe(2);
    expect(selectWishlistIsMutating.projector(state)).toBeTrue();

    state = wishlistReducer(
      state,
      WishlistActions.wishlistMutationFailure({ error: 'Wishlist changed concurrently' })
    );

    expect(state.pendingMutations).toBe(1);
    expect(state.products).toEqual([PRODUCT]);
    expect(selectWishlistError.projector(state)).toBe('Wishlist changed concurrently');
  });

  it('resets all user-specific state', () => {
    let state = wishlistReducer(
      initialWishlistState,
      WishlistActions.loadWishlistSuccess({ products: [PRODUCT] })
    );
    state = wishlistReducer(state, WishlistActions.resetWishlist());

    expect(state).toEqual(initialWishlistState);
  });
});
