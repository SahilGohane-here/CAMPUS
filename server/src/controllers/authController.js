import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { query, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { signAccessToken } from '../middleware/auth.js';
import { generateRandomToken, sha256 } from '../utils/crypto.js';
import { asyncHandler, badRequest, conflict, forbidden, unauthorized } from '../utils/errors.js';
import { sendPasswordResetEmail, sendVerificationEmail } from '../services/emailService.js';
import { logActivity } from '../services/notificationService.js';

const BCRYPT_ROUNDS = env.nodeEnv === 'test' ? 6 : 12;

export const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  username: z
    .string()
    .trim()
    .min(3)
    .max(50)
    .regex(/^[a-zA-Z0-9_.-]+$/, 'Username may only contain letters, numbers, underscores, dots, and hyphens'),
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128),
  college: z.string().trim().max(180).optional().default(''),
  university: z.string().trim().max(180).optional().default(''),
  course: z.string().trim().max(120).optional().default(''),
  branch: z.string().trim().max(120).optional().default(''),
});

export const loginSchema = z.object({
  identifier: z.string().trim().min(2).max(255),
  password: z.string().min(1).max(128),
});

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(10),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email().max(255),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(10),
  newPassword: z.string().min(8).max(128),
});

function getRefreshCookieSameSite() {
  if (!env.isProd) return 'lax';
  try {
    const clientOrigin = new URL(env.clientUrl.split(',')[0].trim()).origin;
    const appOrigin = new URL(env.appUrl).origin;
    return clientOrigin !== appOrigin ? 'none' : 'lax';
  } catch {
    return 'lax';
  }
}

function setRefreshCookie(res, rawRefreshToken) {
  res.cookie('campus_refresh', rawRefreshToken, {
    httpOnly: true,
    secure: env.isProd,
    sameSite: getRefreshCookieSameSite(),
    maxAge: env.jwtRefreshExpiresDays * 24 * 60 * 60 * 1000,
    path: '/api/auth',
  });
}

function clearRefreshCookie(res) {
  res.clearCookie('campus_refresh', {
    httpOnly: true,
    secure: env.isProd,
    sameSite: getRefreshCookieSameSite(),
    path: '/api/auth',
  });
}

async function issueSessionTokens(client, userId, req) {
  const rawRefresh = generateRandomToken(48);
  const refreshHash = sha256(rawRefresh);
  const familyId = uuidv4();
  const expiresAt = new Date(Date.now() + env.jwtRefreshExpiresDays * 24 * 60 * 60 * 1000);

  await client.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at, user_agent, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      userId,
      refreshHash,
      familyId,
      expiresAt,
      String(req.headers['user-agent'] || '').slice(0, 250),
      String(req.ip || '').slice(0, 64),
    ]
  );

  const accessToken = signAccessToken({ sub: userId });
  return { accessToken, rawRefresh };
}

export async function fetchFullUserPayload(userId) {
  const [res, rolesRes] = await Promise.all([
    query(
      `SELECT u.id, u.full_name, u.username, u.email, u.email_verified, u.is_teacher,
              u.teacher_verified_at, u.created_at,
              p.bio, p.avatar_key, p.cover_key, p.college, p.university, p.course, p.branch, p.semester,
              p.profession, p.certifications, p.privacy_settings, p.notification_settings
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE u.id = $1`,
      [userId]
    ),
    query('SELECT role FROM user_roles WHERE user_id = $1', [userId]),
  ]);
  if (res.rowCount === 0) return null;
  const row = res.rows[0];
  const roles = rolesRes.rows.map((r) => r.role);
  return {
    id: row.id,
    fullName: row.full_name,
    username: row.username,
    email: row.email,
    emailVerified: row.email_verified,
    isTeacher: row.is_teacher,
    teacherVerifiedAt: row.teacher_verified_at,
    roles: roles.length > 0 ? roles : ['student'],
    bio: row.bio || '',
    avatarKey: row.avatar_key || null,
    coverKey: row.cover_key || null,
    college: row.college || '',
    university: row.university || '',
    course: row.course || '',
    branch: row.branch || '',
    semester: row.semester || '',
    profession: row.profession || '',
    certifications: Array.isArray(row.certifications) ? row.certifications : [],
    privacySettings: row.privacy_settings,
    notificationSettings: row.notification_settings,
    createdAt: row.created_at,
  };
}

