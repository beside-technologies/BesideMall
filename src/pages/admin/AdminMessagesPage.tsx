import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Paperclip,
  Search,
  Send,
  UserCheck,
  X,
} from 'lucide-react';
import { uploadBesideMallFile } from '../../lib/storage.ts';
import {
  classifyAttachmentKind,
  useAdminDispatchNotification,
  useAdminNotificationRecipients,
  useAdminNotifications,
  useAdminUpdateSupportStatus,
  useSendSupportMessage,
  useSupportThreadMessages,
  useSupportThreads,
  type NotificationRecipientOption,
  type SupportAttachment,
} from '../../hooks/useLiveCrmSupport.ts';
import { SupportAttachmentPreview } from '../../components/support/SupportAttachmentPreview.tsx';

type AudienceRole = 'all' | 'client' | 'vendor' | 'rider' | 'direct';
type NotifyChannel = 'in_app' | 'email' | 'both';
type NotifyPriority = 'low' | 'normal' | 'high' | 'urgent';

function formatShortTime(iso: string): string {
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

export const AdminMessagesPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialAudienceParam = searchParams.get('audience') as AudienceRole | null;
  const initialAudience: AudienceRole =
    initialAudienceParam && ['all', 'client', 'vendor', 'rider', 'direct'].includes(initialAudienceParam)
      ? initialAudienceParam
      : 'vendor';
  const initialRecipientId = searchParams.get('recipientId') || '';
  const initialRecipientLabel = searchParams.get('recipientLabel') || searchParams.get('recipient') || '';

  const [audienceRole, setAudienceRole] = useState<AudienceRole>(initialAudience);
  const [recipientSearch, setRecipientSearch] = useState(
    initialAudience === 'direct' && !initialRecipientId ? initialRecipientLabel : ''
  );
  const [selectedRecipient, setSelectedRecipient] = useState<NotificationRecipientOption | null>(
    initialRecipientId
      ? {
          user_id: initialRecipientId,
          full_name: initialRecipientLabel || 'Selected Account',
          email: searchParams.get('recipientEmail') || '',
          account_type: 'client',
          business_name: null,
        }
      : null
  );
  const [channel, setChannel] = useState<NotifyChannel>('both');
  const [priority, setPriority] = useState<NotifyPriority>('normal');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [dispatchNotice, setDispatchNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Live recipient search (server-side autocomplete for 10,000+ clients)
  const { data: recipientMatches = [], isFetching: searchingRecipients } =
    useAdminNotificationRecipients(recipientSearch, audienceRole === 'direct');
  const { data: notifications = [], isLoading: loadingNotifications } = useAdminNotifications(true);
  const dispatchNotification = useAdminDispatchNotification();

  // Live Support Inbox
  const [threadStatusFilter, setThreadStatusFilter] = useState<'all' | 'open' | 'pending_reply' | 'resolved'>('all');
  const [threadSearch, setThreadSearch] = useState('');
  const { data: supportThreads = [], isLoading: loadingThreads } = useSupportThreads({
    status: threadStatusFilter,
    query: threadSearch,
    enabled: true,
  });

  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [replyAttachments, setReplyAttachments] = useState<SupportAttachment[]>([]);
  const [uploadingReplyFile, setUploadingReplyFile] = useState(false);
  const [inboxError, setInboxError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedThreadId && supportThreads.length > 0) {
      setSelectedThreadId(supportThreads[0].id);
    } else if (
      selectedThreadId &&
      supportThreads.length > 0 &&
      !supportThreads.some((t) => t.id === selectedThreadId)
    ) {
      setSelectedThreadId(supportThreads[0].id);
    }
  }, [supportThreads, selectedThreadId]);

  const activeThread = supportThreads.find((t) => t.id === selectedThreadId) ?? null;
  const { data: threadMessages = [] } = useSupportThreadMessages(activeThread?.id ?? null);
  const sendSupportReply = useSendSupportMessage();
  const updateThreadStatus = useAdminUpdateSupportStatus();

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    setDispatchNotice(null);
    if (!title.trim() || !body.trim()) return;
    if (audienceRole === 'direct' && !selectedRecipient?.user_id) {
      setDispatchNotice({
        type: 'err',
        text: 'Search and select a specific recipient from the directory before dispatching.',
      });
      return;
    }

    try {
      await dispatchNotification.mutateAsync({
        audienceRole,
        recipientUserId: audienceRole === 'direct' ? selectedRecipient?.user_id ?? null : null,
        channel,
        title: title.trim(),
        body: body.trim(),
        priority,
      });
      const targetLabel =
        audienceRole === 'direct'
          ? selectedRecipient?.full_name || selectedRecipient?.email || 'Selected Account'
          : audienceRole === 'all'
            ? 'Entire Platform'
            : `All ${audienceRole}s`;
      setDispatchNotice({
        type: 'ok',
        text: `Dispatched "${title.trim()}" to ${targetLabel}.`,
      });
      setTitle('');
      setBody('');
    } catch (err) {
      setDispatchNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to dispatch notification.',
      });
    }
  };

  const handleReplyFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || !activeThread) return;
    setUploadingReplyFile(true);
    setInboxError(null);
    const uploaded: SupportAttachment[] = [];

    for (const file of Array.from(files).slice(0, 4)) {
      const res = await uploadBesideMallFile(
        'dispatch-proofs',
        `support-admin-${activeThread.id.slice(0, 8)}`,
        file
      );
      if (res.ok && res.path) {
        uploaded.push({
          url: res.path,
          name: file.name,
          mime: file.type || 'application/octet-stream',
          kind: classifyAttachmentKind(file.type, file.name),
        });
      } else {
        setInboxError(
          res.error || `Failed to upload ${file.name}. Allowed: JPG, PNG, WebP, MP4, PDF (max 5 MB).`
        );
      }
    }

    if (uploaded.length > 0) {
      setReplyAttachments((prev) => [...prev, ...uploaded].slice(0, 5));
    }
    setUploadingReplyFile(false);
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread) return;
    if (!replyDraft.trim() && replyAttachments.length === 0) return;
    setInboxError(null);
    try {
      await sendSupportReply.mutateAsync({
        threadId: activeThread.id,
        body: replyDraft,
        attachments: replyAttachments,
      });
      setReplyDraft('');
      setReplyAttachments([]);
    } catch (err) {
      setInboxError(err instanceof Error ? err.message : 'Unable to send reply.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Left: Live Notification & Broadcast Composer */}
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-brand" />
            <h2 className="text-base font-semibold text-ink">
              Send Notification or Direct Alert
            </h2>
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            Persisted to Supabase. Search across all clients, vendors, and riders or broadcast to an entire group.
          </p>

          <form onSubmit={handleSendBroadcast} className="mt-4 space-y-3.5 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-medium text-ink-muted">Audience</span>
                <select
                  value={audienceRole}
                  onChange={(e) => {
                    const next = e.target.value as AudienceRole;
                    setAudienceRole(next);
                    if (next !== 'direct') setSelectedRecipient(null);
                  }}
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
                  onChange={(e) => setChannel(e.target.value as NotifyChannel)}
                  className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
                >
                  <option value="both">In-App + Email</option>
                  <option value="in_app">In-App Banner Only</option>
                  <option value="email">Email Alert Only</option>
                </select>
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="block">
                <span className="text-xs font-medium text-ink-muted">Target Recipient</span>
                {audienceRole === 'direct' ? (
                  selectedRecipient ? (
                    <div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-brand/40 bg-brand/5 px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="flex items-center gap-1 truncate font-semibold text-ink">
                          <UserCheck className="h-3.5 w-3.5 shrink-0 text-brand" />
                          <span className="truncate">{selectedRecipient.full_name}</span>
                        </p>
                        {selectedRecipient.email && (
                          <p className="truncate text-[11px] text-ink-muted">
                            {selectedRecipient.email}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRecipient(null);
                          setRecipientSearch('');
                        }}
                        aria-label="Clear selected recipient"
                        className="rounded-md p-1 text-ink-muted hover:bg-surface hover:text-danger"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="relative mt-1">
                      <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-ink-muted" />
                      <input
                        type="text"
                        value={recipientSearch}
                        onChange={(e) => setRecipientSearch(e.target.value)}
                        placeholder="Search name, email, phone..."
                        className="w-full rounded-xl border border-line bg-bg py-2 pl-8 pr-3 text-xs text-ink"
                      />
                      <div className="mt-1.5 max-h-40 overflow-y-auto rounded-xl border border-line bg-bg p-1 text-xs">
                        {searchingRecipients ? (
                          <p className="px-2 py-1.5 text-[11px] text-ink-muted">Searching directory...</p>
                        ) : recipientMatches.length === 0 ? (
                          <p className="px-2 py-1.5 text-[11px] text-ink-muted">
                            No matching accounts found.
                          </p>
                        ) : (
                          recipientMatches.map((opt) => (
                            <button
                              key={opt.user_id}
                              type="button"
                              onClick={() => setSelectedRecipient(opt)}
                              className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-surface-alt"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-ink">
                                  {opt.full_name}
                                  {opt.business_name ? ` (${opt.business_name})` : ''}
                                </p>
                                <p className="truncate text-[11px] text-ink-muted">{opt.email}</p>
                              </div>
                              <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-[10px] font-semibold uppercase text-brand">
                                {opt.account_type}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )
                ) : (
                  <div className="mt-1 rounded-xl border border-line bg-bg px-3 py-2 text-xs font-medium text-ink-muted">
                    {audienceRole === 'all'
                      ? 'All Clients, Vendors & Riders'
                      : audienceRole === 'client'
                        ? 'All Clients'
                        : audienceRole === 'vendor'
                          ? 'All Approved Vendors'
                          : 'All Dispatch Riders'}
                  </div>
                )}
              </div>

              <label className="block">
                <span className="text-xs font-medium text-ink-muted">Priority</span>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as NotifyPriority)}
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

            {dispatchNotice && (
              <div
                className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium ${
                  dispatchNotice.type === 'ok'
                    ? 'bg-success/10 text-success'
                    : 'bg-danger/10 text-danger'
                }`}
              >
                {dispatchNotice.type === 'ok' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                )}
                {dispatchNotice.text}
              </div>
            )}

            <button
              type="submit"
              disabled={dispatchNotification.isPending}
              className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {dispatchNotification.isPending ? 'Dispatching...' : 'Dispatch Notification'}
            </button>
          </form>
        </div>

        {/* Right: Dispatched Notifications History */}
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <h2 className="text-base font-semibold text-ink">
            Sent Notification Log ({notifications.length})
          </h2>
          <div className="mt-4 max-h-[440px] space-y-3 overflow-y-auto pr-1">
            {loadingNotifications ? (
              <div className="h-28 animate-pulse rounded-xl border border-line bg-bg" />
            ) : notifications.length === 0 ? (
              <p className="rounded-xl border border-line bg-bg p-4 text-xs text-ink-muted">
                No notifications dispatched yet. Sent alerts appear here immediately.
              </p>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  className="rounded-xl border border-line bg-bg p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-brand">
                      {n.recipient_label || n.audience_role}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-surface px-2 py-0.5 font-medium text-ink-muted">
                        {(n.channel || 'in_app').toUpperCase()}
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
                    {formatShortTime(n.created_at)}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Bottom: Live Two-Way Support Desk (with Images, Videos, and PDF Documents) */}
      <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink">
              Two-Way Operations Inbox ({supportThreads.length})
            </h2>
            <p className="text-xs text-ink-muted">
              Live support tickets from clients, vendors, and riders with full photo, video, and PDF attachment support.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-ink-muted" />
              <input
                type="text"
                value={threadSearch}
                onChange={(e) => setThreadSearch(e.target.value)}
                placeholder="Search subject, name, email..."
                className="rounded-xl border border-line bg-bg py-1.5 pl-8 pr-3 text-xs text-ink"
              />
            </div>
            <select
              aria-label="Filter support threads by status"
              value={threadStatusFilter}
              onChange={(e) =>
                setThreadStatusFilter(e.target.value as typeof threadStatusFilter)
              }
              className="rounded-xl border border-line bg-bg px-3 py-1.5 text-xs font-medium text-ink"
            >
              <option value="all">All Statuses</option>
              <option value="open">Open</option>
              <option value="pending_reply">Pending Reply</option>
              <option value="resolved">Resolved</option>
            </select>
          </div>
        </div>

        {inboxError && (
          <div className="mt-3 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs font-medium text-danger">
            {inboxError}
          </div>
        )}

        {loadingThreads ? (
          <div className="mt-4 h-36 animate-pulse rounded-xl border border-line bg-bg" />
        ) : supportThreads.length === 0 ? (
          <div className="mt-4 rounded-xl border border-line bg-bg p-6 text-center text-xs text-ink-muted">
            No support tickets match the current filter. When a client, vendor, or rider opens a ticket from their Account page, it appears here live.
          </div>
        ) : (
          <div className="mt-4 grid gap-4 lg:grid-cols-[290px_1fr]">
            <div className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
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
                    <span className="truncate font-semibold text-ink">
                      {thread.participant_name}
                    </span>
                    <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-[10px] font-semibold uppercase text-ink-muted">
                      {thread.participant_role}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-1 font-medium text-ink">{thread.subject}</p>
                  {thread.last_preview && (
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-ink-muted">
                      {thread.last_preview}
                    </p>
                  )}
                  <div className="mt-1.5 flex items-center justify-between text-[10px]">
                    <span className="font-semibold capitalize text-brand">
                      {thread.status.replace('_', ' ')}
                    </span>
                    <span className="text-ink-muted">
                      {formatShortTime(thread.last_message_at)}
                    </span>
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
                      {activeThread.participant_name} ({activeThread.participant_role})
                      {activeThread.participant_email ? ` · ${activeThread.participant_email}` : ''} ·
                      Category: {activeThread.category}
                    </p>
                  </div>
                  <select
                    aria-label="Support thread status"
                    value={activeThread.status}
                    onChange={(e) =>
                      void updateThreadStatus.mutateAsync({
                        threadId: activeThread.id,
                        status: e.target.value as 'open' | 'pending_reply' | 'resolved',
                      })
                    }
                    className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink"
                  >
                    <option value="open">Open</option>
                    <option value="pending_reply">Pending Reply</option>
                    <option value="resolved">Resolved</option>
                  </select>
                </div>

                <div className="my-4 max-h-[340px] space-y-3 overflow-y-auto pr-1">
                  {threadMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`max-w-xl rounded-xl p-3 text-xs ${
                        msg.sender_role === 'admin'
                          ? 'ml-auto bg-brand text-white'
                          : 'border border-line bg-surface text-ink'
                      }`}
                    >
                      <p
                        className={`text-[11px] font-semibold ${
                          msg.sender_role === 'admin' ? 'text-white/90' : 'text-brand'
                        }`}
                      >
                        {msg.sender_name} · {formatShortTime(msg.created_at)}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap leading-relaxed">{msg.body}</p>
                      <SupportAttachmentPreview
                        attachments={msg.attachments}
                        invertColors={msg.sender_role === 'admin'}
                      />
                    </div>
                  ))}
                </div>

                {replyAttachments.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {replyAttachments.map((att, idx) => (
                      <span
                        key={`${att.url}-${idx}`}
                        className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] text-ink"
                      >
                        <span className="max-w-[160px] truncate">{att.name}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setReplyAttachments((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          <X className="h-3 w-3 text-ink-muted hover:text-danger" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <form onSubmit={handleSendReply} className="mt-auto flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center justify-center rounded-xl border border-line bg-surface p-2 text-ink hover:border-brand">
                    <Paperclip className="h-4 w-4 text-brand" />
                    <input
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp,video/mp4,application/pdf"
                      disabled={uploadingReplyFile}
                      onChange={(e) => {
                        void handleReplyFiles(e.target.files);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                  <input
                    type="text"
                    value={replyDraft}
                    onChange={(e) => setReplyDraft(e.target.value)}
                    placeholder={
                      uploadingReplyFile
                        ? 'Uploading attachment...'
                        : 'Write an official admin reply or attach a photo/video/PDF...'
                    }
                    className="flex-1 rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink"
                  />
                  <button
                    type="submit"
                    disabled={sendSupportReply.isPending || uploadingReplyFile}
                    className="rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
                  >
                    {sendSupportReply.isPending ? 'Sending...' : 'Reply'}
                  </button>
                </form>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
