import crypto from 'node:crypto';
import { getDb } from '../../config/database.js';
import { env } from '../../config/env.js';
import { dispatchOtp } from '../../integrations/notifications/otpDispatcher.js';
import { recordAuditLog } from '../../services/audit.service.js';
import type { UserRole } from '../../types/express.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  RateLimitError,
  UnauthorizedError
} from '../../utils/appError.js';
import {
  generateNumericOtp,
  generateOpaqueToken,
  hashOtp,
  hashPassword,
  sha256Hex,
  signAccessToken,
  timingSafeEqualHex,
  verifyPassword
} from '../../utils/crypto.js';

export interface RequestMetadata {
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface SafeUserView {
  id: string;
  email: string | null;
  phone: string | null;
  role: UserRole;
  status: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  profile: Record<string, unknown> | null;
}

export interface IssuedSessionResult {
  user: SafeUserView;
  sessionId: string;
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
}

async function getSafeUserView(userId: string): Promise<SafeUserView> {
  const db = await getDb();
  const userRes = await db.execute({
    sql: `SELECT id, email, phone, role, status, email_verified_at, phone_verified_at FROM users WHERE id = ? LIMIT 1;`,
    args: [userId]
  });
  const u = userRes.rows[0];
  if (!u) {
    throw new NotFoundError('User not found', 'USER_NOT_FOUND');
  }

  const role = String(u.role) as UserRole;
  let profile: Record<string, unknown> | null = null;

  if (role === 'OWNER') {
    const profRes = await db.execute({
      sql: `SELECT full_name, business_name, city, state, postal_code, address, country, onboarding_completed
            FROM owner_profiles WHERE user_id = ? LIMIT 1;`,
      args: [userId]
    });
    const p = profRes.rows[0];
    if (p) {
      profile = {
        fullName: p.full_name,
        businessName: p.business_name,
        city: p.city,
        state: p.state,
        postalCode: p.postal_code,
        address: p.address,
        country: p.country,
        onboardingCompleted: Number(p.onboarding_completed) === 1
      };
    }
  } else if (role === 'TENANT') {
    const profRes = await db.execute({
      sql: `SELECT full_name, emergency_contact_name, emergency_contact_phone, occupation, permanent_address
            FROM tenant_profiles WHERE user_id = ? LIMIT 1;`,
      args: [userId]
    });
    const p = profRes.rows[0];
    if (p) {
      profile = {
        fullName: p.full_name,
        emergencyContactName: p.emergency_contact_name,
        emergencyContactPhone: p.emergency_contact_phone,
        occupation: p.occupation,
        permanentAddress: p.permanent_address
      };
    }
  }

  return {
    id: String(u.id),
    email: u.email ? String(u.email) : null,
    phone: u.phone ? String(u.phone) : null,
    role,
    status: String(u.status),
    emailVerified: Boolean(u.email_verified_at),
    phoneVerified: Boolean(u.phone_verified_at),
    profile
  };
}

async function createSessionForUser(
  userId: string,
  role: UserRole,
  options: {
    deviceName?: string;
    devicePlatform?: 'WEB' | 'ANDROID' | 'IOS' | 'API';
    meta?: RequestMetadata;
  }
): Promise<IssuedSessionResult> {
  const db = await getDb();
  const sessionId = `ses_${crypto.randomUUID()}`;
  const refreshToken = generateOpaqueToken(48);
  const refreshTokenHash = sha256Hex(refreshToken);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_SECONDS * 1000).toISOString();

