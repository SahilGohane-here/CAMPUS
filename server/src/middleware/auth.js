import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { query } from '../config/db.js';
import { unauthorized, forbidden } from '../utils/errors.js';
import { ensureGuestUser } from '../controllers/authController.js';

export function signAccessToken(payload) {
  return jwt.sign(payload, env.jwtAccessSecret, {
    expiresIn: env.jwtAccessExpiresIn,
  });
}

export function verifyAccessToken(token) {
  return jwt.verify(token, env.jwtAccessSecret);
}

async function loadUserAuthContext(userId) {
  const [userRes, rolesRes] = await Promise.all([
    query(
      `SELECT id, full_name, username, email, email_verified, is_teacher, is_active
       FROM users WHERE id = $1`,
      [userId]
    ),
    query('SELECT role FROM user_roles WHERE user_id = $1', [userId]),
  ]);
  if (userRes.rowCount === 0) return null;
  const user = userRes.rows[0];
  if (!user.is_active) return null;
  const roles = rolesRes.rows.map((r) => r.role);
  return {
    id: user.id,
    fullName: user.full_name,
    username: user.username,
    email: user.email,
    emailVerified: user.email_verified,
    isTeacher: user.is_teacher,
    roles: roles.length > 0 ? roles : ['student'],
  };
}

export async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      if (env.noAuth) {
        const guestId = await ensureGuestUser();
        req.user = await loadUserAuthContext(guestId);
        return next();
      }
      return next(unauthorized('Authentication token missing', 'TOKEN_MISSING'));
    }

    let decoded;
    try {
      decoded = verifyAccessToken(token);
    } catch {
      return next(unauthorized('Invalid or expired access token', 'TOKEN_INVALID'));
    }

    const user = await loadUserAuthContext(decoded.sub);
    if (!user) {
      return next(unauthorized('Account not found or inactive', 'ACCOUNT_INACTIVE'));
    }

    req.user = user;
    await query('UPDATE users SET last_active_at = NOW() WHERE id = $1', [user.id]).catch(() => {});
    return next();
  } catch (err) {
    return next(err);
  }
}

export async function optionalAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      if (env.noAuth) {
        const guestId = await ensureGuestUser();
        req.user = await loadUserAuthContext(guestId);
        return next();
      }
      req.user = null;
      return next();
    }
    try {
      const decoded = verifyAccessToken(token);
      req.user = await loadUserAuthContext(decoded.sub);
    } catch {
      req.user = null;
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(unauthorized());
    }
    const hasRole = allowedRoles.some((r) => req.user.roles.includes(r));
    if (!hasRole) {
      return next(forbidden('Insufficient permissions', 'ROLE_REQUIRED'));
    }
    return next();
  };
}
