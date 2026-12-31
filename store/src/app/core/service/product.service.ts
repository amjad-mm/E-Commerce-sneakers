import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  ProductListResponse,
  ProductQuery,
  Products
} from '../models/product.model';

@Injectable({
  providedIn: 'root'
})
export class ProductService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/products`;

  getProductPage(query: ProductQuery = {}): Observable<ProductListResponse> {
    let params = new HttpParams();

    const search = query.search?.trim();
    if (search) {
      params = params.set('search', search);
    }

    const brand = query.brand?.trim();
    if (brand) {
      params = params.set('brand', brand);
    }

    if (query.categoryId != null) {
      params = params.set('categoryId', String(query.categoryId));
    }

    if (this.isValidPrice(query.minPrice)) {
      params = params.set('minPrice', String(query.minPrice));
    }

    if (this.isValidPrice(query.maxPrice)) {
      params = params.set('maxPrice', String(query.maxPrice));
    }

    const sort = query.sort ?? 'latest';
    if (sort === 'price-asc') {
      params = params.set('sortBy', 'price').set('sortOrder', 'asc');
    } else if (sort === 'price-desc') {
      params = params.set('sortBy', 'price').set('sortOrder', 'desc');
    } else {
      params = params.set('sortBy', 'id').set('sortOrder', 'desc');
    }

    const page = this.toPositiveInteger(query.page, 1);
    const pageSize = Math.min(100, this.toPositiveInteger(query.pageSize, 10));
    params = params.set('page', String(page)).set('pageSize', String(pageSize));

    return this.http.get<ProductListResponse>(this.apiUrl, { params });
  }

  getBrands(): Observable<string[]> {
    return this.http.get<string[]>(`${this.apiUrl}/brands`);
  }

  // Preserved for existing callers that only need the first page of products.
  getProducts(categoryId?: number): Observable<Products[]> {
    return this.getProductPage({ categoryId }).pipe(
      map((response) => response.data)
    );
  }

  getProductById(id: string | number): Observable<Products> {
    return this.http.get<Products>(`${this.apiUrl}/${id}`);
  }

  createProduct(product: Omit<Products, 'id'> | Products): Observable<Products> {
    // Strip manual ID so the API generates a unique database ID.
    const { id, ...cleanProduct } = product as Products;

    const payload = {
      ...cleanProduct,
      price: Number(cleanProduct.price) || 0,
      image: cleanProduct.image || (Array.isArray(cleanProduct.images) && cleanProduct.images[0]) || '/asset/products/product1.png',
      images: Array.isArray(cleanProduct.images) && cleanProduct.images.length > 0
        ? cleanProduct.images
        : [cleanProduct.image || '/asset/products/product1.png'],
      tag: cleanProduct.tag || '',
      theme: cleanProduct.theme || 'lime'
    };

    return this.http.post<Products>(this.apiUrl, payload);
  }

  // Alias for backward compatibility.
  createproduct(product: Omit<Products, 'id'> | Products): Observable<Products> {
    return this.createProduct(product);
  }

  updateProduct(id: string | number, product: Partial<Products>): Observable<Products> {
    const idStr = String(id);
    return this.http.put<Products>(`${this.apiUrl}/${idStr}`, product).pipe(
      catchError(() => {
        return this.http.patch<Products>(`${this.apiUrl}/${idStr}`, product);
      })
    );
  }

  deleteProduct(id: string | number): Observable<void> {
    const idStr = String(id);
    return this.http.delete<void>(`${this.apiUrl}/${idStr}`);
  }

  private isValidPrice(value: number | null | undefined): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
  }

  private toPositiveInteger(value: number | undefined, fallback: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return fallback;
    }

    return Math.max(1, Math.floor(value));
  }
}
