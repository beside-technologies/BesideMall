import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bell, CheckCircle2, Send } from 'lucide-react';
import { PlatformNotificationItem, useAdminCrm } from '../../context/AdminCrmContext.tsx';

export const AdminMessagesPage: React.FC = () => {
  const {
    clients,
    vendors,
    notifications,
    supportThreads,
    sendPlatformNotification,
    replyToSupportThread,
    updateSupportThreadStatus,
  } = useAdminCrm();

  const [searchParams] = useSearchParams();
  const initialAudience =
    (searchParams.get('audience') as PlatformNotificationItem['audienceRole']) || 'vendor';
  const initialRecipient = searchParams.get('recipient') || '';

  const [audienceRole, setAudienceRole] =
    useState<PlatformNotificationItem['audienceRole']>(initialAudience);
  const [recipientName, setRecipientName] = useState(
    initialRecipient || 'All Approved Foodstuff Vendors'
  );
  const [channel, setChannel] = useState<PlatformNotificationItem['channel']>('both');
  const [priority, setPriority] = useState<PlatformNotificationItem['priority']>('normal');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sentFeedback, setSentFeedback] = useState<string | null>(null);

  const [selectedThreadId, setSelectedThreadId] = useState<string>(
    supportThreads[0]?.id ?? ''
  );
  const [replyDraft, setReplyDraft] = useState('');

  const activeThread =
    supportThreads.find((t) => t.id === selectedThreadId) ?? supportThreads[0];

  const handleAudienceChange = (next: PlatformNotificationItem['audienceRole']) => {
    setAudienceRole(next);
    if (next === 'all') setRecipientName('All Clients, Vendors & Riders');
    else if (next === 'client') setRecipientName('All Active Clients');
    else if (next === 'vendor') setRecipientName('All Approved Foodstuff Vendors');
    else if (next === 'rider') setRecipientName('All Active Dispatch Riders');
    else setRecipientName(clients[0]?.fullName ?? 'Selected Account');
  };

  const handleSendBroadcast = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    const item = sendPlatformNotification({
      audienceRole,
      recipientName: recipientName.trim() || 'Platform Audience',
      channel,
      title: title.trim(),
      body: body.trim(),
      priority,
    });
    setSentFeedback(`Dispatched "${item.title}" to ${item.recipientName} (${item.channel}).`);
    setTitle('');
    setBody('');
  };

  const handleSendReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !replyDraft.trim()) return;
    replyToSupportThread(activeThread.id, replyDraft);
    setReplyDraft('');
  };

  const directOptions = [
    ...clients.map((c) => `${c.fullName} (Client)`),
    ...vendors.map((v) => `${v.businessName} (Vendor)`),
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Left: Notification & Broadcast Composer */}
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-brand" />
            <h2 className="text-base font-semibold text-ink">
              Send Notification or Direct Alert
            </h2>
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            Reach clients, verified food vendors, or dispatch riders via in-app banner and/or email.
          </p>

          <form onSubmit={handleSendBroadcast} className="mt-4 space-y-3.5 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-medium text-ink-muted">Audience</span>
                <select
                  value={audienceRole}
                  onChange={(e) =>
                    handleAudienceChange(
                      e.target.value as PlatformNotificationItem['audienceRole']
                    )
                  }
                  className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
                >
                  <option value="vendor">All Vendors</option>
                  <option value="client">All Clients</option>
                  <option value="rider">All Riders</option>
                  <option value="all">Entire Platform</option>
                  <option value="direct">Specific Client / Vendor</option>
                </select>
              </label>

              <label className="block">
                <span className="text-xs font-medium text-ink-muted">Channel</span>
                <select
                  value={channel}
                  onChange={(e) =>
                    setChannel(e.target.value as PlatformNotificationItem['channel'])
                  }
                  className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
                >
                  <option value="both">In-App + Email</option>
                  <option value="in_app">In-App Banner Only</option>
                  <option value="email">Email Alert Only</option>
                </select>
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-medium text-ink-muted">Target Recipient</span>
                {audienceRole === 'direct' ? (
                  <select
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
                  >
                    {directOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
                  />
                )}
              </label>

              <label className="block">
                <span className="text-xs font-medium text-ink-muted">Priority</span>
                <select
                  value={priority}
                  onChange={(e) =>
                    setPriority(e.target.value as PlatformNotificationItem['priority'])
                  }
                  className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
                >
                  <option value="normal">Normal</option>
                  <option value="high">High (Operational)</option>
                  <option value="urgent">Urgent (Immediate)</option>
                </select>
              </label>
            </div>

            <label className="block">
              <span className="text-xs font-medium text-ink-muted">Notification Title</span>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Sealed Pouch Weigh-In Reminder Before Dispatch"
                className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-ink-muted">Message</span>
              <textarea
                rows={3}
                required
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write concise instructions or update for the recipient..."
                className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
              />
            </label>

            {sentFeedback && (
              <div className="flex items-center gap-2 rounded-xl bg-success/10 px-3 py-2 text-xs font-medium text-success">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {sentFeedback}
              </div>
            )}

            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-xs font-semibold text-white hover:bg-brand-hover"
            >
              <Send className="h-3.5 w-3.5" />
              Dispatch Notification
            </button>
          </form>
        </div>

        {/* Right: Dispatched Notifications History */}
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <h2 className="text-base font-semibold text-ink">
            Sent Notification Log ({notifications.length})
          </h2>
          <div className="mt-4 max-h-[420px] space-y-3 overflow-y-auto pr-1">
            {notifications.map((n) => (
              <div
                key={n.id}
                className="rounded-xl border border-line bg-bg p-3.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-brand">{n.recipientName}</span>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-full bg-surface px-2 py-0.5 font-medium text-ink-muted">
                      {n.channel.toUpperCase()}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-semibold uppercase ${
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
                </div>
                <p className="mt-1.5 text-sm font-semibold text-ink">{n.title}</p>
                <p className="mt-1 leading-relaxed text-ink-muted">{n.body}</p>
                <p className="mt-2 text-[11px] text-ink-muted">
                  By {n.sentBy} · {n.createdAt}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom: Two-Way Vendor / Client / Rider Support Desk */}
      <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
        <h2 className="text-base font-semibold text-ink">Two-Way Operations Inbox</h2>
        <div className="mt-4 grid gap-4 lg:grid-cols-[280px_1fr]">
          <div className="space-y-2">
            {supportThreads.map((thread) => (
              <button
                key={thread.id}
                type="button"
                onClick={() => setSelectedThreadId(thread.id)}
                className={`w-full rounded-xl border p-3 text-left text-xs transition-colors ${
                  activeThread?.id === thread.id
                    ? 'border-brand bg-brand/5'
                    : 'border-line bg-bg hover:bg-surface-alt'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">{thread.participantName}</span>
                  <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] font-semibold uppercase text-ink-muted">
                    {thread.participantRole}
                  </span>
                </div>
                <p className="mt-1 line-clamp-1 font-medium text-ink-muted">{thread.subject}</p>
                <div className="mt-1.5 flex items-center justify-between text-[11px]">
                  <span className="text-brand">{thread.status.replace('_', ' ')}</span>
                  <span className="text-ink-muted">{thread.lastMessageAt}</span>
                </div>
              </button>
            ))}
          </div>

          {activeThread && (
            <div className="flex flex-col rounded-xl border border-line bg-bg p-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-ink">{activeThread.subject}</h3>
                  <p className="text-xs text-ink-muted">
                    {activeThread.participantName} ({activeThread.participantRole}) · Category:{' '}
                    {activeThread.category}
                  </p>
                </div>
                <select
                  aria-label="Support thread status"
                  value={activeThread.status}
                  onChange={(e) =>
                    updateSupportThreadStatus(
                      activeThread.id,
                      e.target.value as typeof activeThread.status
                    )
                  }
                  className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink"
                >
                  <option value="open">Open</option>
                  <option value="pending_reply">Pending Reply</option>
                  <option value="resolved">Resolved</option>
                </select>
              </div>

              <div className="my-4 space-y-3">
                {activeThread.messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`max-w-xl rounded-xl p-3 text-xs ${
                      msg.senderRole === 'admin'
                        ? 'ml-auto bg-brand text-white'
                        : 'border border-line bg-surface text-ink'
                    }`}
                  >
                    <p
                      className={`font-semibold ${
                        msg.senderRole === 'admin' ? 'text-white/90' : 'text-brand'
                      }`}
                    >
                      {msg.senderName} · {msg.createdAt}
                    </p>
                    <p className="mt-1 leading-relaxed">{msg.body}</p>
                  </div>
                ))}
              </div>

              <form onSubmit={handleSendReply} className="mt-auto flex gap-2">
                <input
                  type="text"
                  value={replyDraft}
                  onChange={(e) => setReplyDraft(e.target.value)}
                  placeholder="Write an official admin reply..."
                  className="flex-1 rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-hover"
                >
                  Reply
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