export const register = asyncHandler(async (req, res) => {
  const data = req.validatedBody;
  const email = data.email.toLowerCase();
  const username = data.username.toLowerCase();

  const existing = await query(
    'SELECT id, email, username FROM users WHERE LOWER(email) = $1 OR LOWER(username) = $2',
    [email, username]
  );
  if (existing.rowCount > 0) {
    const match = existing.rows[0];
    if (match.email.toLowerCase() === email) {
      throw conflict('An account with this email already exists', 'EMAIL_TAKEN');
    }
    throw conflict('This username is already taken', 'USERNAME_TAKEN');
  }

  const passwordHash = await bcrypt.hash(data.password, BCRYPT_ROUNDS);
  const rawVerifyToken = generateRandomToken(32);
  const verifyTokenHash = sha256(rawVerifyToken);

  const { userId, session } = await withTransaction(async (client) => {
    const userRes = await client.query(
      `INSERT INTO users (full_name, username, email, password_hash, is_teacher)
       VALUES ($1, $2, $3, $4, FALSE)
       RETURNING id`,
      [data.fullName, username, email, passwordHash]
    );
    const createdUserId = userRes.rows[0].id;

    await client.query(
      `INSERT INTO user_profiles (user_id, college, university, course, branch, semester)
       VALUES ($1, $2, $3, $4, $5, '')`,
      [createdUserId, data.college, data.university, data.course, data.branch]
    );

    // Every new user starts as student; teacher badge can only be assigned by platform_admin
    await client.query(
      `INSERT INTO user_roles (user_id, role) VALUES ($1, 'student')`,
      [createdUserId]
    );

    await client.query(
      `INSERT INTO email_verifications (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [createdUserId, verifyTokenHash, new Date(Date.now() + 24 * 60 * 60 * 1000)]
    );

    const issued = await issueSessionTokens(client, createdUserId, req);
    return { userId: createdUserId, session: issued };
  });

  await sendVerificationEmail({ to: email, fullName: data.fullName, token: rawVerifyToken }).catch(() => {});
  await logActivity({ userId, action: 'user_registered', entityType: 'user', entityId: userId });

  setRefreshCookie(res, session.rawRefresh);
  const user = await fetchFullUserPayload(userId);

  res.status(201).json({
    accessToken: session.accessToken,
    user,
    ...(env.nodeEnv === 'test' ? { devVerificationToken: rawVerifyToken } : {}),
  });
});

export const login = asyncHandler(async (req, res) => {
  const { identifier, password } = req.validatedBody;
  const normalized = identifier.toLowerCase();

  const userRes = await query(
    `SELECT id, password_hash, is_active FROM users
     WHERE LOWER(email) = $1 OR LOWER(username) = $1`,
    [normalized]
  );

  if (userRes.rowCount === 0) {
    throw unauthorized('Invalid credentials', 'INVALID_CREDENTIALS');
  }

  const record = userRes.rows[0];
  if (!record.is_active) {
    throw unauthorized('This account has been deactivated', 'ACCOUNT_DISABLED');
  }

  const valid = await bcrypt.compare(password, record.password_hash);
  if (!valid) {
    throw unauthorized('Invalid credentials', 'INVALID_CREDENTIALS');
  }

  const session = await withTransaction(async (client) => {
    await client.query('UPDATE users SET last_active_at = NOW() WHERE id = $1', [record.id]);
    return issueSessionTokens(client, record.id, req);
  });

  setRefreshCookie(res, session.rawRefresh);
  const user = await fetchFullUserPayload(record.id);

  res.json({
    accessToken: session.accessToken,
    user,
  });
});

export const refresh = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.campus_refresh;
  if (!rawToken) {
    throw unauthorized('Refresh token missing', 'REFRESH_MISSING');
  }

  const tokenHash = sha256(rawToken);
  const existingRes = await query('SELECT * FROM refresh_tokens WHERE token_hash = $1', [tokenHash]);
  if (existingRes.rowCount === 0) {
    clearRefreshCookie(res);
    throw unauthorized('Invalid refresh token', 'REFRESH_INVALID');
  }

  const stored = existingRes.rows[0];
  if (stored.revoked_at) {
    // Token reuse detected: revoke the entire token family
    await query(
      'UPDATE refresh_tokens SET revoked_at = NOW() WHERE family_id = $1 AND revoked_at IS NULL',
      [stored.family_id]
    );
    clearRefreshCookie(res);
    throw unauthorized('Refresh token has been revoked. Please log in again.', 'REFRESH_REUSED');
  }

  if (new Date(stored.expires_at) <= new Date()) {
    clearRefreshCookie(res);
    throw unauthorized('Refresh token expired', 'REFRESH_EXPIRED');
  }

  const nextRaw = generateRandomToken(48);
  const nextHash = sha256(nextRaw);
  const expiresAt = new Date(Date.now() + env.jwtRefreshExpiresDays * 24 * 60 * 60 * 1000);

  await withTransaction(async (client) => {
    const insertRes = await client.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at, user_agent, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [
        stored.user_id,
        nextHash,
        stored.family_id,
        expiresAt,
        String(req.headers['user-agent'] || '').slice(0, 250),
        String(req.ip || '').slice(0, 64),
      ]
    );
    await client.query(
      'UPDATE refresh_tokens SET revoked_at = NOW(), replaced_by_token_id = $1 WHERE id = $2',
      [insertRes.rows[0].id, stored.id]
    );
  });

  setRefreshCookie(res, nextRaw);
  const accessToken = signAccessToken({ sub: stored.user_id });
  const user = await fetchFullUserPayload(stored.user_id);

  res.json({ accessToken, user });
});

export const logout = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.campus_refresh;
  if (rawToken) {
    await query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1', [
      sha256(rawToken),
    ]);
  }
  clearRefreshCookie(res);
  res.json({ success: true });
});

export const verifyEmail = asyncHandler(async (req, res) => {
  const { token } = req.validatedBody;
  const tokenHash = sha256(token);

  const resToken = await query(
    'SELECT * FROM email_verifications WHERE token_hash = $1',
    [tokenHash]
  );
  if (resToken.rowCount === 0) {
    throw badRequest('Invalid verification token', 'INVALID_TOKEN');
  }

  const record = resToken.rows[0];
  if (record.used_at) {
    throw badRequest('Verification token has already been used', 'TOKEN_USED');
  }
  if (new Date(record.expires_at) <= new Date()) {
    throw badRequest('Verification token has expired', 'TOKEN_EXPIRED');
  }

  await withTransaction(async (client) => {
    await client.query('UPDATE email_verifications SET used_at = NOW() WHERE id = $1', [record.id]);
    await client.query('UPDATE users SET email_verified = TRUE, updated_at = NOW() WHERE id = $1', [
      record.user_id,
    ]);
  });

  res.json({ verified: true });
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const email = req.validatedBody.email.toLowerCase();
  const userRes = await query('SELECT id, full_name, email FROM users WHERE LOWER(email) = $1', [
    email,
  ]);

  let devResetToken;
  if (userRes.rowCount > 0) {
    const user = userRes.rows[0];
    const rawToken = generateRandomToken(32);
    devResetToken = rawToken;
    await query(
      `INSERT INTO password_resets (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id, sha256(rawToken), new Date(Date.now() + 60 * 60 * 1000)]
    );
    await sendPasswordResetEmail({
      to: user.email,
      fullName: user.full_name,
      token: rawToken,
    }).catch(() => {});
  }

  res.json({
    message: 'If an account matches that email, a password reset link has been sent.',
    ...(env.nodeEnv === 'test' && devResetToken ? { devResetToken } : {}),
  });
});

export const resetPassword = asyncHandler(async (req, res) => {
  const { token, newPassword } = req.validatedBody;
  const tokenHash = sha256(token);

  const resetRes = await query('SELECT * FROM password_resets WHERE token_hash = $1', [tokenHash]);
  if (resetRes.rowCount === 0) {
    throw badRequest('Invalid password reset token', 'INVALID_TOKEN');
  }

  const record = resetRes.rows[0];
  if (record.used_at || new Date(record.expires_at) <= new Date()) {
    throw badRequest('Password reset token is invalid or expired', 'TOKEN_EXPIRED');
  }

  const newHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await withTransaction(async (client) => {
    await client.query('UPDATE password_resets SET used_at = NOW() WHERE id = $1', [record.id]);
    await client.query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [
      newHash,
      record.user_id,
    ]);
    await client.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [
      record.user_id,
    ]);
  });

  res.json({ reset: true });
});

