import { supabase, isSupabaseConfigured } from './supabase';
import { processImageFile } from '../utils/imageUtils';

export const BRANDING_STORAGE_BUCKET = 'firm-branding';

export type BrandingAssetKind = 'logo' | 'seal' | 'letterhead' | 'signature';

export interface BrandingUploadResult {
  /** Safe image URI ready for immediate UI & html2canvas PDF rendering (prefers Supabase publicUrl if reachable, or embedded dataUrl) */
  assetUrl: string;
  /** High-res compressed local data URI fallback */
  dataUrl: string;
  /** Public Supabase Storage URL if uploaded to bucket */
  publicUrl?: string;
  /** Storage path inside the Supabase bucket */
  storagePath?: string;
  storedInSupabase: boolean;
  message?: string;
}

const STORAGE_KEYS: Record<BrandingAssetKind, string> = {
  logo: 'maps_firm_logo',
  seal: 'maps_company_seal',
  letterhead: 'maps_firm_letterhead',
  signature: 'maps_firm_signature',
};

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const header = parts[0] || '';
  const body = parts[1] || '';
  const mimeMatch = header.match(/data:([^;]+)/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';

  if (header.includes(';base64')) {
    const byteString = atob(body);
    const bytes = new Uint8Array(byteString.length);
    for (let i = 0; i < byteString.length; i++) {
      bytes[i] = byteString.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  }
  return new Blob([decodeURIComponent(body)], { type: mime });
}

/**
 * Processes an uploaded branding image (logo, letterhead, seal, or signature),
 * caches a compact data URL locally, and uploads it to the Supabase Storage
 * bucket (`firm-branding`) when configured.
 */
export async function uploadBrandingAsset(
  file: File,
  kind: BrandingAssetKind,
  tenantKey = 'default-firm'
): Promise<BrandingUploadResult> {
  const dataUrl = await processImageFile(file, kind === 'letterhead' ? 1600 : 1000, 600, 0.92);

  try {
    localStorage.setItem(STORAGE_KEYS[kind], dataUrl);
  } catch {
    // Quota guard; Supabase URL or in-memory state still works
  }

  if (!isSupabaseConfigured || !supabase) {
    return {
      assetUrl: dataUrl,
      dataUrl,
      storedInSupabase: false,
      message: 'Saved locally (Supabase Storage disabled in offline mode).',
    };
  }

  try {
    const { data: sessionRes } = await supabase.auth.getSession();
    const userId = sessionRes?.session?.user?.id || 'anonymous';
    const safeTenant = tenantKey.toLowerCase().replace(/[^a-z0-9-_]/g, '-').slice(0, 32) || 'firm';
    const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
    const storagePath = `${safeTenant}/${userId}/${kind}-${Date.now()}.${ext}`;

    // Upload processed blob for lightweight storage & clean rendering
    const uploadPayload = file.type.includes('svg') ? file : dataUrlToBlob(dataUrl);
    const { error: uploadErr } = await supabase.storage
      .from(BRANDING_STORAGE_BUCKET)
      .upload(storagePath, uploadPayload, {
        cacheControl: '3600',
        upsert: true,
        contentType: uploadPayload.type || file.type || 'image/png',
      });

    if (uploadErr) {
      return {
        assetUrl: dataUrl,
        dataUrl,
        storedInSupabase: false,
        message: uploadErr.message,
      };
    }

    const { data: publicUrlData } = supabase.storage
      .from(BRANDING_STORAGE_BUCKET)
      .getPublicUrl(storagePath);

    const publicUrl = publicUrlData?.publicUrl;

    // Best-effort sync of tenant logo/letterhead URLs in public.tenants
    if (publicUrl && (kind === 'logo' || kind === 'letterhead')) {
      const column = kind === 'logo' ? 'logo_url' : 'letterhead_url';
      try {
        await supabase
          .from('tenants')
          .update({ [column]: publicUrl, updated_at: new Date().toISOString() })
          .eq('code', tenantKey);
      } catch {
        // Non-blocking if tenant row uses auth metadata instead
      }
    }

    return {
      assetUrl: publicUrl || dataUrl,
      dataUrl,
      publicUrl,
      storagePath,
      storedInSupabase: Boolean(publicUrl),
      message: publicUrl ? `Uploaded to Supabase Storage (${BRANDING_STORAGE_BUCKET})` : undefined,
    };
  } catch (err: any) {
    return {
      assetUrl: dataUrl,
      dataUrl,
      storedInSupabase: false,
      message: err?.message || 'Supabase Storage upload unavailable; kept local asset.',
    };
  }
}

/**
 * Clears a branding asset from localStorage and optionally removes its Supabase Storage object.
 */
export async function removeBrandingAsset(kind: BrandingAssetKind, storagePath?: string): Promise<void> {
  try {
    localStorage.removeItem(STORAGE_KEYS[kind]);
  } catch {}

  if (isSupabaseConfigured && supabase && storagePath) {
    try {
      await supabase.storage.from(BRANDING_STORAGE_BUCKET).remove([storagePath]);
    } catch {}
  }
}
