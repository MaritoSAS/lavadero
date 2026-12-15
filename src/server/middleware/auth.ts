import type { NextFunction, Request, Response } from 'express';
import type { Profile, UserRole } from '../../types.ts';
import { getSupabaseAdmin, getSupabasePublic, isSchemaMissingError, isSupabaseConfigured } from '../supabase.ts';

export interface AuthenticatedRequest extends Request {
  authUserId?: string;
  profile?: Profile;
}

const ACCESS_COOKIE = 'lavadero_access_token';
const REFRESH_COOKIE = 'lavadero_refresh_token';

function isHttpsRequest(req: Request): boolean {
  return Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https');
}

export function setAuthCookies(
  req: Request,
  res: Response,
  accessToken: string,
  refreshToken: string
) {
  const secure = isHttpsRequest(req);
  const common = {
    httpOnly: true,
    secure,
    sameSite: (secure ? 'none' : 'lax') as 'none' | 'lax',
    path: '/',
  };
  res.cookie(ACCESS_COOKIE, accessToken, {
    ...common,
    maxAge: 60 * 60 * 1000,
  });
  res.cookie(REFRESH_COOKIE, refreshToken, {
    ...common,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookies(req: Request, res: Response) {
  const secure = isHttpsRequest(req);
  const common = {
    httpOnly: true,
    secure,
    sameSite: (secure ? 'none' : 'lax') as 'none' | 'lax',
    path: '/',
  };
  res.clearCookie(ACCESS_COOKIE, common);
  res.clearCookie(REFRESH_COOKIE, common);
}

export async function attachSessionIfPresent(req: AuthenticatedRequest, res: Response): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;

  const bearer = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7)
    : null;
  let accessToken = bearer || (req.cookies?.[ACCESS_COOKIE] as string | undefined) || null;
  const refreshToken = (req.cookies?.[REFRESH_COOKIE] as string | undefined) || null;

  if (!accessToken && !refreshToken) return false;

  const supabaseAdmin = getSupabaseAdmin();
  let userId: string | null = null;

  if (accessToken) {
    const { data, error } = await supabaseAdmin.auth.getUser(accessToken);
    if (!error && data.user) {
      userId = data.user.id;
    }
  }

  if (!userId && refreshToken) {
    const supabasePublic = getSupabasePublic();
    const { data, error } = await supabasePublic.auth.refreshSession({ refresh_token: refreshToken });
    if (!error && data.session && data.user) {
      userId = data.user.id;
      accessToken = data.session.access_token;
      setAuthCookies(req, res, data.session.access_token, data.session.refresh_token);
    }
  }

  if (!userId) return false;

  const { data: profile, error: profileErr } = await supabaseAdmin
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();

  if (profileErr) {
    if (isSchemaMissingError(profileErr)) {
      throw new Error('SCHEMA_NOT_INITIALIZED');
    }
    return false;
  }

  if (!profile || !profile.is_active) {
    return false;
  }

  req.authUserId = userId;
  req.profile = profile as Profile;
  return true;
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!isSupabaseConfigured()) {
    return res.status(503).json({
      code: 'SUPABASE_NOT_CONFIGURED',
      error: 'Falta configurar las credenciales de Supabase en las variables de entorno.',
    });
  }

  try {
    const ok = await attachSessionIfPresent(req, res);
    if (!ok || !req.profile) {
      return res.status(401).json({ error: 'Sesión requerida. Iniciá sesión para continuar.' });
    }
    return next();
  } catch (err) {
    if (err instanceof Error && err.message === 'SCHEMA_NOT_INITIALIZED') {
      return res.status(503).json({
        code: 'SCHEMA_NOT_INITIALIZED',
        error: 'Las tablas de PostgreSQL aún no fueron creadas en Supabase.',
      });
    }
    return res.status(401).json({ error: 'No se pudo verificar la sesión actual.' });
  }
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.profile) {
      return res.status(401).json({ error: 'Sesión requerida.' });
    }
    if (!allowedRoles.includes(req.profile.role)) {
      return res.status(403).json({ error: 'No tenés permisos suficientes para realizar esta acción.' });
    }
    return next();
  };
}