export async function ensureGuestUser() {
  const guestUsername = 'campus_guest';
  const guestEmail = 'guest@campus.local';

  const existing = await query('SELECT id FROM users WHERE username = $1 LIMIT 1', [guestUsername]);
  if (existing.rowCount > 0) {
    return existing.rows[0].id;
  }

  const passwordHash = await bcrypt.hash(generateRandomToken(24), BCRYPT_ROUNDS);
  return withTransaction(async (client) => {
    const again = await client.query('SELECT id FROM users WHERE username = $1 LIMIT 1', [guestUsername]);
    if (again.rowCount > 0) return again.rows[0].id;

    const inserted = await client.query(
      `INSERT INTO users (full_name, username, email, password_hash, email_verified, is_teacher)
       VALUES ('Campus Guest', $1, $2, $3, TRUE, FALSE)
       RETURNING id`,
      [guestUsername, guestEmail, passwordHash]
    );
    const guestId = inserted.rows[0].id;

    await client.query(
      `INSERT INTO user_profiles (user_id, bio)
       VALUES ($1, 'Guest testing account (NO_AUTH=true)')
       ON CONFLICT (user_id) DO NOTHING`,
      [guestId]
    );
    await client.query(
      `INSERT INTO user_roles (user_id, role)
       VALUES ($1, 'student')
       ON CONFLICT (user_id, role) DO NOTHING`,
      [guestId]
    );
    return guestId;
  });
}

export const guestSession = asyncHandler(async (req, res) => {
  if (!env.noAuth) {
    throw forbidden('Authentication is required (NO_AUTH is disabled).', 'NO_AUTH_DISABLED');
  }
  const guestId = await ensureGuestUser();
  const accessToken = signAccessToken({ sub: guestId });
  const user = await fetchFullUserPayload(guestId);
  res.json({ accessToken, user, noAuthMode: true });
});

export const me = asyncHandler(async (req, res) => {
  const user = await fetchFullUserPayload(req.user.id);
  res.json({ user });
});
