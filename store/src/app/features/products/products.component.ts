import { AsyncPipe, CurrencyPipe, UpperCasePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import {
  BehaviorSubject,
  Observable,
  catchError,
  concat,
  debounceTime,
  map,
  of,
  switchMap
} from 'rxjs';
import { Category } from '../../core/models/category.model';
import {
  ProductListResponse,
  ProductQuery,
  ProductSort,
  Products
} from '../../core/models/product.model';
import { CategoryService } from '../../core/service/category.service';
import { ProductService } from '../../core/service/product.service';
import { AuthState } from '../../core/store/auth.reducer';
import { selectCurrentUser } from '../../core/store/auth.selectors';
import { ProductDetailsComponent } from '../product-details/product-details.component';

interface DiscoveryFilters {
  search: string;
  brand: string;
  categoryId: number | null;
  minPrice: number | null;
  maxPrice: number | null;
  sort: ProductSort;
}

export interface ProductDiscoveryResult {
  status: 'loading' | 'success' | 'error';
  query: ProductQuery;
  products: Products[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  errorMessage: string;
}

type ParsedPrice = number | null | 'invalid';

const PAGE_SIZE = 12;

const DEFAULT_FILTERS: DiscoveryFilters = {
  search: '',
  brand: '',
  categoryId: null,
  minPrice: null,
  maxPrice: null,
  sort: 'latest'
};

@Component({
  selector: 'app-products',
  standalone: true,
  imports: [
    ProductDetailsComponent,
    RouterLink,
    AsyncPipe,
    CurrencyPipe,
    UpperCasePipe,
    ReactiveFormsModule
  ],
  templateUrl: './products.component.html',
  styleUrl: './products.component.css'
})
export class ProductsComponent implements OnInit {
  private readonly productService = inject(ProductService);
  private readonly categoryService = inject(CategoryService);
  private readonly router = inject(Router);
  private readonly store = inject(Store<{ auth: AuthState }>);
  private readonly formBuilder = inject(FormBuilder);

  readonly currentUser$ = this.store.select(selectCurrentUser);

  readonly filterForm = this.formBuilder.nonNullable.group({
    search: [''],
    brand: [''],
    minPrice: [''],
    maxPrice: ['']
  });

  readonly skeletonSlots = [1, 2, 3, 4, 5, 6, 7, 8];

  categories: Category[] = [];
  brands: string[] = [];
  selectedCategoryId: number | null = null;
  activeSort: ProductSort = 'latest';

  isLoadingCategories = false;
  categoryError = '';
  isLoadingBrands = false;
  brandsError = '';
  priceError = '';

  private currentQuery: ProductQuery = this.buildQuery(DEFAULT_FILTERS, 1);
  private currentQueryKey = this.serializeQuery(this.currentQuery);
  private readonly queryState = new BehaviorSubject<ProductQuery>(this.currentQuery);

  readonly result$: Observable<ProductDiscoveryResult> = this.queryState.pipe(
    switchMap((query) =>
      concat(
        of(this.createLoadingResult(query)),
        this.productService.getProductPage(query).pipe(
          map((response) => this.createSuccessResult(response, query)),
          catchError((error: unknown) =>
            of(this.createErrorResult(query, error))
          )
        )
      )
    )
  );

  constructor() {
    this.filterForm.valueChanges
      .pipe(debounceTime(350), takeUntilDestroyed())
      .subscribe(() => this.applyFormFilters());
  }

  ngOnInit(): void {
    this.loadCategories();
    this.loadBrands();
  }

  loadCategories(): void {
    this.isLoadingCategories = true;
    this.categoryError = '';

    this.categoryService.getCategories().subscribe({
      next: (categories) => {
        this.categories = Array.isArray(categories) ? categories : [];
        this.isLoadingCategories = false;
      },
      error: () => {
        this.categories = [];
        this.categoryError = 'CATEGORIES UNAVAILABLE.';
        this.isLoadingCategories = false;
      }
    });
  }

  loadBrands(): void {
    this.isLoadingBrands = true;
    this.brandsError = '';

    this.productService.getBrands().subscribe({
      next: (brands) => {
        const normalized = (Array.isArray(brands) ? brands : [])
          .map((brand) => String(brand).trim())
          .filter((brand) => brand.length > 0);
        this.brands = Array.from(new Set(normalized));
        this.isLoadingBrands = false;
      },
      error: () => {
        this.brands = [];
        this.brandsError = 'BRANDS UNAVAILABLE.';
        this.isLoadingBrands = false;
      }
    });
  }

  applyFormFilters(): void {
    const values = this.filterForm.getRawValue();
    const minPrice = this.parsePrice(values.minPrice);
    const maxPrice = this.parsePrice(values.maxPrice);

    if (minPrice === 'invalid' || maxPrice === 'invalid') {
      this.priceError = 'ENTER A VALID NON-NEGATIVE PRICE.';
      return;
    }

    if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
      this.priceError = 'MINIMUM PRICE CANNOT EXCEED MAXIMUM PRICE.';
      return;
    }

    this.priceError = '';
    this.setQuery(
      this.buildQuery(
        {
          search: values.search.trim(),
          brand: values.brand,
          categoryId: this.selectedCategoryId,
          minPrice,
          maxPrice,
          sort: this.activeSort
        },
        1
      )
    );
  }

  clearSearch(): void {
    this.filterForm.controls.search.setValue('');
    this.applyFormFilters();
  }

  selectCategory(categoryId: number | null): void {
    if (this.selectedCategoryId === categoryId) {
      return;
    }

    this.selectedCategoryId = categoryId;
    this.applyFormFilters();
  }

  setSort(sort: ProductSort): void {
    if (this.activeSort === sort) {
      return;
    }

    this.activeSort = sort;
    this.applyFormFilters();
  }

  resetFilters(): void {
    this.filterForm.reset(
      { search: '', brand: '', minPrice: '', maxPrice: '' },
      { emitEvent: false }
    );
    this.selectedCategoryId = null;
    this.activeSort = 'latest';
    this.priceError = '';
    this.setQuery(this.buildQuery(DEFAULT_FILTERS, 1));
  }

  goToPage(page: number, totalPages: number): void {
    const targetPage = Math.min(Math.max(1, Math.floor(page)), Math.max(1, totalPages));

    if (targetPage === (this.currentQuery.page ?? 1)) {
      return;
    }

    this.setQuery({ ...this.currentQuery, page: targetPage });
  }

  retry(): void {
    this.queryState.next({ ...this.currentQuery });
  }

  hasActiveFilters(query: ProductQuery): boolean {
    return Boolean(
      query.search ||
        query.brand ||
        query.categoryId != null ||
        query.minPrice != null ||
        query.maxPrice != null
    );
  }

  getPageNumbers(currentPage: number, totalPages: number): number[] {
    if (totalPages <= 0) {
      return [];
    }

    const visibleCount = Math.min(5, totalPages);
    const half = Math.floor(visibleCount / 2);
    let start = Math.max(1, currentPage - half);
    const end = Math.min(totalPages, start + visibleCount - 1);
    start = Math.max(1, end - visibleCount + 1);

    return Array.from({ length: end - start + 1 }, (_, index) => start + index);
  }

  getRangeStart(result: ProductDiscoveryResult): number {
    if (result.totalCount === 0) {
      return 0;
    }

    return (result.page - 1) * result.pageSize + 1;
  }

  getRangeEnd(result: ProductDiscoveryResult): number {
    return Math.min(result.page * result.pageSize, result.totalCount);
  }

  openProduct(id: string | number, event: MouseEvent): void {
    const clickedElement = event.target as HTMLElement;
    const clickedControl = clickedElement.closest('button, a');

    if (clickedControl) {
      return;
    }

    void this.router.navigate(['/product', id]);
  }

  private buildQuery(filters: DiscoveryFilters, page: number): ProductQuery {
    return {
      search: filters.search || undefined,
      brand: filters.brand || undefined,
      categoryId: filters.categoryId,
      minPrice: filters.minPrice,
      maxPrice: filters.maxPrice,
      sort: filters.sort,
      page,
      pageSize: PAGE_SIZE
    };
  }

  private setQuery(query: ProductQuery): void {
    const key = this.serializeQuery(query);
    if (key === this.currentQueryKey) {
      return;
    }

    this.currentQuery = query;
    this.currentQueryKey = key;
    this.queryState.next(query);
  }

  private serializeQuery(query: ProductQuery): string {
    return JSON.stringify([
      query.search ?? '',
      query.brand ?? '',
      query.categoryId ?? null,
      query.minPrice ?? null,
      query.maxPrice ?? null,
      query.sort ?? 'latest',
      query.page ?? 1,
      query.pageSize ?? PAGE_SIZE
    ]);
  }

  private parsePrice(value: string): ParsedPrice {
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }

    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return 'invalid';
    }

    return parsed;
  }

  private createLoadingResult(query: ProductQuery): ProductDiscoveryResult {
    return {
      status: 'loading',
      query,
      products: [],
      totalCount: 0,
      page: query.page ?? 1,
      pageSize: query.pageSize ?? PAGE_SIZE,
      totalPages: 0,
      errorMessage: ''
    };
  }

  private createSuccessResult(
    response: ProductListResponse,
    query: ProductQuery
  ): ProductDiscoveryResult {
    const page = response.page ?? query.page ?? 1;
    const pageSize = response.pageSize ?? query.pageSize ?? PAGE_SIZE;
    const products = response.data ?? [];
    const totalCount = response.totalCount ?? products.length;
    const totalPages =
      response.totalPages ?? (totalCount > 0 ? Math.ceil(totalCount / pageSize) : 0);

    return {
      status: 'success',
      query,
      products,
      totalCount,
      page,
      pageSize,
      totalPages,
      errorMessage: ''
    };
  }

  private createErrorResult(
    query: ProductQuery,
    error: unknown
  ): ProductDiscoveryResult {
    return {
      status: 'error',
      query,
      products: [],
      totalCount: 0,
      page: query.page ?? 1,
      pageSize: query.pageSize ?? PAGE_SIZE,
      totalPages: 0,
      errorMessage: this.getErrorMessage(error)
    };
  }

  private getErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 0) {
        return 'UNABLE TO REACH THE CATALOGUE SERVICE. CHECK YOUR CONNECTION AND TRY AGAIN.';
      }

      if (error.status === 400) {
        return 'THE CATALOGUE REJECTED ONE OR MORE FILTER VALUES. ADJUST THE FILTERS AND TRY AGAIN.';
      }
    }

    return 'THE CATALOGUE COULD NOT BE LOADED. PLEASE TRY AGAIN.';
  }
}
