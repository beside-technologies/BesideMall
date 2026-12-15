import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Megaphone } from 'lucide-react';
import { Button } from '../ui/Button.tsx';
import { useSettings } from '../../context/SettingsContext.tsx';
import { useActiveAds, useTrackAdEvent } from '../../hooks/useCommerceFlows.ts';

interface SponsoredAdBannerProps {
  placement: 'home_banner' | 'category_top' | 'search_boost';
  className?: string;
}

export const SponsoredAdBanner: React.FC<SponsoredAdBannerProps> = ({
  placement,
  className = '',
}) => {
  const { selectedState } = useSettings();
  const { data: ads = [] } = useActiveAds(placement, selectedState);
  const trackEvent = useTrackAdEvent();
  const trackedIdRef = useRef<string | null>(null);

  const ad = ads[0] ?? null;

  useEffect(() => {
    if (!ad || trackedIdRef.current === ad.id) return;
    trackedIdRef.current = ad.id;
    trackEvent.mutate({ adId: ad.id, eventType: 'impression' });
  }, [ad, trackEvent]);

  if (!ad) return null;

  const isExternal = /^https?:\/\//i.test(ad.target_url);

  const ctaContent = (
    <Button size="sm" variant="accent">
      <span>{ad.cta_label || 'View Offer'}</span>
      <ArrowRight className="h-3.5 w-3.5" />
    </Button>
  );

  return (
    <div
      className={`overflow-hidden rounded-2xl border border-line bg-surface shadow-card ${className}`}
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex flex-1 items-center gap-4 p-5">
          {ad.media_url && (
            <img
              src={ad.media_url}
              alt={ad.title}
              loading="lazy"
              className="hidden h-20 w-32 shrink-0 rounded-xl border border-line object-cover sm:block"
            />
          )}
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-accent">
              <Megaphone className="h-3 w-3" /> Sponsored Promotion
            </span>
            <h2 className="mt-1 text-lg font-bold text-ink">{ad.title}</h2>
            {ad.subtitle && (
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-ink-muted">{ad.subtitle}</p>
            )}
          </div>
        </div>

        <div className="shrink-0 px-5 pb-5 sm:py-5">
          {isExternal ? (
            <a
              href={ad.target_url}
              target="_blank"
              rel="noreferrer"
              onClick={() => trackEvent.mutate({ adId: ad.id, eventType: 'click' })}
            >
              {ctaContent}
            </a>
          ) : (
            <Link
              to={ad.target_url || '/catalog'}
              onClick={() => trackEvent.mutate({ adId: ad.id, eventType: 'click' })}
            >
              {ctaContent}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
};
