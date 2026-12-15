import { isSupabaseConfigured, supabase } from './supabase.ts';

export type BesideMallBucket =
  | 'product-media'
  | 'payment-receipts'
  | 'dispatch-proofs'
  | 'kyc-documents';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'video/mp4',
]);

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

const CLOUDINARY_CLOUD_NAME = (
  import.meta.env.VITE_CLOUDINARY_CLOUD_NAME as string | undefined
)?.trim();

const CLOUDINARY_UPLOAD_PRESET = (
  import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET as string | undefined
)?.trim();

export interface UploadedFileResult {
  ok: boolean;
  path: string;
  previewUrl?: string;
  publicId?: string;
  provider: 'cloudinary' | 'local_preview';
  error?: string;
}

/**
 * Injects Cloudinary automatic format/quality & width transformations into Cloudinary delivery URLs.
 */
export function getOptimizedCloudinaryUrl(url: string, width = 800): string {
  const safeWidth = Math.max(80, Math.min(2400, Math.round(width)));
  if (
    !url ||
    !url.includes('res.cloudinary.com') ||
    !url.includes('/upload/') ||
    url.includes('/upload/f_auto')
  ) {
    return url;
  }
  return url.replace('/upload/', `/upload/f_auto,q_auto,w_${safeWidth}/`);
}

export async function uploadBesideMallFile(
  bucket: BesideMallBucket,
  folder: string,
  file: File
): Promise<UploadedFileResult> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return {
      ok: false,
      path: '',
      provider: 'local_preview',
      error: 'Unsupported file format. Upload JPG, PNG, WebP, MP4, or PDF.',
    };
  }

  if (file.size > MAX_FILE_BYTES) {
    return {
      ok: false,
      path: '',
      provider: 'local_preview',
      error: 'File exceeds the 5 MB size limit.',
    };
  }

  const cleanFolder = folder.replace(/[^a-zA-Z0-9_-]/g, '') || 'uploads';
  const targetFolder = `besidemall/${bucket}/${cleanFolder}`;

  // Path 1: Authenticated signed upload via Supabase Edge Function `cloudinary-sign`
  if (isSupabaseConfigured && supabase && CLOUDINARY_CLOUD_NAME) {
    try {
      const { data: signData, error: signError } = await supabase.functions.invoke(
        'cloudinary-sign',
        { body: { bucket, folder: cleanFolder } }
      );

      if (!signError && signData?.signature) {
        const form = new FormData();
        form.append('file', file);
        form.append('api_key', String(signData.apiKey));
        form.append('timestamp', String(signData.timestamp));
        form.append('signature', String(signData.signature));
        form.append('folder', String(signData.folder));
        if (signData.allowedFormats) {
          form.append('allowed_formats', String(signData.allowedFormats));
        }
        if (signData.deliveryType) {
          form.append('type', String(signData.deliveryType));
        }

        const res = await fetch(
          `https://api.cloudinary.com/v1_1/${encodeURIComponent(
            String(signData.cloudName || CLOUDINARY_CLOUD_NAME)
          )}/auto/upload`,
          { method: 'POST', body: form }
        );
        const json = (await res.json()) as {
          secure_url?: string;
          public_id?: string;
          error?: { message?: string };
        };

        if (!res.ok || !json.secure_url) {
          return {
            ok: false,
            path: '',
            provider: 'cloudinary',
            error: json.error?.message ?? 'Cloudinary signed upload failed',
          };
        }

        return {
          ok: true,
          path: json.secure_url,
          previewUrl: file.type.startsWith('image/')
            ? getOptimizedCloudinaryUrl(json.secure_url)
            : json.secure_url,
          publicId: json.public_id,
          provider: 'cloudinary',
        };
      }
    } catch {
      // Fall through cleanly to unsigned preset or local preview fallback
    }
  }

  // Path 2: Direct unsigned Cloudinary upload preset (public product-media only; never for private KYC/receipt/POD buckets)
  if (bucket === 'product-media' && CLOUDINARY_CLOUD_NAME && CLOUDINARY_UPLOAD_PRESET) {
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
      form.append('folder', targetFolder);

      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUDINARY_CLOUD_NAME)}/auto/upload`,
        { method: 'POST', body: form }
      );
      const json = (await res.json()) as {
        secure_url?: string;
        public_id?: string;
        error?: { message?: string };
      };

      if (!res.ok || !json.secure_url) {
        return {
          ok: false,
          path: '',
          provider: 'cloudinary',
          error: json.error?.message ?? 'Cloudinary upload failed',
        };
      }

      return {
        ok: true,
        path: json.secure_url,
        previewUrl: file.type.startsWith('image/')
          ? getOptimizedCloudinaryUrl(json.secure_url)
          : json.secure_url,
        publicId: json.public_id,
        provider: 'cloudinary',
      };
    } catch (err) {
      return {
        ok: false,
        path: '',
        provider: 'cloudinary',
        error: err instanceof Error ? err.message : 'Cloudinary network error',
      };
    }
  }

  // Path 3: Offline / sandbox local preview fallback
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  return {
    ok: true,
    path: `${targetFolder}/${Date.now()}-${safeName}`,
    previewUrl:
      typeof URL !== 'undefined' && file.type.startsWith('image/')
        ? URL.createObjectURL(file)
        : undefined,
    provider: 'local_preview',
  };
}
