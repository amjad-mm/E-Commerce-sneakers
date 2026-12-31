import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { Order } from '../models/order.model';
import { OrderService } from './order.service';

const BASE_ORDER: Order = {
  id: 'ORD-CLIENT-TEMP',
  userEmail: 'customer@example.com',
  customerName: 'Customer',
  phone: '9876543210',
  deliveryAddress: '1 Archive Road, Mumbai, MH - 400001',
  city: 'Mumbai',
  state: 'MH',
  pincode: '400001',
  items: [],
  total: 4000,
  paymentMethod: 'upi',
  status: 'placed',
  createdAt: '2027-01-01T00:00:00Z'
};

describe('OrderService address payload', () => {
  let service: OrderService;
  let httpMock: HttpTestingController;
  const ordersUrl = `${environment.apiUrl}/orders`;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('accessToken', 'jwt-token');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting()
      ]
    });
    service = TestBed.inject(OrderService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('sends only the selected saved address id and payment method', async () => {
    const resultPromise = firstValueFrom(service.createOrder({
      ...BASE_ORDER,
      addressId: 42,
      manualAddress: {
        fullName: 'Ignored Manual',
        phoneNumber: '9999999999',
        addressLine1: 'Ignored Street',
        city: 'Delhi',
        state: 'DL',
        postalCode: '110001',
        country: 'India'
      }
    }));

    const request = httpMock.expectOne(ordersUrl);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      addressId: 42,
      paymentMethod: 'upi'
    });
    request.flush({ ...BASE_ORDER, id: 'ORD-SERVER-1' });

    expect((await resultPromise).id).toBe('ORD-SERVER-1');
  });

  it('sends the idempotency key header when provided', async () => {
    const resultPromise = firstValueFrom(service.createOrder({
      ...BASE_ORDER,
      addressId: 42
    }, 'checkout-attempt-key-123'));

    const request = httpMock.expectOne(ordersUrl);
    expect(request.request.headers.get('Idempotency-Key')).toBe('checkout-attempt-key-123');
    expect(request.request.body).toEqual({
      addressId: 42,
      paymentMethod: 'upi'
    });
    request.flush({ ...BASE_ORDER, id: 'ORD-SERVER-IDEM' });

    expect((await resultPromise).id).toBe('ORD-SERVER-IDEM');
  });

  it('requests the authenticated order history with pagination', async () => {
    const resultPromise = firstValueFrom(service.getOrders(2, 10));

    const request = httpMock.expectOne((req) =>
      req.url === ordersUrl &&
      req.params.get('page') === '2' &&
      req.params.get('pageSize') === '10'
    );
    expect(request.request.method).toBe('GET');
    request.flush({
      items: [{ ...BASE_ORDER, id: 'ORD-SERVER-3' }],
      page: 2,
      pageSize: 10,
      totalCount: 11,
      totalPages: 2,
      hasPreviousPage: true,
      hasNextPage: false
    });

    const result = await resultPromise;
    expect(result.page).toBe(2);
    expect(result.totalCount).toBe(11);
    expect(result.items[0].id).toBe('ORD-SERVER-3');
  });

  it('encodes the order id when loading a single order', async () => {
    const resultPromise = firstValueFrom(service.getOrderById('ORD/WEIRD ID'));

    const request = httpMock.expectOne(`${ordersUrl}/ORD%2FWEIRD%20ID`);
    expect(request.request.method).toBe('GET');
    request.flush({ ...BASE_ORDER, id: 'ORD/WEIRD ID' });

    expect((await resultPromise).id).toBe('ORD/WEIRD ID');
  });

  it('sends a validated manual address payload when no saved address is selected', async () => {
    const manualAddress = {
      fullName: 'Customer',
      phoneNumber: '9876543210',
      addressLine1: '1 Archive Road',
      addressLine2: null,
      landmark: null,
      city: 'Mumbai',
      state: 'MH',
      postalCode: '400001',
      country: 'India'
    };
    const resultPromise = firstValueFrom(service.createOrder({
      ...BASE_ORDER,
      manualAddress
    }));

    const request = httpMock.expectOne(ordersUrl);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      manualAddress,
      paymentMethod: 'upi'
    });
    expect((request.request.body as { addressId?: number }).addressId).toBeUndefined();
    request.flush({ ...BASE_ORDER, id: 'ORD-SERVER-2' });

    expect((await resultPromise).id).toBe('ORD-SERVER-2');
  });
});
