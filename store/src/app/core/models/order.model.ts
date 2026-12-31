import { CartItem } from './cart.model';
import { ManualOrderAddress } from './address.model';

export type OrderStatus = 'placed' | 'processing' | 'shipped' | 'delivered' | 'cancelled';
export type OrderPaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded';
export type OrderPaymentMethod = 'cash-on-delivery' | 'online-payment' | 'upi' | 'card';

export interface OrderItem extends CartItem {
  id?: number;
  productId?: number | null;
  productName?: string;
  brand?: string;
  sku?: string;
  image?: string;
  unitPrice?: number;
  lineTotal?: number;
}

export interface Order {
  id: string;
  orderNumber?: string;
  userId?: string | number;
  userEmail: string;
  customerName: string;
  phone: string;
  deliveryAddress: string;
  city?: string;
  state?: string;
  pincode?: string;
  addressId?: number;
  manualAddress?: ManualOrderAddress;
  items: OrderItem[];
  subtotal?: number;
  shippingCharge?: number;
  total: number;
  paymentMethod: OrderPaymentMethod;
  paymentStatus?: OrderPaymentStatus;
  status: OrderStatus;
  createdAt: string;
}

export interface PagedOrders {
  items: Order[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
}
