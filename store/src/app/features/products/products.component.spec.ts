import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideMockStore } from '@ngrx/store/testing';
import { environment } from '../../../environments/environment';
import { ProductListResponse, Products } from '../../core/models/product.model';
import { ProductsComponent } from './products.component';

const PRODUCT: Products = {
  id: 1,
  name: 'Ultraboost Light',
  brand: 'Adidas',
  price: 18999,
  image: '/asset/products/product2.png',
  images: ['/asset/products/product2.png'],
  description: 'Performance runner',
  category: 'Running',
  categoryId: 1,
  tag: 'MAX CUSHIONING',
  sku: 'AD-HQ6339-WHT',
  weight: '293G',
  colorway: 'CLOUD WHITE',
  spec: 'LIGHT BOOST',
  theme: 'blue'
};

function createPage(
  overrides: Partial<ProductListResponse> = {}
): ProductListResponse {
  return {
    page: 1,
    pageSize: 12,
    totalCount: 0,
    totalPages: 0,
    data: [],
    ...overrides
  };
}

describe('ProductsComponent', () => {
  let fixture: ComponentFixture<ProductsComponent>;
  let component: ProductsComponent;
  let http: HttpTestingController;
  const apiUrl = environment.apiUrl;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ProductsComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore({
          initialState: {
            auth: { user: null, isAuthenticated: false },
            cart: { items: [] },
            wishlist: { products: [] }
          }
        })
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(ProductsComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
  });

  function flushInitialData(): void {
    http.expectOne(`${apiUrl}/categories`).flush([{ id: 1, name: 'Running' }]);
    http.expectOne(`${apiUrl}/products/brands`).flush(['Adidas', 'Puma']);
  }

  it('loads the first page with server-side defaults and shows loading then empty state', () => {
    expect(fixture.nativeElement.textContent).toContain('SYNCING CATALOGUE');
    expect(fixture.nativeElement.textContent).toContain('RETRIEVING ARCHIVE ALLOCATIONS');

    flushInitialData();

    const productRequest = http.expectOne((req) => req.url === `${apiUrl}/products`);
    expect(productRequest.request.params.get('sortBy')).toBe('id');
    expect(productRequest.request.params.get('sortOrder')).toBe('desc');
    expect(productRequest.request.params.get('page')).toBe('1');
    expect(productRequest.request.params.get('pageSize')).toBe('12');

    productRequest.flush(createPage());
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('NO PRODUCTS CURRENTLY AVAILABLE');
  });

  it('sends combined filters and sorting to the server in one request', () => {
    flushInitialData();
    http.expectOne((req) => req.url === `${apiUrl}/products`).flush(createPage());

    component.filterForm.setValue(
      {
        search: '  ultra  ',
        brand: 'Adidas',
        minPrice: '5000',
        maxPrice: '20000'
      },
      { emitEvent: false }
    );
    component.selectedCategoryId = 1;
    component.activeSort = 'price-asc';
    component.applyFormFilters();

    const request = http.expectOne((req) => req.url === `${apiUrl}/products`);
    expect(request.request.params.get('search')).toBe('ultra');
    expect(request.request.params.get('brand')).toBe('Adidas');
    expect(request.request.params.get('categoryId')).toBe('1');
    expect(request.request.params.get('minPrice')).toBe('5000');
    expect(request.request.params.get('maxPrice')).toBe('20000');
    expect(request.request.params.get('sortBy')).toBe('price');
    expect(request.request.params.get('sortOrder')).toBe('asc');
    expect(request.request.params.get('page')).toBe('1');

    request.flush(createPage());
  });

  it('blocks an invalid price range and shows a validation message', () => {
    flushInitialData();
    http.expectOne((req) => req.url === `${apiUrl}/products`).flush(createPage());

    component.filterForm.setValue(
      {
        search: '',
        brand: '',
        minPrice: '9000',
        maxPrice: '1000'
      },
      { emitEvent: false }
    );
    component.applyFormFilters();
    fixture.detectChanges();

    http.expectNone((req) => req.url === `${apiUrl}/products`);
    expect(fixture.nativeElement.textContent).toContain(
      'MINIMUM PRICE CANNOT EXCEED MAXIMUM PRICE'
    );
  });

  it('recovers from a failed request using retry', () => {
    flushInitialData();
    const failedRequest = http.expectOne((req) => req.url === `${apiUrl}/products`);
    failedRequest.flush('Server unavailable', {
      status: 500,
      statusText: 'Server Error'
    });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('CATALOGUE_SYNC // FAILED');

    const retryButton = fixture.nativeElement.querySelector(
      '.sr-empty-action'
    ) as HTMLButtonElement;
    retryButton.click();
    fixture.detectChanges();

    const retryRequest = http.expectOne((req) => req.url === `${apiUrl}/products`);
    expect(retryRequest.request.params.get('page')).toBe('1');
    retryRequest.flush(createPage({ totalCount: 1, totalPages: 1, data: [PRODUCT] }));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Ultraboost Light');
  });

  it('requests the selected server page without changing active filters', () => {
    flushInitialData();
    http.expectOne((req) => req.url === `${apiUrl}/products`).flush(
      createPage({ totalCount: 25, totalPages: 3, data: [PRODUCT] })
    );
    fixture.detectChanges();

    component.goToPage(2, 3);
    fixture.detectChanges();

    const secondPageRequest = http.expectOne(
      (req) => req.url === `${apiUrl}/products`
    );
    expect(secondPageRequest.request.params.get('page')).toBe('2');
    expect(secondPageRequest.request.params.get('sortBy')).toBe('id');
    expect(secondPageRequest.request.params.get('sortOrder')).toBe('desc');
    secondPageRequest.flush(
      createPage({ page: 2, totalCount: 25, totalPages: 3, data: [PRODUCT] })
    );
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('PAGE 2 / 3');
  });
});
