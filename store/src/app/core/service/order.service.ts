import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { Order, PagedOrders } from '../models/order.model';
import { environment } from '../../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class OrderService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/orders`;

  createOrder(order: Order, idempotencyKey?: string): Observable<Order> {
    const payload = order.addressId
      ? {
          addressId: order.addressId,
          paymentMethod: order.paymentMethod
        }
      : {
          manualAddress: order.manualAddress,
          paymentMethod: order.paymentMethod
        };

    let headers = new HttpHeaders();
    if (idempotencyKey) {
      headers = headers.set('Idempotency-Key', idempotencyKey);
    }

    return this.http.post<Order>(this.apiUrl, payload, { headers });
  }

  getOrders(page = 1, pageSize = 20): Observable<PagedOrders> {
    const params = new HttpParams()
      .set('page', String(page))
      .set('pageSize', String(pageSize));
    return this.http.get<PagedOrders>(this.apiUrl, { params });
  }

  getOrderById(id: string): Observable<Order> {
    return this.http.get<Order>(`${this.apiUrl}/${encodeURIComponent(id)}`);
  }

  getOrdersByUser(_userEmail: string): Observable<Order[]> {
    return this.getOrders(1, 50).pipe(map((response) => response.items ?? []));
  }

  getAllOrders(): Observable<Order[]> {
    return this.getOrders(1, 50).pipe(map((response) => response.items ?? []));
  }

  updateOrderStatus(id: string, status: Order['status']): Observable<Order> {
    return this.http.patch<Order>(`${this.apiUrl}/${encodeURIComponent(id)}`, { status });
  }

  updateOrder(id: string, partial: Partial<Order>): Observable<Order> {
    return this.http.patch<Order>(`${this.apiUrl}/${encodeURIComponent(id)}`, partial);
  }

  deleteOrder(id: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${encodeURIComponent(id)}`);
  }
}
