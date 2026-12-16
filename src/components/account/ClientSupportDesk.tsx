import React, { useEffect, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Headphones,
  Paperclip,
  Plus,
  Send,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { uploadBesideMallFile } from '../../lib/storage.ts';
import {
  classifyAttachmentKind,
  useCreateSupportThread,
  useMyNotifications,
  useSendSupportMessage,
  useSupportThreadMessages,
  useSupportThreads,
  type SupportAttachment,
} from '../../hooks/useLiveCrmSupport.ts';
import { SupportAttachmentPreview } from '../support/SupportAttachmentPreview.tsx';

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

export const ClientSupportDesk: React.FC = () => {
  const { user } = useAuth();
  const enabled = Boolean(user);

  const { data: notifications = [] } = useMyNotifications(enabled);
  const { data: threads = [], isLoading: loadingThreads } = useSupportThreads({
    status: 'all',
    enabled,
  });

  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);

  // New ticket form
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<'general' | 'order' | 'payment' | 'logistics' | 'catalog'>('order');
  const [newBody, setNewBody] = useState('');
  const [newAttachments, setNewAttachments] = useState<SupportAttachment[]>([]);

  // Reply form
  const [replyBody, setReplyBody] = useState('');
  const [replyAttachments, setReplyAttachments] = useState<SupportAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const createThread = useCreateSupportThread();
  const sendMessage = useSendSupportMessage();

  useEffect(() => {
    if (!selectedThreadId && threads.length > 0 && !creatingNew) {
      setSelectedThreadId(threads[0].id);
    }
  }, [threads, selectedThreadId, creatingNew]);

  const activeThread = threads.find((t) => t.id === selectedThreadId) ?? null;
  const { data: messages = [] } = useSupportThreadMessages(activeThread?.id ?? null);

  if (!user) return null;

  const handleFileUpload = async (
    files: FileList | null,
    target: 'new' | 'reply'
  ) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setNotice(null);
    const uploaded: SupportAttachment[] = [];

    for (const file of Array.from(files).slice(0, 4)) {
      const res = await uploadBesideMallFile('dispatch-proofs', `support-${user.id.slice(0, 8)}`, file);
      if (res.ok && res.path) {
        uploaded.push({
          url: res.path,
          name: file.name,
          mime: file.type || 'application/octet-stream',
          kind: classifyAttachmentKind(file.type, file.name),
        });
      } else {
        setNotice({
          type: 'err',
          text: res.error || `Could not upload ${file.name}. Use JPG, PNG, WebP, MP4, or PDF (max 5 MB).`,
        });
      }
    }

    if (uploaded.length > 0) {
      if (target === 'new') {
        setNewAttachments((prev) => [...prev, ...uploaded].slice(0, 5));
      } else {
        setReplyAttachments((prev) => [...prev, ...uploaded].slice(0, 5));
      }
    }
    setUploading(false);
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const res = await createThread.mutateAsync({
        subject,
        category,
        body: newBody,
        attachments: newAttachments,
      });
      setSubject('');
      setNewBody('');
      setNewAttachments([]);
      setCreatingNew(false);
      setSelectedThreadId(res.thread_id);
      setNotice({ type: 'ok', text: 'Support ticket opened. Our team will respond shortly.' });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to open support ticket.',
      });
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread) return;
    if (!replyBody.trim() && replyAttachments.length === 0) return;
    setNotice(null);
    try {
      await sendMessage.mutateAsync({
        threadId: activeThread.id,
        body: replyBody,
        attachments: replyAttachments,
      });
      setReplyBody('');
      setReplyAttachments([]);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to send reply.',
      });
    }
  };

  return (
    <section id="support" className="mt-8 space-y-6">
      {/* Live Notifications Banner Feed */}
      <div className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-brand" />
            <h2 className="text-sm font-bold text-ink">
              Platform Alerts &amp; Notifications ({notifications.length})
            </h2>
          </div>
          <span className="text-[11px] text-ink-muted">Live from BesideMall Operations</span>
        </div>

        {notifications.length === 0 ? (
          <p className="mt-3 text-xs text-ink-muted">
            No announcements or direct alerts yet. Important order, KYC, and dispatch notices appear here.
          </p>
        ) : (
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {notifications.slice(0, 6).map((n) => (
              <div
                key={n.id}
                className="rounded-xl border border-line bg-bg p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">{n.title}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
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
                <p className="mt-1 leading-relaxed text-ink-muted">{n.body}</p>
                <p className="mt-1.5 text-[10px] text-ink-muted">{formatShortTime(n.created_at)}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Help & Support Desk with Full Media & Document Uploads */}
      <div className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Headphones className="h-4 w-4 text-brand" />
            <div>
              <h2 className="text-sm font-bold text-ink">Help &amp; Support Desk</h2>
              <p className="text-xs text-ink-muted">
                Message BesideMall Support directly. Attach photos, MP4 videos, or PDF receipts/documents.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setCreatingNew((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            {creatingNew ? 'Back to Tickets' : 'New Support Ticket'}
          </button>
        </div>

        {notice && (
          <div
            className={`mt-3 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              notice.type === 'ok'
                ? 'border-emerald/30 bg-emerald-soft text-emerald'
                : 'border-red-300 bg-red-50 text-red-900'
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice.text}</span>
          </div>
        )}

        {creatingNew ? (
          <form onSubmit={handleCreateTicket} className="mt-4 space-y-3 rounded-xl border border-line bg-bg p-4 text-xs">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block sm:col-span-2">
                <span className="font-medium text-ink-muted">Subject</span>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g., Missing item in order BM-1042 or Bank receipt check"
                  className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
                />
              </label>
              <label className="block">
                <span className="font-medium text-ink-muted">Category</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as typeof category)}
                  className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
                >
                  <option value="order">Order Issue</option>
                  <option value="payment">Payment / Receipt</option>
                  <option value="logistics">Delivery / Rider</option>
                  <option value="catalog">Product / Quality</option>
                  <option value="general">General Help</option>
                </select>
              </label>
            </div>

            <label className="block">
              <span className="font-medium text-ink-muted">Message</span>
              <textarea
                rows={3}
                value={newBody}
                onChange={(e) => setNewBody(e.target.value)}
                placeholder="Describe your request clearly so our support team can resolve it fast..."
                className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand">
                <Paperclip className="h-3.5 w-3.5 text-brand" />
                {uploading ? 'Uploading...' : 'Attach Photo / Video / PDF'}
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,video/mp4,application/pdf"
                  disabled={uploading}
                  onChange={(e) => {
                    void handleFileUpload(e.target.files, 'new');
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>

              <button
                type="submit"
                disabled={createThread.isPending || uploading}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {createThread.isPending ? 'Submitting...' : 'Submit Ticket'}
              </button>
            </div>

            {newAttachments.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {newAttachments.map((att, idx) => (
                  <span
                    key={`${att.url}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] text-ink"
                  >
                    <span className="max-w-[160px] truncate">{att.name}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setNewAttachments((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label="Remove attachment"
                    >
                      <X className="h-3 w-3 text-ink-muted hover:text-danger" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </form>
        ) : loadingThreads ? (
          <div className="mt-4 h-32 animate-pulse rounded-xl border border-line bg-bg" />
        ) : threads.length === 0 ? (
          <div className="mt-4 rounded-xl border border-line bg-bg p-6 text-center text-xs">
            <p className="font-semibold text-ink">No support tickets yet</p>
            <p className="mt-1 text-ink-muted">
              Click "New Support Ticket" above to reach BesideMall Support with photos, videos, or PDF receipts.
            </p>
          </div>
        ) : (
          <div className="mt-4 grid gap-4 lg:grid-cols-[240px_1fr]">
            {/* Ticket list */}
            <div className="max-h-[380px] space-y-2 overflow-y-auto pr-1">
              {threads.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedThreadId(t.id)}
                  className={`w-full rounded-xl border p-3 text-left text-xs transition ${
                    activeThread?.id === t.id
                      ? 'border-brand bg-brand/5'
                      : 'border-line bg-bg hover:bg-surface-alt'
                  }`}
                >
                  <p className="line-clamp-1 font-semibold text-ink">{t.subject}</p>
                  <div className="mt-1 flex items-center justify-between text-[10px]">
                    <span className="capitalize text-brand">{t.status.replace('_', ' ')}</span>
                    <span className="text-ink-muted">{formatShortTime(t.last_message_at)}</span>
                  </div>
                </button>
              ))}
            </div>

            {/* Active ticket chat */}
            {activeThread && (
              <div className="flex flex-col rounded-xl border border-line bg-bg p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
                  <div>
                    <h3 className="text-sm font-semibold text-ink">{activeThread.subject}</h3>
                    <p className="text-[11px] text-ink-muted">
                      Category: {activeThread.category} · Status:{' '}
                      <span className="font-semibold capitalize text-brand">
                        {activeThread.status.replace('_', ' ')}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="my-3 max-h-[300px] space-y-2.5 overflow-y-auto pr-1">
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className={`max-w-md rounded-xl p-3 text-xs ${
                        m.is_mine
                          ? 'ml-auto bg-brand text-white'
                          : 'border border-line bg-surface text-ink'
                      }`}
                    >
                      <p
                        className={`text-[10px] font-semibold ${
                          m.is_mine ? 'text-white/85' : 'text-brand'
                        }`}
                      >
                        {m.sender_name} · {formatShortTime(m.created_at)}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap leading-relaxed">{m.body}</p>
                      <SupportAttachmentPreview
                        attachments={m.attachments}
                        invertColors={m.is_mine}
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
                        <span className="max-w-[140px] truncate">{att.name}</span>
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

                <form onSubmit={handleSendReply} className="mt-auto flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center justify-center rounded-xl border border-line bg-surface p-2 text-ink hover:border-brand">
                    <Paperclip className="h-4 w-4 text-brand" />
                    <input
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp,video/mp4,application/pdf"
                      disabled={uploading}
                      onChange={(e) => {
                        void handleFileUpload(e.target.files, 'reply');
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                  <input
                    type="text"
                    value={replyBody}
                    onChange={(e) => setReplyBody(e.target.value)}
                    placeholder={
                      uploading
                        ? 'Uploading attachment...'
                        : 'Write a message or attach a photo, video, or PDF...'
                    }
                    className="flex-1 rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink"
                  />
                  <button
                    type="submit"
                    disabled={sendMessage.isPending || uploading}
                    className="inline-flex items-center gap-1 rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send
                  </button>
                </form>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
