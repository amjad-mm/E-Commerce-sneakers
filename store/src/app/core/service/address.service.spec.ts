import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { Address, AddressRequest } from '../models/address.model';
import { AddressService } from './address.service';

const ADDRESS: Address = {
  id: 7,
  fullName: 'Phase Six Customer',
  phoneNumber: '+91 98765 43210',
  addressLine1: '402 Raw Tower, Sector 4',
  addressLine2: 'Near Archive Warehouse',
  landmark: 'Central Monolith',
  city: 'Mumbai',
  state: 'Maharashtra',
  postalCode: '400001',
  country: 'India',
  addressType: 'Home',
  isDefault: true,
  createdAt: '2027-01-01T00:00:00Z',
  updatedAt: '2027-01-01T00:00:00Z'
};

const REQUEST: AddressRequest = {
  fullName: '  Phase Six Customer  ',
  phoneNumber: '  +91 98765 43210  ',
  addressLine1: '  402 Raw Tower, Sector 4  ',
  addressLine2: '   ',
  landmark: '  Central Monolith  ',
  city: '  Mumbai  ',
  state: '  Maharashtra  ',
  postalCode: '  400001  ',
  country: '  India  ',
  addressType: 'Work',
  isDefault: true
};

describe('AddressService', () => {
  let service: AddressService;
  let httpMock: HttpTestingController;
  const addressUrl = `${environment.apiUrl}/addresses`;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('accessToken', 'jwt-token');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting()
      ]
    });
    service = TestBed.inject(AddressService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('loads the authenticated customer address book without trusting a client email query', async () => {
    const resultPromise = firstValueFrom(service.getAddresses());
    const request = httpMock.expectOne(addressUrl);
    expect(request.request.method).toBe('GET');
    expect(request.request.urlWithParams).toBe(addressUrl);
    expect(request.request.headers.get('Authorization')).toBe('Bearer jwt-token');

    request.flush([{ ...ADDRESS, userId: 99, userEmail: 'leak@example.com' } as Address]);
    const addresses = await resultPromise;

    expect(addresses.length).toBe(1);
    expect(addresses[0].id).toBe(ADDRESS.id);
    expect(addresses[0].addressType).toBe('Home');
    expect((addresses[0] as unknown as { userId?: number }).userId).toBeUndefined();
    expect((addresses[0] as unknown as { userEmail?: string }).userEmail).toBeUndefined();
  });

  it('creates an address through POST with normalized fields', async () => {
    const resultPromise = firstValueFrom(service.addAddress(REQUEST));
    const request = httpMock.expectOne(addressUrl);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      fullName: 'Phase Six Customer',
      phoneNumber: '+91 98765 43210',
      addressLine1: '402 Raw Tower, Sector 4',
      addressLine2: null,
      landmark: 'Central Monolith',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400001',
      country: 'India',
      addressType: 'Work',
      isDefault: true
    });
    request.flush({ ...ADDRESS, id: 11, addressType: 'Work' });

    const created = await resultPromise;
    expect(created.id).toBe(11);
    expect(created.addressType).toBe('Work');
  });

  it('updates an address with PUT and never sends an address id in the body', async () => {
    const resultPromise = firstValueFrom(service.updateAddress(7, REQUEST));
    const request = httpMock.expectOne(`${addressUrl}/7`);
    expect(request.request.method).toBe('PUT');
    expect((request.request.body as { id?: number }).id).toBeUndefined();
    expect(request.request.body.addressType).toBe('Work');
    request.flush(ADDRESS);

    expect((await resultPromise).id).toBe(7);
  });

  it('sets the default address with the dedicated endpoint', async () => {
    const resultPromise = firstValueFrom(service.setDefaultAddress(7));
    const request = httpMock.expectOne(`${addressUrl}/7/default`);
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({});
    request.flush(ADDRESS);

    expect((await resultPromise).isDefault).toBeTrue();
  });

  it('deletes an address with DELETE and returns void', async () => {
    const resultPromise = firstValueFrom(service.deleteAddress(7));
    const request = httpMock.expectOne(`${addressUrl}/7`);
    expect(request.request.method).toBe('DELETE');
    request.flush(null);

    await expectAsync(resultPromise).toBeResolvedTo(undefined);
  });
});
