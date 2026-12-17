import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Headphones } from 'lucide-react';
import { useMyNotifications } from '../../hooks/useLiveCrmSupport.ts';

const LAST_SEEN_KEY = 'besidemall_notifications_last_seen_at';

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-NG', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const NotificationBellPopover: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  const { data: notifications = [] } = useMyNotifications(enabled);
  const [open, setOpen] = useState(false);
  const [lastSeenAt, setLastSeenAt] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(LAST_SEEN_KEY);
      return raw ? Number(raw) || 0 : 0;
    } catch {
      return 0;
    }
  });
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  if (!enabled) return null;

  const unreadCount = notifications.filter((n) => {
    const ts = Date.parse(n.created_at);
    return Number.isFinite(ts) && ts > lastSeenAt;
  }).length;

  const handleToggle = () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen) {
      const now = Date.now();
      setLastSeenAt(now);
      try {
        localStorage.setItem(LAST_SEEN_KEY, String(now));
      } catch {
        // Ignore storage errors
      }
    }
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={handleToggle}
        aria-label="Notifications"
        aria-expanded={open}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-ink-muted transition-colors hover:border-brand hover:text-ink"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-2xl border border-line bg-surface p-3 shadow-lift">
          <div className="flex items-center justify-between border-b border-line pb-2">
            <span className="text-xs font-bold text-ink">
              Notifications ({notifications.length})
            </span>
            <Link
              to="/account#support"
              onClick={() => setOpen(false)}
              className="text-[11px] font-semibold text-brand hover:underline"
            >
              View All
            </Link>
          </div>

          <div className="mt-2 max-h-72 space-y-2 overflow-y-auto pr-0.5">
            {notifications.length === 0 ? (
              <p className="py-6 text-center text-xs text-ink-muted">
                No notifications yet. Order updates, KYC reviews, and BesideMall alerts appear here.
              </p>
            ) : (
              notifications.slice(0, 8).map((n) => (
                <div
                  key={n.id}
                  className="rounded-xl border border-line bg-bg p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">{n.title}</span>
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase ${
                        n.priority === 'urgent'
                          ? 'bg-danger/15 text-danger'
                          : n.priority === 'high'
                            ? 'bg-accent/15 text-accent'
                            : 'bg-brand/10 text-brand'
                      }`}
                    >
                      {n.priority}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-3 leading-relaxed text-ink-muted">{n.body}</p>
                  <p className="mt-1 text-[10px] text-ink-muted">{formatTime(n.created_at)}</p>
                </div>
              ))
            )}
          </div>

          <div className="mt-2.5 border-t border-line pt-2">
            <Link
              to="/account#support"
              onClick={() => setOpen(false)}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-surface-soft px-3 py-2 text-xs font-semibold text-brand hover:bg-emerald-soft"
            >
              <Headphones className="h-3.5 w-3.5" />
              Open Help &amp; Support Desk
            </Link>
          </div>
        </div>
      )}
    </div>
  );
};
