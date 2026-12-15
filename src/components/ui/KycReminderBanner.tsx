import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';

export const KycReminderBanner: React.FC = () => {
  const { user, profile, portalAccess } = useAuth();

  if (!user || !profile) return null;
  const isBusiness =
    profile.account_type === 'restaurant' ||
    profile.account_type === 'trader' ||
    profile.account_type === 'farmer' ||
    portalAccess.isVendor;

  if (!isBusiness) return null;

  const status = profile.kyc_status || 'unverified';
  if (status === 'verified' || status === 'pending_review') return null;

  const isRejected = status === 'rejected';

  return (
    <div className="border-b border-amber-300/70 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-100">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 sm:px-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            {isRejected
              ? 'Your Business KYC needs attention. Please re-upload your CAC document and passport photograph in Profile Settings.'
              : 'Complete your Business KYC (CAC certificate + passport photograph) to get verified and keep product listings unrestricted.'}
          </span>
        </div>
        <Link
          to="/account#kyc"
          className="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
        >
          <span>Complete KYC</span>
          <ArrowRight className="h-3 w-3" />
        </Link>
      </div>
    </div>
  );
};
