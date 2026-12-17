import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, Headphones } from 'lucide-react';
import { useMyNotifications, type LiveNotificationRow } from '../../hooks/useLiveCrmSupport.ts';

const READ_IDS_KEY = 'besidemall_notif_read_ids_v1';
const READ_ALL_BEFORE_KEY = 'besidemall_notif_read_all_before_v1';
const NOTIF_STATE_EVENT = 'besidemall:notif-read-change';

function loadReadIds(): Set<string> {
  try {
    const raw = localStorage.getItem(READ_IDS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function loadReadAllBefore(): number {
  try {
    const raw = localStorage.getItem(READ_ALL_BEFORE_KEY);
    return raw ? Number(raw) || 0 : 0;
  } catch {
    return 0;
  }
}

function isNotificationUnread(
  n: LiveNotificationRow,
  readIds: Set<string>,
  readAllBefore: number
): boolean {
  if (n.is_read) return false;
  if (readIds.has(n.id)) return false;
  const ts = Date.parse(n.created_at);
  if (Number.isFinite(ts) && ts <= readAllBefore) return false;
  return true;
}

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString('en-NG', { month: 'short', day: 'numeric' });
}

export function useUnreadNotificationCount(enabled: boolean): number {
  const { data: notifications = [] } = useMyNotifications(enabled);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const onChange = () => setTick((t) => t + 1);
    window.addEventListener(NOTIF_STATE_EVENT, onChange);
    return () => window.removeEventListener(NOTIF_STATE_EVENT, onChange);
  }, []);

  return useMemo(() => {
    void tick;
    const readIds = loadReadIds();
    const readAllBefore = loadReadAllBefore();
    return notifications.filter((n) => isNotificationUnread(n, readIds, readAllBefore)).length;
  }, [notifications, tick]);
}

export const NotificationBellPopover: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  const { data: notifications = [] } = useMyNotifications(enabled);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const [readIds, setReadIds] = useState<Set<string>>(() => loadReadIds());
  const [readAllBefore, setReadAllBefore] = useState<number>(() => loadReadAllBefore());
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onSync = () => {
      setReadIds(loadReadIds());
      setReadAllBefore(loadReadAllBefore());
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener(NOTIF_STATE_EVENT, onSync);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener(NOTIF_STATE_EVENT, onSync);
    };
  }, []);

  if (!enabled) return null;

  const unreadList = notifications.filter((n) => isNotificationUnread(n, readIds, readAllBefore));
  const unreadCount = unreadList.length;
  const visibleItems = tab === 'unread' ? unreadList : notifications;

  const markOneRead = (id: string) => {
    const next = new Set(readIds);
    next.add(id);
    setReadIds(next);
    try {
      localStorage.setItem(READ_IDS_KEY, JSON.stringify(Array.from(next).slice(-200)));
    } catch {
      // Ignore storage errors
    }
    window.dispatchEvent(new CustomEvent(NOTIF_STATE_EVENT));
  };

  const markAllRead = () => {
    const now = Date.now();
    setReadAllBefore(now);
    try {
      localStorage.setItem(READ_ALL_BEFORE_KEY, String(now));
    } catch {
      // Ignore storage errors
    }
    window.dispatchEvent(new CustomEvent(NOTIF_STATE_EVENT));
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Notifications"
        aria-expanded={open}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-ink-muted transition-colors hover:border-brand hover:text-ink"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-white shadow-sm">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-80 max-w-[92vw] rounded-2xl border border-line bg-surface p-3 shadow-lift sm:w-96">
          <div className="flex items-center justify-between gap-2 border-b border-line pb-2.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTab('all')}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  tab === 'all'
                    ? 'bg-emerald-soft text-brand'
                    : 'text-ink-muted hover:bg-surface-soft hover:text-ink'
                }`}
              >
                All ({notifications.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('unread')}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  tab === 'unread'
                    ? 'bg-emerald-soft text-brand'
                    : 'text-ink-muted hover:bg-surface-soft hover:text-ink'
                }`}
              >
                Unread ({unreadCount})
              </button>
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand hover:underline"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark all read
              </button>
            )}
          </div>

          <div className="mt-2 max-h-80 space-y-1.5 overflow-y-auto pr-0.5">
            {visibleItems.length === 0 ? (
              <div className="py-8 text-center text-xs text-ink-muted">
                <Bell className="mx-auto mb-2 h-5 w-5 opacity-40" />
                <p className="font-medium text-ink">
                  {tab === 'unread' ? 'You are all caught up' : 'No notifications yet'}
                </p>
                <p className="mt-0.5 text-[11px]">
                  Order updates, KYC reviews, and BesideMall alerts appear here in real time.
                </p>
              </div>
            ) : (
              visibleItems.slice(0, 12).map((n) => {
                const unread = isNotificationUnread(n, readIds, readAllBefore);
                return (
                  <div
                    key={n.id}
                    onClick={() => markOneRead(n.id)}
                    className={`cursor-pointer rounded-xl border p-3 text-xs transition ${
                      unread
                        ? 'border-brand/30 bg-emerald-soft/40 hover:bg-emerald-soft/70'
                        : 'border-line bg-bg hover:bg-surface-soft'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {unread && (
                          <span
                            aria-label="Unread"
                            className="h-2 w-2 shrink-0 rounded-full bg-brand"
                          />
                        )}
                        <span className="truncate font-semibold text-ink">{n.title}</span>
                      </div>
                      <span className="shrink-0 text-[10px] text-ink-muted">
                        {formatRelativeTime(n.created_at)}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-3 leading-relaxed text-ink-muted">{n.body}</p>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase ${
                          n.priority === 'urgent'
                            ? 'bg-danger/15 text-danger'
                            : n.priority === 'high'
                              ? 'bg-accent/15 text-accent'
                              : 'bg-brand/10 text-brand'
                        }`}
                      >
                        {n.priority}
                      </span>
                      {n.action_url && (
                        <Link
                          to={n.action_url}
                          onClick={() => setOpen(false)}
                          className="text-[11px] font-semibold text-brand hover:underline"
                        >
                          Open &rarr;
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-line pt-2.5">
            <Link
              to="/account#support"
              onClick={() => setOpen(false)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand px-3 py-2 text-xs font-semibold text-white hover:bg-brand-hover"
            >
              <Headphones className="h-3.5 w-3.5" />
              Help &amp; Support Desk
            </Link>
          </div>
        </div>
      )}
    </div>
  );
};
