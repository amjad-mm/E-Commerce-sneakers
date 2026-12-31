export type UserRole = 'customer' | 'admin';

export interface user {
    id?: number | string;
    name: string;
    email: string;
    phone?: string;
    role?: UserRole;
    isBlocked?: boolean;
}

export type User = user;
