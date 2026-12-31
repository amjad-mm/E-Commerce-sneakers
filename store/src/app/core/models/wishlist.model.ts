import { Products } from './product.model';

export interface WishlistSnapshot {
  products: Products[];
}

export interface WishlistApiItem {
  product: Products;
  createdAt: string;
}

export interface WishlistApiResponse {
  items: WishlistApiItem[];
  totalItems: number;
}

export interface WishlistContainsResponse {
  productId: number;
  isInWishlist: boolean;
}