  await db.execute({
    sql: `INSERT INTO sessions (id, user_id, refresh_token_hash, device_name, device_platform, ip_address, user_agent, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
    args: [
      sessionId,
      userId,
      refreshTokenHash,
      options.deviceName ?? null,
      options.devicePlatform ?? 'WEB',
      options.meta?.ipAddress ?? null,
      options.meta?.userAgent ?? null,
      expiresAt
    ]
  });

  const accessToken = await signAccessToken({
    sub: userId,
    sid: sessionId,
    role
  });

  const user = await getSafeUserView(userId);
  return {
    user,
    sessionId,
    accessToken,
    refreshToken,
    expiresInSeconds: env.ACCESS_TOKEN_TTL_SECONDS
  };
}

async function assertNotLockedOut(userId: string): Promise<void> {
  const db = await getDb();
  const windowStart = new Date(Date.now() - env.AUTH_LOCKOUT_WINDOW_MINUTES * 60 * 1000).toISOString();
  const res = await db.execute({
    sql: `SELECT COUNT(*) AS fail_count
          FROM audit_logs
          WHERE action = 'AUTH_LOGIN_FAILED'
            AND entity_id = ?
            AND created_at >= ?;`,
    args: [userId, windowStart]
  });
  const count = Number(res.rows[0]?.fail_count ?? 0);
  if (count >= env.AUTH_LOCKOUT_MAX_FAILURES) {
    throw new RateLimitError(
      `Account temporarily locked after repeated failed login attempts. Try again in ${env.AUTH_LOCKOUT_WINDOW_MINUTES} minutes.`
    );
  }
}

export async function issueOtp(params: {
  userId: string | null;
  targetType: 'EMAIL' | 'PHONE';
  targetValue: string;
  purpose: 'REGISTER' | 'LOGIN' | 'RESET_PASSWORD' | 'VERIFY_CONTACT';
}) {
  const db = await getDb();
  const normalizedTarget = params.targetType === 'EMAIL' ? params.targetValue.trim().toLowerCase() : params.targetValue.trim();

  // Cooldown enforcement
  const latestRes = await db.execute({
    sql: `SELECT resend_available_at FROM otp_verifications
          WHERE target_type = ? AND target_value = ? AND purpose = ? AND consumed_at IS NULL
          ORDER BY created_at DESC LIMIT 1;`,
    args: [params.targetType, normalizedTarget, params.purpose]
  });

  const latest = latestRes.rows[0];
  if (latest && String(latest.resend_available_at) > new Date().toISOString()) {
    const retryAfterSeconds = Math.ceil(
      (Date.parse(String(latest.resend_available_at)) - Date.now()) / 1000
    );
    throw new RateLimitError(`Please wait ${retryAfterSeconds}s before requesting another verification code.`);
  }

  const code = generateNumericOtp(6);
  const codeHash = hashOtp(params.targetType, normalizedTarget, params.purpose, code);
  const now = Date.now();
  const expiresAt = new Date(now + env.OTP_TTL_SECONDS * 1000).toISOString();
  const resendAvailableAt = new Date(now + env.OTP_RESEND_COOLDOWN_SECONDS * 1000).toISOString();

  await db.execute({
    sql: `INSERT INTO otp_verifications
          (id, user_id, target_type, target_value, purpose, code_hash, expires_at, resend_available_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
    args: [
      `otp_${crypto.randomUUID()}`,
      params.userId,
      params.targetType,
      normalizedTarget,
      params.purpose,
      codeHash,
      expiresAt,
      resendAvailableAt
    ]
  });

  const dispatched = await dispatchOtp({
    userId: params.userId,
    targetType: params.targetType,
    targetValue: normalizedTarget,
    purpose: params.purpose,
    code
  });

  return {
    targetType: params.targetType,
    targetValue: normalizedTarget,
    purpose: params.purpose,
    expiresInSeconds: env.OTP_TTL_SECONDS,
    resendCooldownSeconds: env.OTP_RESEND_COOLDOWN_SECONDS,
    deliveryStatus: dispatched.status,
    ...(dispatched.demoCode ? { demoOtp: dispatched.demoCode } : {})
  };
}

export async function registerUser(
  input: {
    email?: string;
    phone?: string;
    password: string;
    fullName: string;
    role: 'OWNER' | 'TENANT';
    verificationChannel?: 'EMAIL' | 'PHONE';
    businessName?: string;
  },
  meta: RequestMetadata
) {
  const db = await getDb();

  if (input.email) {
    const existingEmail = await db.execute({
      sql: 'SELECT id FROM users WHERE email = ? LIMIT 1;',
      args: [input.email]
    });
    if (existingEmail.rows.length > 0) {
      throw new ConflictError('An account with this email already exists', undefined, 'EMAIL_EXISTS');
    }
  }

  if (input.phone) {
    const existingPhone = await db.execute({
      sql: 'SELECT id FROM users WHERE phone = ? LIMIT 1;',
      args: [input.phone]
    });
    if (existingPhone.rows.length > 0) {
      throw new ConflictError('An account with this phone number already exists', undefined, 'PHONE_EXISTS');
    }
  }

  const userId = `usr_${crypto.randomUUID()}`;
  const passwordHash = await hashPassword(input.password);

  const tx = await db.transaction('write');
  try {
    await tx.execute({
      sql: `INSERT INTO users (id, email, phone, password_hash, role, status)
            VALUES (?, ?, ?, ?, ?, 'PENDING_VERIFICATION');`,
      args: [userId, input.email ?? null, input.phone ?? null, passwordHash, input.role]
    });

    if (input.role === 'OWNER') {
      await tx.execute({
        sql: `INSERT INTO owner_profiles (user_id, full_name, business_name) VALUES (?, ?, ?);`,
        args: [userId, input.fullName, input.businessName ?? null]
      });
      await tx.execute({
        sql: `INSERT INTO subscription_usage (owner_id, active_properties_count, active_units_count) VALUES (?, 0, 0);`,
        args: [userId]
      });
    } else {
      await tx.execute({
        sql: `INSERT INTO tenant_profiles (user_id, full_name) VALUES (?, ?);`,
        args: [userId, input.fullName]
      });
    }

    await tx.execute({
      sql: `INSERT INTO notification_preferences (user_id) VALUES (?);`,
      args: [userId]
    });

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  const channel: 'EMAIL' | 'PHONE' = input.verificationChannel ?? (input.email ? 'EMAIL' : 'PHONE');
  const targetValue = channel === 'EMAIL' ? input.email! : input.phone!;

  const otpInfo = await issueOtp({
    userId,
    targetType: channel,
    targetValue,
    purpose: 'REGISTER'
  });

  await recordAuditLog({
    actorUserId: userId,
    actorRole: input.role,
    action: 'AUTH_REGISTER',
    entityType: 'user',
    entityId: userId,
    metadata: { role: input.role, verificationChannel: channel },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent
  });

  return {
    userId,
    role: input.role,
    status: 'PENDING_VERIFICATION',
    verification: otpInfo
  };
}

export async function sendPublicOtp(input: {
  targetType: 'EMAIL' | 'PHONE';
  targetValue: string;
  purpose: 'REGISTER' | 'LOGIN' | 'RESET_PASSWORD' | 'VERIFY_CONTACT';
}) {
  const db = await getDb();
  const normalizedTarget = input.targetType === 'EMAIL' ? input.targetValue.trim().toLowerCase() : input.targetValue.trim();
  const col = input.targetType === 'EMAIL' ? 'email' : 'phone';

  const userRes = await db.execute({
    sql: `SELECT id, role, status FROM users WHERE ${col} = ? LIMIT 1;`,
    args: [normalizedTarget]
  });
  const user = userRes.rows[0];

  if (!user) {
    // Do not leak account existence on password reset
    if (input.purpose === 'RESET_PASSWORD') {
      return {
        targetType: input.targetType,
        targetValue: normalizedTarget,
        purpose: input.purpose,
        message: 'If an account matches this contact, a verification code has been dispatched.'
      };
    }
    throw new NotFoundError('No account found for the specified contact', 'ACCOUNT_NOT_FOUND');
  }

  if (String(user.role) === 'SUPER_ADMIN') {
    throw new ForbiddenError('Super Admin accounts cannot use public OTP flows', 'ADMIN_OTP_BLOCKED');
  }

  return issueOtp({
    userId: String(user.id),
    targetType: input.targetType,
    targetValue: normalizedTarget,
    purpose: input.purpose
  });
}

async function consumeValidOtp(params: {
  targetType: 'EMAIL' | 'PHONE';
  targetValue: string;
  purpose: 'REGISTER' | 'LOGIN' | 'RESET_PASSWORD' | 'VERIFY_CONTACT';
  code: string;
}): Promise<{ otpId: string; userId: string | null }> {
  const db = await getDb();
  const normalizedTarget = params.targetType === 'EMAIL' ? params.targetValue.trim().toLowerCase() : params.targetValue.trim();

  const otpRes = await db.execute({
    sql: `SELECT id, user_id, code_hash, attempts, max_attempts, expires_at
          FROM otp_verifications
          WHERE target_type = ? AND target_value = ? AND purpose = ? AND consumed_at IS NULL
          ORDER BY created_at DESC LIMIT 1;`,
    args: [params.targetType, normalizedTarget, params.purpose]
  });

  const row = otpRes.rows[0];
  if (!row) {
    throw new BadRequestError('No active verification code found. Please request a new one.', undefined, 'OTP_NOT_FOUND');
  }

  const nowIso = new Date().toISOString();
  if (String(row.expires_at) <= nowIso) {
    throw new BadRequestError('Verification code has expired. Please request a new one.', undefined, 'OTP_EXPIRED');
  }

  const attempts = Number(row.attempts);
  const maxAttempts = Number(row.max_attempts);
  if (attempts >= maxAttempts) {
    throw new RateLimitError('Maximum verification attempts exceeded. Please request a new code.');
  }

  const candidateHash = hashOtp(params.targetType, normalizedTarget, params.purpose, params.code);
  const matches = timingSafeEqualHex(candidateHash, String(row.code_hash));

  if (!matches) {
    await db.execute({
      sql: 'UPDATE otp_verifications SET attempts = attempts + 1 WHERE id = ?;',
      args: [String(row.id)]
    });
    throw new BadRequestError('Invalid verification code', undefined, 'OTP_INVALID');
  }

  await db.execute({
    sql: 'UPDATE otp_verifications SET consumed_at = ? WHERE id = ?;',
    args: [nowIso, String(row.id)]
  });

  return {
    otpId: String(row.id),
    userId: row.user_id ? String(row.user_id) : null
  };
}

export async function verifyOtpAndActivate(
  input: {
    targetType: 'EMAIL' | 'PHONE';
    targetValue: string;
    purpose: 'REGISTER' | 'LOGIN' | 'RESET_PASSWORD' | 'VERIFY_CONTACT';
    code: string;
    clientType: 'web' | 'mobile';
    deviceName?: string;
  },
  meta: RequestMetadata
): Promise<{ verified: true; session?: IssuedSessionResult }> {
  const db = await getDb();
  const normalizedTarget = input.targetType === 'EMAIL' ? input.targetValue.trim().toLowerCase() : input.targetValue.trim();

  const consumed = await consumeValidOtp({
    targetType: input.targetType,
    targetValue: normalizedTarget,
    purpose: input.purpose,
    code: input.code
  });

  if (input.purpose === 'RESET_PASSWORD') {
    return { verified: true };
  }

  const col = input.targetType === 'EMAIL' ? 'email' : 'phone';
  const userRes = await db.execute({
    sql: `SELECT id, role, status FROM users WHERE ${col} = ? LIMIT 1;`,
    args: [normalizedTarget]
  });
  const user = userRes.rows[0];
  if (!user) {
    throw new NotFoundError('User account not found', 'ACCOUNT_NOT_FOUND');
  }

  if (String(user.role) === 'SUPER_ADMIN') {
    throw new ForbiddenError('Super Admin accounts cannot use public OTP verification', 'ROLE_FORBIDDEN');
  }

  if (String(user.status) === 'SUSPENDED') {
    throw new ForbiddenError('This account is suspended. Contact support.', 'ACCOUNT_SUSPENDED');
  }

  const nowIso = new Date().toISOString();
  const verifiedCol = input.targetType === 'EMAIL' ? 'email_verified_at' : 'phone_verified_at';

  await db.execute({
    sql: `UPDATE users
          SET ${verifiedCol} = COALESCE(${verifiedCol}, ?),
              status = CASE WHEN status = 'PENDING_VERIFICATION' THEN 'ACTIVE' ELSE status END,
              updated_at = ?
          WHERE id = ?;`,
    args: [nowIso, nowIso, String(user.id)]
  });

  await recordAuditLog({
    actorUserId: String(user.id),
    actorRole: String(user.role),
    action: 'AUTH_OTP_VERIFIED',
    entityType: 'user',
    entityId: String(user.id),
    metadata: { purpose: input.purpose, targetType: input.targetType, otpId: consumed.otpId },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent
  });

  if (input.purpose === 'REGISTER' || input.purpose === 'LOGIN') {
    const session = await createSessionForUser(String(user.id), String(user.role) as UserRole, {
      deviceName: input.deviceName,
      devicePlatform: input.clientType === 'mobile' ? 'ANDROID' : 'WEB',
      meta
    });
    return { verified: true, session };
  }

  return { verified: true };
}

export async function loginUser(
  input: {
    identifier: string;
    password: string;
    clientType: 'web' | 'mobile';
    deviceName?: string;
    devicePlatform?: 'WEB' | 'ANDROID' | 'IOS' | 'API';
  },
  meta: RequestMetadata
): Promise<IssuedSessionResult> {
  const db = await getDb();
  const rawId = input.identifier.trim();
  const isEmail = rawId.includes('@');
  const normalized = isEmail ? rawId.toLowerCase() : rawId;

  const userRes = await db.execute({
    sql: `SELECT id, password_hash, role, status
          FROM users
          WHERE ${isEmail ? 'email' : 'phone'} = ?
          LIMIT 1;`,
    args: [normalized]
  });

  const user = userRes.rows[0];
  if (!user) {
    throw new UnauthorizedError('Invalid credentials', 'INVALID_CREDENTIALS');
  }

  const userId = String(user.id);
  const role = String(user.role) as UserRole;

  if (role === 'SUPER_ADMIN') {
    throw new ForbiddenError('Super Admin accounts must sign in via the private admin endpoint.', 'USE_ADMIN_PORTAL');
  }

  await assertNotLockedOut(userId);

  const check = await verifyPassword(input.password, String(user.password_hash));
  if (!check.valid) {
    await recordAuditLog({
      actorUserId: userId,
      actorRole: role,
      action: 'AUTH_LOGIN_FAILED',
      entityType: 'user',
      entityId: userId,
      metadata: { reason: 'bad_password' },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent
    });
    throw new UnauthorizedError('Invalid credentials', 'INVALID_CREDENTIALS');
  }

  const status = String(user.status);
  if (status === 'SUSPENDED') {
    throw new ForbiddenError('Account is suspended. Contact support.', 'ACCOUNT_SUSPENDED');
  }
  if (status === 'PENDING_VERIFICATION') {
    throw new ForbiddenError('Please verify your email or phone before signing in.', 'ACCOUNT_UNVERIFIED');
  }

  const nowIso = new Date().toISOString();
  if (check.needsRehash) {
    const newHash = await hashPassword(input.password);
    await db.execute({
      sql: 'UPDATE users SET password_hash = ?, last_login_at = ?, updated_at = ? WHERE id = ?;',
      args: [newHash, nowIso, nowIso, userId]
    });
  } else {
    await db.execute({
      sql: 'UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?;',
      args: [nowIso, nowIso, userId]
    });
  }

  const platform = input.devicePlatform ?? (input.clientType === 'mobile' ? 'ANDROID' : 'WEB');
  const session = await createSessionForUser(userId, role, {
    deviceName: input.deviceName,
    devicePlatform: platform,
    meta
  });

  await recordAuditLog({
    actorUserId: userId,
    actorRole: role,
    action: 'AUTH_LOGIN_SUCCESS',
    entityType: 'session',
    entityId: session.sessionId,
    metadata: { platform },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent
  });

  return session;
}

export async function loginSuperAdmin(
  input: {
    email: string;
    password: string;
    clientType: 'web' | 'mobile';
    deviceName?: string;
  },
  meta: RequestMetadata
): Promise<IssuedSessionResult> {
  if (
    env.superAdminAllowedIpsList.length > 0 &&
    meta.ipAddress &&
    !env.superAdminAllowedIpsList.includes(meta.ipAddress)
  ) {
    await recordAuditLog({
      actorRole: 'SUPER_ADMIN',
      action: 'ADMIN_LOGIN_BLOCKED_IP',
      entityType: 'admin_auth',
      metadata: { ipAddress: meta.ipAddress, email: input.email },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent
    });
    throw new ForbiddenError('Super Admin login not permitted from this IP address', 'ADMIN_IP_DENIED');
  }

  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT id, password_hash, role, status FROM users WHERE email = ? AND role = 'SUPER_ADMIN' LIMIT 1;`,
    args: [input.email.trim().toLowerCase()]
  });

  const admin = res.rows[0];
  if (!admin) {
    await recordAuditLog({
      actorRole: 'SUPER_ADMIN',
      action: 'ADMIN_LOGIN_FAILED',
      entityType: 'admin_auth',
      metadata: { email: input.email, reason: 'not_found' },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent
    });
    throw new UnauthorizedError('Invalid administrator credentials', 'INVALID_CREDENTIALS');
  }

  const adminId = String(admin.id);
  await assertNotLockedOut(adminId);

  const check = await verifyPassword(input.password, String(admin.password_hash));
  if (!check.valid) {
    await recordAuditLog({
      actorUserId: adminId,
      actorRole: 'SUPER_ADMIN',
      action: 'AUTH_LOGIN_FAILED',
      entityType: 'user',
      entityId: adminId,
      metadata: { portal: 'super_admin' },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent
    });
    throw new UnauthorizedError('Invalid administrator credentials', 'INVALID_CREDENTIALS');
  }

  if (String(admin.status) !== 'ACTIVE') {
    throw new ForbiddenError('Administrator account is inactive', 'ACCOUNT_INACTIVE');
  }

  const nowIso = new Date().toISOString();
  if (check.needsRehash) {
    const newHash = await hashPassword(input.password);
    await db.execute({
      sql: 'UPDATE users SET password_hash = ?, last_login_at = ?, updated_at = ? WHERE id = ?;',
      args: [newHash, nowIso, nowIso, adminId]
    });
  } else {
    await db.execute({
      sql: 'UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?;',
      args: [nowIso, nowIso, adminId]
    });
  }

  const session = await createSessionForUser(adminId, 'SUPER_ADMIN', {
    deviceName: input.deviceName ?? 'Super Admin Console',
    devicePlatform: 'WEB',
    meta
  });

  await recordAuditLog({
    actorUserId: adminId,
    actorRole: 'SUPER_ADMIN',
    action: 'ADMIN_LOGIN_SUCCESS',
    entityType: 'session',
    entityId: session.sessionId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent
  });

  return session;
}

export async function refreshSession(refreshToken: string, meta: RequestMetadata): Promise<IssuedSessionResult> {
  const db = await getDb();
  const tokenHash = sha256Hex(refreshToken);

  const res = await db.execute({
    sql: `SELECT s.id AS session_id, s.user_id, s.expires_at, s.revoked_at, u.role, u.status
          FROM sessions s
          JOIN users u ON u.id = s.user_id
          WHERE s.refresh_token_hash = ?
          LIMIT 1;`,
    args: [tokenHash]
  });

  const row = res.rows[0];
  if (!row) {
    throw new UnauthorizedError('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
  }

  if (row.revoked_at !== null) {
    throw new UnauthorizedError('Session has been revoked', 'SESSION_REVOKED');
  }

  const nowIso = new Date().toISOString();
  if (String(row.expires_at) <= nowIso) {
    throw new UnauthorizedError('Refresh token has expired', 'REFRESH_EXPIRED');
  }

  if (String(row.status) !== 'ACTIVE') {
    throw new ForbiddenError('Account is not active', 'ACCOUNT_INACTIVE');
  }

  const sessionId = String(row.session_id);
  const userId = String(row.user_id);
  const role = String(row.role) as UserRole;

  // Rotate refresh token atomically
  const newRefreshToken = generateOpaqueToken(48);
  const newRefreshHash = sha256Hex(newRefreshToken);
  const newExpiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_SECONDS * 1000).toISOString();

  await db.execute({
    sql: `UPDATE sessions
          SET refresh_token_hash = ?, expires_at = ?, last_active_at = ?, ip_address = COALESCE(?, ip_address)
          WHERE id = ? AND revoked_at IS NULL;`,
    args: [newRefreshHash, newExpiresAt, nowIso, meta.ipAddress ?? null, sessionId]
  });

  const accessToken = await signAccessToken({
    sub: userId,
    sid: sessionId,
    role
  });

  const user = await getSafeUserView(userId);
  return {
    user,
    sessionId,
    accessToken,
    refreshToken: newRefreshToken,
    expiresInSeconds: env.ACCESS_TOKEN_TTL_SECONDS
  };
}

export async function resetPasswordWithOtp(
  input: {
    targetType: 'EMAIL' | 'PHONE';
    targetValue: string;
    code: string;
    newPassword: string;
  },
  meta: RequestMetadata
): Promise<void> {
  const db = await getDb();
  const normalizedTarget = input.targetType === 'EMAIL' ? input.targetValue.trim().toLowerCase() : input.targetValue.trim();

  await consumeValidOtp({
    targetType: input.targetType,
    targetValue: normalizedTarget,
    purpose: 'RESET_PASSWORD',
    code: input.code
  });

  const col = input.targetType === 'EMAIL' ? 'email' : 'phone';
  const userRes = await db.execute({
    sql: `SELECT id, role FROM users WHERE ${col} = ? LIMIT 1;`,
    args: [normalizedTarget]
  });
  const user = userRes.rows[0];
  if (!user) {
    throw new NotFoundError('Account not found', 'ACCOUNT_NOT_FOUND');
  }

  if (String(user.role) === 'SUPER_ADMIN') {
    throw new ForbiddenError('Super Admin passwords cannot be reset through public endpoints', 'ROLE_FORBIDDEN');
  }

  const userId = String(user.id);
  const newHash = await hashPassword(input.newPassword);
  const nowIso = new Date().toISOString();

  const tx = await db.transaction('write');
  try {
    await tx.execute({
      sql: 'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?;',
      args: [newHash, nowIso, userId]
    });
    // Revoke every existing session upon password reset
    await tx.execute({
      sql: 'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL;',
      args: [nowIso, userId]
    });
    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  await recordAuditLog({
    actorUserId: userId,
    actorRole: String(user.role),
    action: 'AUTH_PASSWORD_RESET',
    entityType: 'user',
    entityId: userId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent
  });
}

export async function listUserSessions(userId: string, currentSessionId: string) {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT id, device_name, device_platform, ip_address, expires_at, revoked_at, last_active_at, created_at
          FROM sessions
          WHERE user_id = ? AND revoked_at IS NULL
          ORDER BY last_active_at DESC;`,
    args: [userId]
  });

