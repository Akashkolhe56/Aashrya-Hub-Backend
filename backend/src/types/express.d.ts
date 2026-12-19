export type UserRole = 'OWNER' | 'TENANT' | 'SUPER_ADMIN';

export interface AuthenticatedContext {
  userId: string;
  sessionId: string;
  role: UserRole;
  email: string | null;
  phone: string | null;
}

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      rawBody?: Buffer;
      auth?: AuthenticatedContext;
    }
  }
}

export {};
