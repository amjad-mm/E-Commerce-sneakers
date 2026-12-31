import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { ProductService } from '../../core/service/product.service';
import { Section1Component } from './section1.component';

describe('Section1Component', () => {
  let component: Section1Component;
  let fixture: ComponentFixture<Section1Component>;

  beforeEach(async () => {
    const productService = jasmine.createSpyObj<ProductService>('ProductService', [
      'getProducts'
    ]);
    productService.getProducts.and.returnValue(of([]));

    await TestBed.configureTestingModule({
      imports: [Section1Component],
      providers: [
        provideRouter([]),
        { provide: ProductService, useValue: productService }
      ]
    })
    .compileComponents();

    fixture = TestBed.createComponent(Section1Component);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