  return res.rows.map((r) => ({
    id: String(r.id),
    deviceName: r.device_name ? String(r.device_name) : null,
    devicePlatform: r.device_platform ? String(r.device_platform) : null,
    ipAddress: r.ip_address ? String(r.ip_address) : null,
    expiresAt: String(r.expires_at),
    lastActiveAt: String(r.last_active_at),
    createdAt: String(r.created_at),
    isCurrent: String(r.id) === currentSessionId
  }));
}

export async function revokeSession(userId: string, sessionId: string): Promise<void> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const res = await db.execute({
    sql: 'UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL;',
    args: [nowIso, sessionId, userId]
  });

  if (res.rowsAffected === 0) {
    throw new NotFoundError('Active session not found', 'SESSION_NOT_FOUND');
  }
}

export async function revokeAllUserSessions(userId: string): Promise<number> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const res = await db.execute({
    sql: 'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL;',
    args: [nowIso, userId]
  });
  return res.rowsAffected;
}

export async function getCurrentUser(userId: string): Promise<SafeUserView> {
  return getSafeUserView(userId);
}

export async function updateCurrentUserProfile(
  userId: string,
  role: UserRole,
  input: Record<string, string | undefined>
): Promise<SafeUserView> {
  const db = await getDb();
  const nowIso = new Date().toISOString();

  if (role === 'OWNER') {
    await db.execute({
      sql: `UPDATE owner_profiles
            SET full_name = COALESCE(?, full_name),
                business_name = COALESCE(?, business_name),
                city = COALESCE(?, city),
                state = COALESCE(?, state),
                postal_code = COALESCE(?, postal_code),
                address = COALESCE(?, address),
                updated_at = ?
            WHERE user_id = ?;`,
      args: [
        input.fullName ?? null,
        input.businessName ?? null,
        input.city ?? null,
        input.state ?? null,
        input.postalCode ?? null,
        input.address ?? null,
        nowIso,
        userId
      ]
    });
  } else if (role === 'TENANT') {
    await db.execute({
      sql: `UPDATE tenant_profiles
            SET full_name = COALESCE(?, full_name),
                emergency_contact_name = COALESCE(?, emergency_contact_name),
                emergency_contact_phone = COALESCE(?, emergency_contact_phone),
                occupation = COALESCE(?, occupation),
                permanent_address = COALESCE(?, permanent_address),
                updated_at = ?
            WHERE user_id = ?;`,
      args: [
        input.fullName ?? null,
        input.emergencyContactName ?? null,
        input.emergencyContactPhone ?? null,
        input.occupation ?? null,
        input.permanentAddress ?? null,
        nowIso,
        userId
      ]
    });
  }

  return getSafeUserView(userId);
}
