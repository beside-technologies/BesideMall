import { useQuery } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '../lib/supabase.ts';

export interface PortalAccessSummary {
  isStaff: boolean;
  staffNeedsMfa: boolean;
  canAccessAdmin: boolean;
  isVendor: boolean;
  isRider: boolean;
}

const EMPTY_ACCESS: PortalAccessSummary = {
  isStaff: false,
  staffNeedsMfa: false,
  canAccessAdmin: false,
  isVendor: false,
  isRider: false,
};

export function useMyPortalAccess(userId?: string | null) {
  return useQuery<PortalAccessSummary>({
    queryKey: ['portal-access', userId],
    enabled: Boolean(userId && isSupabaseConfigured && supabase),
    staleTime: 60_000,
    queryFn: async () => {
      if (!supabase || !userId) return EMPTY_ACCESS;
      const { data, error } = await supabase.rpc('get_my_portal_access');
      if (error || !data) return EMPTY_ACCESS;
      const raw = data as {
        is_staff?: boolean;
        staff_active_unverified_mfa?: boolean;
        is_vendor?: boolean;
        is_rider?: boolean;
      };
      const isStaff = Boolean(raw.is_staff);
      const staffNeedsMfa = Boolean(raw.staff_active_unverified_mfa);
      return {
        isStaff,
        staffNeedsMfa,
        canAccessAdmin: isStaff || staffNeedsMfa,
        isVendor: Boolean(raw.is_vendor),
        isRider: Boolean(raw.is_rider),
      };
    },
  });
}
