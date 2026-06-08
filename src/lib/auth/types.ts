export type AuthUser = {
  id: number;
  email: string;
  name: string | null;
  avatarUrl: string | null;
};

export type AuthContext = {
  user: AuthUser | null;
  isAuthenticated: boolean;
};

export type AuthSession = {
  sessionId: number;
  user: AuthUser;
};
