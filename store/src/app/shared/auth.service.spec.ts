import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';

import { AuthService } from '../core/service/auth.service';
import { authInterceptor } from '../core/interceptors/auth.interceptor';
import { environment } from '../../environments/environment';

describe('AuthService', () => {
  let service: AuthService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting()
      ]
    });
    service = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('logs in through /api/auth/login, stores the token and strips password fields', async () => {
    const resultPromise = firstValueFrom(service.login(' Customer@Example.com ', 'Password!123'));

    const request = httpMock.expectOne(`${environment.apiUrl}/auth/login`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      email: 'Customer@Example.com',
      password: 'Password!123'
    });

    request.flush({
      accessToken: 'jwt-token',
      tokenType: 'Bearer',
      expiresAt: '2026-12-31T14:00:00Z',
      user: {
        id: 7,
        name: 'Customer',
        email: 'customer@example.com',
        role: 'customer',
        isBlocked: false,
        password: 'must-not-leak'
      }
    });

    const users = await resultPromise;
    expect(users.length).toBe(1);
    expect(users[0].email).toBe('customer@example.com');
    expect((users[0] as unknown as { password?: string }).password).toBeUndefined();
    expect(localStorage.getItem('accessToken')).toBe('jwt-token');
    const storedUser = JSON.parse(localStorage.getItem('currentUser') ?? '{}');
    expect(storedUser.email).toBe('customer@example.com');
    expect(storedUser.password).toBeUndefined();
  });

  it('registers through /api/auth/register without storing a session', async () => {
    const resultPromise = firstValueFrom(service.register({
      name: 'New Customer',
      email: 'new@example.com',
      password: 'Password!123'
    }));

    const request = httpMock.expectOne(`${environment.apiUrl}/auth/register`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      name: 'New Customer',
      email: 'new@example.com',
      password: 'Password!123'
    });
    request.flush({ id: 9, name: 'New Customer', email: 'new@example.com', role: 'customer', isBlocked: false });

    const created = await resultPromise;
    expect(created.id).toBe(9);
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(localStorage.getItem('currentUser')).toBeNull();
  });

  it('loads the current user from /api/auth/me with a bearer token', async () => {
    localStorage.setItem('accessToken', 'jwt-token');
    const resultPromise = firstValueFrom(service.getCurrentUser());

    const request = httpMock.expectOne(`${environment.apiUrl}/auth/me`);
    expect(request.request.method).toBe('GET');
    expect(request.request.headers.get('Authorization')).toBe('Bearer jwt-token');
    request.flush({
      id: 4,
      name: 'Customer',
      email: 'customer@example.com',
      role: 'customer',
      isBlocked: false,
      password: 'must-not-leak'
    });

    const currentUser = await resultPromise;
    expect(currentUser.id).toBe(4);
    expect((currentUser as unknown as { password?: string }).password).toBeUndefined();
    expect(JSON.parse(localStorage.getItem('currentUser') ?? '{}').password).toBeUndefined();
  });

  it('rejects getCurrentUser without a token and sends no HTTP request', async () => {
    await expectAsync(firstValueFrom(service.getCurrentUser())).toBeRejectedWith(
      jasmine.objectContaining({ status: 401 })
    );
  });

  it('clears both cached user and access token on logout', () => {
    localStorage.setItem('accessToken', 'jwt-token');
    localStorage.setItem('currentUser', JSON.stringify({ id: 1, name: 'A', email: 'a@example.com' }));

    service.clearSession();

    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(localStorage.getItem('currentUser')).toBeNull();
  });

  it('uses the admin block endpoint', async () => {
    localStorage.setItem('accessToken', 'admin-token');
    const resultPromise = firstValueFrom(service.setUserBlocked(12, true));

    const request = httpMock.expectOne(`${environment.apiUrl}/admin/users/12/block`);
    expect(request.request.method).toBe('PATCH');
    expect(request.request.headers.get('Authorization')).toBe('Bearer admin-token');
    expect(request.request.body).toEqual({ isBlocked: true });
    request.flush({ id: 12, name: 'User', email: 'user@example.com', role: 'customer', isBlocked: true });

    const updated = await resultPromise;
    expect(updated.isBlocked).toBeTrue();
  });

  it('loads the authenticated profile and keeps only permitted fields', async () => {
    localStorage.setItem('accessToken', 'profile-token');
    const resultPromise = firstValueFrom(service.getProfile());

    const request = httpMock.expectOne(`${environment.apiUrl}/profile`);
    expect(request.request.method).toBe('GET');
    expect(request.request.headers.get('Authorization')).toBe('Bearer profile-token');
    request.flush({
      id: 5,
      name: 'Customer',
      email: 'customer@example.com',
      phoneNumber: '+91 98765 43210',
      createdAt: '2026-12-31T18:00:00Z',
      passwordHash: 'must-not-leak',
      securityStamp: 'must-not-leak'
    });

    const profile = await resultPromise;
    expect(profile).toEqual({
      id: 5,
      name: 'Customer',
      email: 'customer@example.com',
      phoneNumber: '+91 98765 43210',
      createdAt: '2026-12-31T18:00:00Z'
    });
  });

  it('updates only permitted profile fields through the profile endpoint', async () => {
    localStorage.setItem('accessToken', 'profile-token');
    const resultPromise = firstValueFrom(service.updateProfile({
      name: '  Updated Name  ',
      phoneNumber: ' +91 98765 43210 '
    }));

    const request = httpMock.expectOne(`${environment.apiUrl}/profile`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.headers.get('Authorization')).toBe('Bearer profile-token');
    expect(request.request.body).toEqual({
      name: 'Updated Name',
      phoneNumber: '+91 98765 43210'
    });
    expect(request.request.body.email).toBeUndefined();
    expect(request.request.body.userId).toBeUndefined();
    expect(request.request.body.id).toBeUndefined();
    request.flush({
      id: 5,
      name: 'Updated Name',
      email: 'customer@example.com',
      phoneNumber: '+91 98765 43210',
      createdAt: '2026-12-31T18:00:00Z'
    });

    const profile = await resultPromise;
    expect(profile.name).toBe('Updated Name');
    expect(profile.phoneNumber).toBe('+91 98765 43210');
  });

  it('clears the phone number when the update supplies an empty value', async () => {
    localStorage.setItem('accessToken', 'profile-token');
    const resultPromise = firstValueFrom(service.updateProfile({
      name: 'Customer',
      phoneNumber: '   '
    }));

    const request = httpMock.expectOne(`${environment.apiUrl}/profile`);
    expect(request.request.body).toEqual({
      name: 'Customer',
      phoneNumber: null
    });
    request.flush({
      id: 5,
      name: 'Customer',
      email: 'customer@example.com',
      phoneNumber: null,
      createdAt: '2026-12-31T18:00:00Z'
    });

    const profile = await resultPromise;
    expect(profile.phoneNumber).toBeNull();
  });

  it('changes password through the profile endpoint with the bearer token', async () => {
    localStorage.setItem('accessToken', 'profile-token');
    const resultPromise = firstValueFrom(service.changePassword({
      currentPassword: 'OldPassword!1',
      newPassword: 'NewPassword!2'
    }));

    const request = httpMock.expectOne(`${environment.apiUrl}/profile/change-password`);
    expect(request.request.method).toBe('POST');
    expect(request.request.headers.get('Authorization')).toBe('Bearer profile-token');
    expect(request.request.body).toEqual({
      currentPassword: 'OldPassword!1',
      newPassword: 'NewPassword!2'
    });
    request.flush(null, { status: 204, statusText: 'No Content' });

    await expectAsync(resultPromise).toBeResolvedTo(undefined);
  });
});
