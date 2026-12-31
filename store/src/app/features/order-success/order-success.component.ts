import { AsyncPipe, CurrencyPipe, DatePipe, UpperCasePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Observable, catchError, map, of, startWith, switchMap } from 'rxjs';
import { Order } from '../../core/models/order.model';
import { OrderService } from '../../core/service/order.service';

interface OrderSuccessViewState {
  loading: boolean;
  order: Order | null;
  error: string;
}

@Component({
  selector: 'app-order-success',
  standalone: true,
  imports: [AsyncPipe, CurrencyPipe, DatePipe, UpperCasePipe, RouterLink],
  templateUrl: './order-success.component.html',
  styleUrl: './order-success.component.css'
})
export class OrderSuccessComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly orderService = inject(OrderService);

  readonly viewState$: Observable<OrderSuccessViewState> = this.route.paramMap.pipe(
    map((params) => params.get('id')),
    switchMap((orderId) => {
      if (!orderId) {
        return of<OrderSuccessViewState>({
          loading: false,
          order: null,
          error: 'No order reference was provided.'
        });
      }

      return this.orderService.getOrderById(orderId).pipe(
        map((order) => ({ loading: false, order, error: '' })),
        catchError((error: unknown) => of<OrderSuccessViewState>({
          loading: false,
          order: null,
          error: this.describeLoadError(error)
        })),
        startWith<OrderSuccessViewState>({ loading: true, order: null, error: '' })
      );
    })
  );

  printReceipt(): void {
    window.print();
  }

  private describeLoadError(error: unknown): string {
    const httpError = error as { status?: number; error?: { detail?: string } };
    if (httpError?.status === 404) {
      return 'The confirmed order could not be found for the current account.';
    }
    if (httpError?.status === 401) {
      return 'Your session has expired. Please sign in again to view this order.';
    }
    if (httpError?.status === 0) {
      return 'Unable to reach the store to load the order confirmation. Please retry from your order history.';
    }
    return httpError?.error?.detail || 'Unable to load the order confirmation right now.';
  }
}
