import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { authInterceptor } from './auth.interceptor';
import { environment } from '../../../environments/environment';

describe('authInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('accessToken', 'interceptor-token');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting()
      ]
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('attaches the bearer token to SOLE//RAW API requests', () => {
    http.get(`${environment.apiUrl}/products`).subscribe();

    const request = httpMock.expectOne(`${environment.apiUrl}/products`);
    expect(request.request.headers.get('Authorization')).toBe('Bearer interceptor-token');
    request.flush({});
  });

  it('does not attach the bearer token to third-party origins', () => {
    http.get('https://third-party.example/collect').subscribe();

    const request = httpMock.expectOne('https://third-party.example/collect');
    expect(request.request.headers.has('Authorization')).toBeFalse();
    request.flush({});
  });
});
