import { createClient } from '@supabase/supabase-js';

// Environment variables configured in .env or deployment host (supports both VITE_ and unprefixed)
const supabaseUrl: string =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) ||
  (typeof import.meta !== 'undefined' && import.meta.env?.SUPABASE_URL) ||
  (typeof import.meta !== 'undefined' && (import.meta.env as any)?.NEXT_PUBLIC_SUPABASE_URL) ||
  (typeof process !== 'undefined' && process.env?.VITE_SUPABASE_URL) ||
  (typeof process !== 'undefined' && process.env?.SUPABASE_URL) ||
  '';

const supabaseAnonKey: string =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY) ||
  (typeof import.meta !== 'undefined' && import.meta.env?.SUPABASE_ANON_KEY) ||
  (typeof import.meta !== 'undefined' && (import.meta.env as any)?.NEXT_PUBLIC_SUPABASE_ANON_KEY) ||
  (typeof process !== 'undefined' && process.env?.VITE_SUPABASE_ANON_KEY) ||
  (typeof process !== 'undefined' && process.env?.SUPABASE_ANON_KEY) ||
  '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const SESSION_STORAGE_KEY = 'maps_supabase_session';
export const INTENDED_ROUTE_STORAGE_KEY = 'maps_intended_route';
const SESSION_REFRESH_BUFFER_MS = 25 * 60 * 1000; // Refresh proactively when <25 mins left

// Supabase client instance
export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storage: typeof window !== 'undefined' ? window.localStorage : undefined,
      },
    })
  : null;

/**
 * Safely reads persisted session JSON from localStorage.
 */
export function readStoredAuthSession(): any | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Safely syncs or clears the persisted session JSON in localStorage.
 */
export function persistAuthSession(session: any | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (session) {
      window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    } else {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {}
}

/**
 * Validates that a stored session has a real non-expired token.
 * Rejects offline mock tokens whenever Supabase auth is configured.
 */
export function isValidSessionPayload(session: any, requireRealSupabaseToken: boolean = isSupabaseConfigured): boolean {
  if (!session || typeof session !== 'object') return false;
  const token = session.access_token;
  if (typeof token !== 'string' || !token.trim()) return false;

  if (requireRealSupabaseToken && (token === 'local-session-token' || token === 'mock-recovery-session')) {
    return false;
  }

  if (typeof session.expires_at === 'number' && session.expires_at > 0) {
    if (session.expires_at * 1000 <= Date.now()) {
      return false;
    }
  }

  return true;
}

/**
 * Retrieves an active Supabase session and proactively refreshes it if expired
 * or nearing expiry so active users are never logged out mid-workflow.
 */
export async function ensureFreshSupabaseSession(fallbackStoredSession?: any): Promise<any | null> {
  if (!supabase) {
    const candidate = fallbackStoredSession ?? readStoredAuthSession();
    return isValidSessionPayload(candidate, false) ? candidate : null;
  }

  const stored = fallbackStoredSession ?? readStoredAuthSession();

  try {
    const { data: { session }, error } = await supabase.auth.getSession();

    if (session && isValidSessionPayload(session, true)) {
      const expiresAtMs = typeof session.expires_at === 'number' ? session.expires_at * 1000 : 0;
      const isNearingExpiry = expiresAtMs > 0 && expiresAtMs - Date.now() < SESSION_REFRESH_BUFFER_MS;

      if (isNearingExpiry && session.refresh_token) {
        const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
        if (!refreshErr && refreshed?.session && isValidSessionPayload(refreshed.session, true)) {
          persistAuthSession(refreshed.session);
          return refreshed.session;
        }
      }

      persistAuthSession(session);
      return session;
    }

    // Attempt recovery using a Supabase refresh_token from session or stored backup if present
    const candidateRefreshToken = session?.refresh_token || stored?.refresh_token;
    if (
      typeof candidateRefreshToken === 'string' &&
      candidateRefreshToken.trim() &&
      candidateRefreshToken !== 'local-refresh-token'
    ) {
      const { data: recovered, error: recoverErr } = await supabase.auth.refreshSession({
        refresh_token: candidateRefreshToken,
      });
      if (!recoverErr && recovered?.session && isValidSessionPayload(recovered.session, true)) {
        persistAuthSession(recovered.session);
        return recovered.session;
      }
    }

    if (!error && !session) {
      persistAuthSession(null);
      return null;
    }

    // If session exists in Supabase with an unexpired token or recovery failed cleanly
    if (session && isValidSessionPayload(session, true)) {
      persistAuthSession(session);
      return session;
    }

    return null;
  } catch {
    const current = readStoredAuthSession();
    return isValidSessionPayload(current, true) ? current : null;
  }
}

/**
 * Health check helper to test database connectivity
 */
export async function testSupabaseConnection(): Promise<{ ok: boolean; message: string; data?: any }> {
  if (!supabase) {
    return {
      ok: false,
      message: 'Supabase URL and Anon Key are not yet defined in .env (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)',
    };
  }

  try {
    const { data, error } = await supabase.from('ports').select('locode, name').limit(3);
    if (error) {
      return { ok: false, message: error.message };
    }
    return { ok: true, message: 'Connected to Supabase PostgreSQL successfully', data };
  } catch (err: any) {
    return { ok: false, message: err?.message || 'Unknown network error' };
  }
}
