import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { ProductListResponse } from '../models/product.model';
import { ProductService } from './product.service';

describe('ProductService', () => {
  let service: ProductService;
  let http: HttpTestingController;
  const productsUrl = `${environment.apiUrl}/products`;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        ProductService,
        provideHttpClient(),
        provideHttpClientTesting()
      ]
    });

    service = TestBed.inject(ProductService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('sends combined discovery filters, price sort and pagination', () => {
    const response: ProductListResponse = {
      page: 2,
      pageSize: 12,
      totalCount: 30,
      totalPages: 3,
      data: []
    };
    let actual: ProductListResponse | undefined;

    service.getProductPage({
      search: '  ultra  ',
      brand: 'Adidas',
      categoryId: 1,
      minPrice: 5000,
      maxPrice: 20000,
      sort: 'price-asc',
      page: 2,
      pageSize: 12
    }).subscribe((result) => {
      actual = result;
    });

    const request = http.expectOne((req) => req.url === productsUrl);
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('search')).toBe('ultra');
    expect(request.request.params.get('brand')).toBe('Adidas');
    expect(request.request.params.get('categoryId')).toBe('1');
    expect(request.request.params.get('minPrice')).toBe('5000');
    expect(request.request.params.get('maxPrice')).toBe('20000');
    expect(request.request.params.get('sortBy')).toBe('price');
    expect(request.request.params.get('sortOrder')).toBe('asc');
    expect(request.request.params.get('page')).toBe('2');
    expect(request.request.params.get('pageSize')).toBe('12');

    request.flush(response);
    expect(actual).toEqual(response);
  });

  it('maps latest sorting to id descending and omits empty filters', () => {
    service.getProductPage({ search: '   ', sort: 'latest' }).subscribe();

    const request = http.expectOne((req) => req.url === productsUrl);
    expect(request.request.params.has('search')).toBeFalse();
    expect(request.request.params.has('brand')).toBeFalse();
    expect(request.request.params.has('categoryId')).toBeFalse();
    expect(request.request.params.has('minPrice')).toBeFalse();
    expect(request.request.params.has('maxPrice')).toBeFalse();
    expect(request.request.params.get('sortBy')).toBe('id');
    expect(request.request.params.get('sortOrder')).toBe('desc');
    expect(request.request.params.get('page')).toBe('1');
    expect(request.request.params.get('pageSize')).toBe('10');
    request.flush({ page: 1, pageSize: 10, totalCount: 0, totalPages: 0, data: [] });
  });

  it('maps high-to-low price sorting', () => {
    service.getProductPage({ sort: 'price-desc' }).subscribe();

    const request = http.expectOne((req) => req.url === productsUrl);
    expect(request.request.params.get('sortBy')).toBe('price');
    expect(request.request.params.get('sortOrder')).toBe('desc');
    request.flush({ page: 1, pageSize: 10, totalCount: 0, totalPages: 0, data: [] });
  });

  it('loads distinct brand options from the dedicated endpoint', () => {
    let brands: string[] | undefined;

    service.getBrands().subscribe((result) => {
      brands = result;
    });

    const request = http.expectOne(`${productsUrl}/brands`);
    expect(request.request.method).toBe('GET');
    request.flush(['Adidas', 'Nike', 'Puma']);
    expect(brands).toEqual(['Adidas', 'Nike', 'Puma']);
  });
});
