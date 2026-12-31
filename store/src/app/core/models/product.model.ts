export interface Products {
  id: string | number;
  name: string;
  brand: string;
  price: number;
  image: string;
  images?: string[];
  description: string;

  category: string;
  categoryId?: number | null;

  tag: string;
  sku: string;
  weight: string;
  colorway: string;
  spec: string;

  theme: 'lime' | 'blue' | 'peach' | 'dark' | 'purple';
}

export interface ProductListResponse {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  data: Products[];
}

export type ProductSort = 'latest' | 'price-asc' | 'price-desc';

export interface ProductQuery {
  search?: string;
  brand?: string;
  categoryId?: number | null;
  minPrice?: number | null;
  maxPrice?: number | null;
  sort?: ProductSort;
  page?: number;
  pageSize?: number;
}