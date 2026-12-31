export interface CustomerProfile {
  id: number;
  name: string;
  email: string;
  phoneNumber: string | null;
  createdAt: string;
}

export interface UpdateProfileRequest {
  name: string;
  phoneNumber: string | null;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}
