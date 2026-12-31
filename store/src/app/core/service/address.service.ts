import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { Address, AddressRequest } from '../models/address.model';
import { environment } from '../../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class AddressService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/addresses`;

  getAddresses(): Observable<Address[]> {
    return this.http.get<Address[]>(this.apiUrl).pipe(
      map((addresses) => (addresses ?? []).map((address) => this.sanitizeAddress(address)))
    );
  }

  getAddress(id: number): Observable<Address> {
    return this.http.get<Address>(`${this.apiUrl}/${id}`).pipe(
      map((address) => this.sanitizeAddress(address))
    );
  }

  addAddress(address: AddressRequest): Observable<Address> {
    return this.http.post<Address>(this.apiUrl, this.sanitizeRequest(address)).pipe(
      map((saved) => this.sanitizeAddress(saved))
    );
  }

  updateAddress(id: number, address: AddressRequest): Observable<Address> {
    return this.http.put<Address>(`${this.apiUrl}/${id}`, this.sanitizeRequest(address)).pipe(
      map((saved) => this.sanitizeAddress(saved))
    );
  }

  deleteAddress(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${id}`).pipe(
      map(() => undefined)
    );
  }

  setDefaultAddress(id: number): Observable<Address> {
    return this.http.patch<Address>(`${this.apiUrl}/${id}/default`, {}).pipe(
      map((saved) => this.sanitizeAddress(saved))
    );
  }

  private sanitizeRequest(address: AddressRequest): AddressRequest {
    return {
      fullName: address.fullName.trim(),
      phoneNumber: address.phoneNumber.trim(),
      addressLine1: address.addressLine1.trim(),
      addressLine2: address.addressLine2?.trim() || null,
      landmark: address.landmark?.trim() || null,
      city: address.city.trim(),
      state: address.state.trim(),
      postalCode: address.postalCode.trim(),
      country: address.country.trim(),
      addressType: address.addressType,
      isDefault: Boolean(address.isDefault)
    };
  }

  private sanitizeAddress(value: Address): Address {
    return {
      id: value.id,
      fullName: value.fullName,
      phoneNumber: value.phoneNumber,
      addressLine1: value.addressLine1,
      addressLine2: value.addressLine2 ?? null,
      landmark: value.landmark ?? null,
      city: value.city,
      state: value.state,
      postalCode: value.postalCode,
      country: value.country,
      addressType: value.addressType,
      isDefault: Boolean(value.isDefault),
      createdAt: value.createdAt,
      updatedAt: value.updatedAt
    };
  }
}
