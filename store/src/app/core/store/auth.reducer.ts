import { createReducer, on } from '@ngrx/store';
import { user } from '../models/user.models';
import * as AuthActions from './auth.actions';

export interface AuthState {
  user: user | null;
  isAuthenticated: boolean;
}

function getStoredUser(): user | null {
  try {
    if (typeof localStorage === 'undefined') {
      return null;
    }

    const raw = localStorage.getItem('currentUser');
    const accessToken = localStorage.getItem('accessToken');
    if (!raw || !accessToken) {
      return null;
    }

    const parsed = JSON.parse(raw) as user & { password?: unknown };
    const { password: _password, ...safeUser } = parsed;
    return safeUser;
  } catch {
    return null;
  }
}

const initialUser = getStoredUser();

export const initialAuthState: AuthState = {
  user: initialUser,
  isAuthenticated: initialUser !== null
};

export const authReducer = createReducer(
  initialAuthState,
  on(AuthActions.hydrateAuth, (_state, { user: currentUser }) => ({
    user: currentUser,
    isAuthenticated: currentUser !== null
  })),
  on(AuthActions.loginSuccess, (_state, { user: currentUser }) => ({
    user: currentUser,
    isAuthenticated: true
  })),
  on(AuthActions.logout, () => ({
    user: null,
    isAuthenticated: false
  }))
);
