import { Products } from './product.model';

export interface CartItem {
  product: Products;
  quantity: number;
}

export interface CartSnapshot {
  items: CartItem[];
  totalQuantity: number;
  subtotal: number;
  total: number;
}

export interface CartApiItem {
  product: Products;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface CartApiResponse {
  items: CartApiItem[];
  totalQuantity: number;
  subtotal: number;
  total: number;
}
