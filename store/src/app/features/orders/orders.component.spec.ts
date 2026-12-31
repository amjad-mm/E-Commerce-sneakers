import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { Order, PagedOrders } from '../../core/models/order.model';
import { Products } from '../../core/models/product.model';
import { OrderService } from '../../core/service/order.service';
import { OrdersComponent } from './orders.component';

const PRODUCT: Products = {
  id: 1,
  name: 'Archive Runner',
  brand: 'SoleRaw',
  price: 4000,
  image: '/asset/products/product1.png',
  description: 'Archive product',
  category: 'Running',
  tag: 'DROP',
  sku: 'SR-001',
  weight: '300G',
  colorway: 'BLACK',
  spec: 'SPEC',
  theme: 'lime'
};

function createOrder(id: string): Order {
  return {
    id,
    orderNumber: id,
    userEmail: 'customer@example.com',
    customerName: 'Customer',
    phone: '9876543210',
    deliveryAddress: '1 Archive Road, Mumbai, MH - 400001, India',
    city: 'Mumbai',
    state: 'MH',
    pincode: '400001',
    items: [{ id: 1, product: PRODUCT, quantity: 1, unitPrice: 4000, lineTotal: 4000 }],
    subtotal: 4000,
    shippingCharge: 250,
    total: 4250,
    paymentMethod: 'upi',
    paymentStatus: 'pending',
    status: 'placed',
    createdAt: '2027-01-01T00:00:00Z'
  };
}

function pageOf(items: Order[], page: number, totalCount: number, hasPrevious: boolean, hasNext: boolean): PagedOrders {
  return {
    items,
    page,
    pageSize: 10,
    totalCount,
    totalPages: Math.ceil(totalCount / 10),
    hasPreviousPage: hasPrevious,
    hasNextPage: hasNext
  };
}

describe('OrdersComponent persistent history', () => {
  let fixture: ComponentFixture<OrdersComponent>;
  let component: OrdersComponent;
  let orderService: jasmine.SpyObj<OrderService>;

  beforeEach(async () => {
    orderService = jasmine.createSpyObj<OrderService>('OrderService', ['getOrders']);

    await TestBed.configureTestingModule({
      imports: [OrdersComponent],
      providers: [
        provideRouter([]),
        { provide: OrderService, useValue: orderService }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(OrdersComponent);
    component = fixture.componentInstance;
  });

  it('loads the first server page and moves to the next page', () => {
    orderService.getOrders.and.returnValues(
      of(pageOf([createOrder('ORD-1')], 1, 11, false, true)),
      of(pageOf([createOrder('ORD-11')], 2, 11, true, false))
    );

    fixture.detectChanges();

    expect(orderService.getOrders).toHaveBeenCalledWith(1, 10);
    expect(component.orders.map((order) => order.id)).toEqual(['ORD-1']);
    expect(component.pageStart).toBe(1);
    expect(component.pageEnd).toBe(10);
    expect(component.hasNextPage).toBeTrue();
    expect(component.hasPreviousPage).toBeFalse();

    component.nextPage();

    expect(orderService.getOrders).toHaveBeenCalledWith(2, 10);
    expect(component.orders.map((order) => order.id)).toEqual(['ORD-11']);
    expect(component.page).toBe(2);
    expect(component.pageStart).toBe(11);
    expect(component.pageEnd).toBe(11);
    expect(component.hasNextPage).toBeFalse();
    expect(component.hasPreviousPage).toBeTrue();
  });

  it('shows an error state and retries the same page', () => {
    orderService.getOrders.and.returnValues(
      throwError(() => ({ status: 500, error: { detail: 'Server unavailable' } })),
      of(pageOf([createOrder('ORD-2')], 1, 1, false, false))
    );

    fixture.detectChanges();

    expect(component.hasError).toBeTrue();
    expect(component.errorMessage).toBe('Server unavailable');
    expect(component.isLoading).toBeFalse();

    component.retry();

    expect(orderService.getOrders).toHaveBeenCalledTimes(2);
    expect(component.hasError).toBeFalse();
    expect(component.orders.map((order) => order.id)).toEqual(['ORD-2']);
  });
});
