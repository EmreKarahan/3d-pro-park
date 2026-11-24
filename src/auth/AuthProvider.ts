/**
 * Cloud auth contract — stubbed for the offline MVP.
 *
 * No implementation talks to a network. Every method of the stub rejects with
 * "cloud disabled" so accidental calls surface immediately in development.
 * Phase 8+ replaces `CloudDisabledAuthProvider` with a real provider.
 */

export type AuthProviderName = 'google' | 'apple' | 'email';

export interface AuthSession {
  userId: string;
  accessToken: string;
  /** ISO-8601 expiry. */
  expiresAt: string;
}

export interface AuthProvider {
  /** True when a real cloud backend is configured (always false in MVP). */
  readonly isConfigured: boolean;
  signInWithEmail(email: string, password: string): Promise<AuthSession>;
  signUpWithEmail(email: string, password: string): Promise<AuthSession>;
  signInWithProvider(provider: Exclude<AuthProviderName, 'email'>): Promise<AuthSession>;
  /** Returns the cached session, or null when signed out. */
  getSession(): Promise<AuthSession | null>;
  refreshSession(): Promise<AuthSession>;
  signOut(): Promise<void>;
}

/** Thrown by every stub method; message is stable for tests and UI copy. */
export class CloudDisabledError extends Error {
  constructor(operation: string) {
    super('cloud disabled');
    this.name = 'CloudDisabledError';
    this.operation = operation;
  }

  readonly operation: string;
}

/** Offline stub: all calls reject instead of silently doing nothing. */
export class CloudDisabledAuthProvider implements AuthProvider {
  readonly isConfigured = false;

  private reject(operation: string): never {
    throw new CloudDisabledError(operation);
  }

  async signInWithEmail(_email: string, _password: string): Promise<AuthSession> {
    this.reject('signInWithEmail');
  }

  async signUpWithEmail(_email: string, _password: string): Promise<AuthSession> {
    this.reject('signUpWithEmail');
  }

  async signInWithProvider(_provider: Exclude<AuthProviderName, 'email'>): Promise<AuthSession> {
    this.reject('signInWithProvider');
  }

  async getSession(): Promise<AuthSession | null> {
    this.reject('getSession');
  }

  async refreshSession(): Promise<AuthSession> {
    this.reject('refreshSession');
  }

  async signOut(): Promise<void> {
    this.reject('signOut');
  }
}

/** Default auth provider for the MVP. */
export const AUTH_PROVIDER: AuthProvider = new CloudDisabledAuthProvider();
