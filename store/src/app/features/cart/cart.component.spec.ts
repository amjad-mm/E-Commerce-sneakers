import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideStore } from '@ngrx/store';
import { of } from 'rxjs';

import { environment } from '../../../environments/environment';
import { authInterceptor } from '../../core/interceptors/auth.interceptor';
import { CartApiResponse } from '../../core/models/cart.model';
import { Products } from '../../core/models/product.model';
import {
  AppSettings,
  DEFAULT_APP_SETTINGS
} from '../../core/models/settings.model';
import { CartService } from '../../core/service/cart.service';
import { NotificationService } from '../../core/service/notification.service';
import { SettingsService } from '../../core/service/settings.service';
import { cartReducer } from '../../core/store/cart.reducer';
import { CartComponent } from './cart.component';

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

function cartResponse(quantity: number): CartApiResponse {
  const lineTotal = PRODUCT.price * quantity;
  return {
    items: quantity > 0
      ? [{ product: PRODUCT, quantity, unitPrice: PRODUCT.price, lineTotal }]
      : [],
    totalQuantity: quantity,
    subtotal: lineTotal,
    total: lineTotal
  };
}

describe('CartComponent', () => {
  let fixture: ComponentFixture<CartComponent>;
  let service: CartService;
  let httpMock: HttpTestingController;
  let notification: jasmine.SpyObj<NotificationService>;
  const cartUrl = `${environment.apiUrl}/cart`;

  beforeEach(async () => {
    localStorage.clear();
    notification = jasmine.createSpyObj<NotificationService>('NotificationService', ['show']);
    const settings: Pick<SettingsService, 'settings$'> = {
      settings$: of<AppSettings>(DEFAULT_APP_SETTINGS)
    };

    await TestBed.configureTestingModule({
      imports: [CartComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideStore({ cart: cartReducer }),
        { provide: SettingsService, useValue: settings },
        { provide: NotificationService, useValue: notification }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(CartComponent);
    service = TestBed.inject(CartService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  function startSession(): void {
    localStorage.setItem('accessToken', 'token-a');
    service.setUser('a@example.com');
    fixture.detectChanges();
  }

  it('shows loading then renders the server-backed bag and totals', () => {
    startSession();

    expect(fixture.nativeElement.textContent).toContain('LOADING YOUR BAG');

    const request = httpMock.expectOne(cartUrl);
    request.flush(cartResponse(2));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Archive Runner');
    expect(fixture.nativeElement.textContent).toContain('[2 UNITS]');
    expect(fixture.nativeElement.textContent).toContain('SUBTOTAL (2 UNITS)');
  });

  it('renders a retryable load error and reloads the server cart', () => {
    startSession();

    const failed = httpMock.expectOne(cartUrl);
    failed.flush('Server unavailable', {
      status: 500,
      statusText: 'Server Error'
    });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('CART_SYNC_ERROR');
    expect(fixture.nativeElement.textContent).not.toContain('CURRENTLY EMPTY');

    const retry = fixture.nativeElement.querySelector('.sr-retry-btn') as HTMLButtonElement;
    retry.click();
    fixture.detectChanges();

    const retryRequest = httpMock.expectOne(cartUrl);
    retryRequest.flush(cartResponse(1));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Archive Runner');
    expect(fixture.nativeElement.textContent).not.toContain('CART_SYNC_ERROR');
  });

  it('keeps items visible until the backend confirms clear success', () => {
    startSession();
    httpMock.expectOne(cartUrl).flush(cartResponse(1));
    fixture.detectChanges();

    const clearButton = fixture.nativeElement.querySelector('.sr-clear-btn') as HTMLButtonElement;
    clearButton.click();
    fixture.detectChanges();

    const deleteRequest = httpMock.expectOne(cartUrl);
    expect(deleteRequest.request.method).toBe('DELETE');
    expect(fixture.nativeElement.textContent).toContain('Archive Runner');
    expect(clearButton.disabled).toBeTrue();

    deleteRequest.flush(cartResponse(0));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('YOUR BAG IS CURRENTLY EMPTY');
    expect(notification.show).toHaveBeenCalledWith('Bag cleared', 'info');
  });

  it('disables quantity controls while a server update is pending', () => {
    startSession();
    httpMock.expectOne(cartUrl).flush(cartResponse(1));
    fixture.detectChanges();

    const increase = fixture.nativeElement.querySelector(
      'button[aria-label="Increase quantity"]'
    ) as HTMLButtonElement;
    increase.click();
    fixture.detectChanges();

    const updateRequest = httpMock.expectOne(`${cartUrl}/items/1`);
    expect(updateRequest.request.method).toBe('PUT');
    expect(updateRequest.request.body).toEqual({ quantity: 2 });
    expect(increase.disabled).toBeTrue();

    updateRequest.flush(cartResponse(2));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('[2 UNITS]');
    expect(increase.disabled).toBeFalse();
  });
});
