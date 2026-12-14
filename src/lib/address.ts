import { ALL_NIGERIA_STATES } from './catalogData.ts';
import { isSupabaseConfigured, supabase } from './supabase.ts';
import { reportError } from './telemetry.ts';

export interface SavedDeliveryAddress {
  fullName: string;
  phone: string;
  state: string;
  city: string;
  streetAddress: string;
}

const STORAGE_KEY = 'bm_saved_delivery_address_v1';

const VALID_STATES = new Set<string>(ALL_NIGERIA_STATES);

export function isValidDeliveryAddress(
  value: Partial<SavedDeliveryAddress> | null | undefined
): boolean {
  if (!value) return false;
  return (
    Boolean(value.fullName?.trim()) &&
    Boolean(value.phone?.trim()) &&
    Boolean(value.state && VALID_STATES.has(value.state)) &&
    Boolean(value.city?.trim()) &&
    Boolean(value.streetAddress?.trim())
  );
}

function readLocalAddress(): SavedDeliveryAddress | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedDeliveryAddress>;
    if (
      !parsed.fullName &&
      !parsed.phone &&
      !parsed.state &&
      !parsed.city &&
      !parsed.streetAddress
    ) {
      return null;
    }
    return {
      fullName: parsed.fullName?.trim() ?? '',
      phone: parsed.phone?.trim() ?? '',
      state:
        parsed.state && VALID_STATES.has(parsed.state) ? parsed.state : 'Lagos',
      city: parsed.city?.trim() ?? '',
      streetAddress: parsed.streetAddress?.trim() ?? '',
    };
  } catch {
    return null;
  }
}

function writeLocalAddress(address: SavedDeliveryAddress): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(address));
  } catch {
    // Ignore storage quota errors in restricted browsing contexts.
  }
}

/**
 * Loads the buyer's saved delivery address from `public.profiles` when signed
 * in with Supabase, falling back to `localStorage`.
 */
export async function loadSavedDeliveryAddress(
  userId?: string | null
): Promise<SavedDeliveryAddress | null> {
  if (isSupabaseConfigured && supabase && userId) {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('full_name, phone, default_state, default_city, default_address')
        .eq('id', userId)
        .maybeSingle();

      if (error) {
        reportError(error, { area: 'address', action: 'load_profile_address' });
      } else if (data) {
        const fromProfile: SavedDeliveryAddress = {
          fullName: String(data.full_name ?? '').trim(),
          phone: String(data.phone ?? '').trim(),
          state:
            data.default_state && VALID_STATES.has(String(data.default_state))
              ? String(data.default_state)
              : 'Lagos',
          city: String(data.default_city ?? '').trim(),
          streetAddress: String(data.default_address ?? '').trim(),
        };

        if (isValidDeliveryAddress(fromProfile)) {
          writeLocalAddress(fromProfile);
          return fromProfile;
        }

        const local = readLocalAddress();
        if (local) return local;

        if (fromProfile.fullName || fromProfile.phone || fromProfile.city || fromProfile.streetAddress) {
          return fromProfile;
        }
        return null;
      }
    } catch (err) {
      reportError(err, { area: 'address', action: 'load_profile_address_exception' });
    }
  }

  return readLocalAddress();
}

/**
 * Persists the buyer's default delivery address locally and, when authenticated,
 * updates their `public.profiles` record.
 */
export async function saveDeliveryAddress(
  address: SavedDeliveryAddress,
  userId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const normalized: SavedDeliveryAddress = {
    fullName: address.fullName.trim(),
    phone: address.phone.trim(),
    state: VALID_STATES.has(address.state) ? address.state : 'Lagos',
    city: address.city.trim(),
    streetAddress: address.streetAddress.trim(),
  };

  writeLocalAddress(normalized);

  if (isSupabaseConfigured && supabase && userId) {
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          full_name: normalized.fullName,
          phone: normalized.phone,
          default_state: normalized.state,
          default_city: normalized.city,
          default_address: normalized.streetAddress,
        })
        .eq('id', userId);

      if (error) {
        reportError(error, { area: 'address', action: 'save_profile_address' });
        return { ok: false, error: error.message };
      }
    } catch (err) {
      reportError(err, { area: 'address', action: 'save_profile_address_exception' });
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to save profile address.',
      };
    }
  }

  return { ok: true };
}
