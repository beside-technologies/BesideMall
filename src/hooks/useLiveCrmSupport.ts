import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '../lib/supabase.ts';

let realtimeChannelSeq = 0;

export type SupportAttachmentKind = 'image' | 'video' | 'document';

export interface SupportAttachment {
  url: string;
  name: string;
  mime: string;
  kind: SupportAttachmentKind;
}

export interface CrmClientRow {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  account_type: string;
  business_name: string | null;
  default_state: string;
  default_city: string;
  kyc_status: 'unverified' | 'pending_review' | 'verified' | 'rejected' | string;
  cac_or_nin: string | null;
  cac_document_url: string | null;
  passport_photo_url: string | null;
  total_orders: number;
  lifetime_spend_kobo: number;
  created_at: string;
}

export interface CrmClientsPageResult {
  total_count: number;
  page: number;
  page_size: number;
  rows: CrmClientRow[];
}

export interface NotificationRecipientOption {
  user_id: string;
  full_name: string;
  email: string;
  account_type: string;
  business_name: string | null;
}

export interface LiveNotificationRow {
  id: string;
  audience_role: 'all' | 'client' | 'vendor' | 'rider' | 'direct';
  recipient_user_id?: string | null;
  recipient_label?: string;
  channel?: 'in_app' | 'email' | 'both';
  title: string;
  body: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  action_url?: string | null;
  is_read?: boolean;
  created_at: string;
}

export interface SupportThreadSummary {
  id: string;
  participant_user_id: string;
  participant_role: 'client' | 'vendor' | 'rider' | string;
  participant_name: string;
  participant_email: string;
  subject: string;
  category: 'general' | 'order' | 'payment' | 'logistics' | 'catalog' | string;
  status: 'open' | 'pending_reply' | 'resolved';
  last_message_at: string;
  created_at: string;
  message_count: number;
  last_preview: string | null;
}

export interface SupportMessageRow {
  id: string;
  sender_user_id: string | null;
  sender_role: 'client' | 'vendor' | 'rider' | 'admin' | string;
  sender_name: string;
  is_mine: boolean;
  body: string;
  attachments: SupportAttachment[];
  created_at: string;
}

export function classifyAttachmentKind(mime: string, fileName: string): SupportAttachmentKind {
  const m = (mime || '').toLowerCase();
  const n = (fileName || '').toLowerCase();
  if (m.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif)$/.test(n)) return 'image';
  if (m.startsWith('video/') || /\.(mp4|webm|mov)$/.test(n)) return 'video';
  return 'document';
}

export function useAdminCrmClients(params: {
  query: string;
  accountType: string;
  kycStatus: string;
  page: number;
  pageSize?: number;
  enabled?: boolean;
}) {
  const { query, accountType, kycStatus, page, pageSize = 25, enabled = true } = params;
  return useQuery<CrmClientsPageResult>({
    queryKey: ['admin-crm-clients', query, accountType, kycStatus, page, pageSize],
    enabled: Boolean(enabled && isSupabaseConfigured && supabase),
    placeholderData: (prev) => prev,
    queryFn: async () => {
      if (!supabase) return { total_count: 0, page: 1, page_size: pageSize, rows: [] };
      const { data, error } = await supabase.rpc('admin_search_crm_clients', {
        p_query: query.trim() || null,
        p_account_type: accountType || 'all',
        p_kyc_status: kycStatus || 'all',
        p_page: page,
        p_page_size: pageSize,
      });
      if (error) throw new Error(error.message);
      const res = (data ?? {}) as Partial<CrmClientsPageResult>;
      return {
        total_count: Number(res.total_count ?? 0),
        page: Number(res.page ?? page),
        page_size: Number(res.page_size ?? pageSize),
        rows: Array.isArray(res.rows) ? res.rows : [],
      };
    },
  });
}

export function useAdminNotificationRecipients(query: string, enabled = true) {
  return useQuery<NotificationRecipientOption[]>({
    queryKey: ['admin-notification-recipients', query],
    enabled: Boolean(enabled && isSupabaseConfigured && supabase),
    staleTime: 10_000,
    queryFn: async () => {
      if (!supabase) return [];
      const { data, error } = await supabase.rpc('admin_search_notification_recipients', {
        p_query: query.trim() || null,
        p_limit: 15,
      });
      if (error) throw new Error(error.message);
      return Array.isArray(data) ? (data as NotificationRecipientOption[]) : [];
    },
  });
}

export function useAdminNotifications(enabled = true) {
  return useQuery<LiveNotificationRow[]>({
    queryKey: ['admin-notifications-list'],
    enabled: Boolean(enabled && isSupabaseConfigured && supabase),
    queryFn: async () => {
      if (!supabase) return [];
      const { data, error } = await supabase.rpc('admin_list_notifications', { p_limit: 50 });
      if (error) throw new Error(error.message);
      return Array.isArray(data) ? (data as LiveNotificationRow[]) : [];
    },
  });
}

export function useAdminDispatchNotification() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      audienceRole: 'all' | 'client' | 'vendor' | 'rider' | 'direct';
      recipientUserId?: string | null;
      channel: 'in_app' | 'email' | 'both';
      title: string;
      body: string;
      priority: 'low' | 'normal' | 'high' | 'urgent';
      actionUrl?: string | null;
    }) => {
      if (!supabase) throw new Error('Supabase is not configured.');
      const { data, error } = await supabase.rpc('admin_dispatch_notification', {
        p_audience_role: input.audienceRole,
        p_recipient_user_id: input.recipientUserId ?? null,
        p_channel: input.channel,
        p_title: input.title,
        p_body: input.body,
        p_priority: input.priority,
        p_action_url: input.actionUrl ?? null,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; id: string };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin-notifications-list'] });
      void qc.invalidateQueries({ queryKey: ['my-notifications'] });
    },
  });
}

export function useMyNotifications(enabled = true) {
  const qc = useQueryClient();

  useEffect(() => {
    if (!enabled || !isSupabaseConfigured || !supabase) return;
    const channelName = `my-notifications-rt-${++realtimeChannelSeq}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications' },
        () => {
          void qc.invalidateQueries({ queryKey: ['my-notifications'] });
        }
      )
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [enabled, qc]);

  return useQuery<LiveNotificationRow[]>({
    queryKey: ['my-notifications'],
    enabled: Boolean(enabled && isSupabaseConfigured && supabase),
    queryFn: async () => {
      if (!supabase) return [];
      const { data, error } = await supabase.rpc('get_my_notifications', { p_limit: 25 });
      if (error) throw new Error(error.message);
      return Array.isArray(data) ? (data as LiveNotificationRow[]) : [];
    },
  });
}

export function useSupportThreads(params: {
  status?: string;
  query?: string;
  enabled?: boolean;
}) {
  const { status = 'all', query = '', enabled = true } = params;
  const qc = useQueryClient();

  useEffect(() => {
    if (!enabled || !isSupabaseConfigured || !supabase) return;
    const channelName = `support-threads-rt-${++realtimeChannelSeq}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'support_threads' },
        () => {
          void qc.invalidateQueries({ queryKey: ['support-threads'] });
        }
      )
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [enabled, qc]);

  return useQuery<SupportThreadSummary[]>({
    queryKey: ['support-threads', status, query],
    enabled: Boolean(enabled && isSupabaseConfigured && supabase),
    queryFn: async () => {
      if (!supabase) return [];
      const { data, error } = await supabase.rpc('get_support_threads', {
        p_status: status || 'all',
        p_query: query.trim() || null,
        p_limit: 50,
      });
      if (error) throw new Error(error.message);
      return Array.isArray(data) ? (data as SupportThreadSummary[]) : [];
    },
  });
}

export function useSupportThreadMessages(threadId: string | null) {
  const qc = useQueryClient();

  useEffect(() => {
    if (!threadId || !isSupabaseConfigured || !supabase) return;
    const channelName = `support-messages-${threadId}-rt-${++realtimeChannelSeq}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'support_messages',
          filter: `thread_id=eq.${threadId}`,
        },
        () => {
          void qc.invalidateQueries({ queryKey: ['support-thread-messages', threadId] });
          void qc.invalidateQueries({ queryKey: ['support-threads'] });
        }
      )
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [threadId, qc]);

  return useQuery<SupportMessageRow[]>({
    queryKey: ['support-thread-messages', threadId],
    enabled: Boolean(threadId && isSupabaseConfigured && supabase),
    queryFn: async () => {
      if (!supabase || !threadId) return [];
      const { data, error } = await supabase.rpc('get_support_thread_messages', {
        p_thread_id: threadId,
      });
      if (error) throw new Error(error.message);
      return Array.isArray(data) ? (data as SupportMessageRow[]) : [];
    },
  });
}

export function useCreateSupportThread() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      subject: string;
      category: 'general' | 'order' | 'payment' | 'logistics' | 'catalog';
      body: string;
      attachments: SupportAttachment[];
    }) => {
      if (!supabase) throw new Error('Supabase is not configured.');
      const { data, error } = await supabase.rpc('create_support_thread', {
        p_subject: input.subject,
        p_category: input.category,
        p_body: input.body,
        p_attachments: input.attachments,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; thread_id: string };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['support-threads'] });
    },
  });
}

export function useSendSupportMessage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      threadId: string;
      body: string;
      attachments: SupportAttachment[];
    }) => {
      if (!supabase) throw new Error('Supabase is not configured.');
      const { data, error } = await supabase.rpc('send_support_message', {
        p_thread_id: input.threadId,
        p_body: input.body,
        p_attachments: input.attachments,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; id: string };
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ['support-thread-messages', vars.threadId] });
      void qc.invalidateQueries({ queryKey: ['support-threads'] });
    },
  });
}

export function useAdminUpdateSupportStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      threadId: string;
      status: 'open' | 'pending_reply' | 'resolved';
    }) => {
      if (!supabase) throw new Error('Supabase is not configured.');
      const { data, error } = await supabase.rpc('admin_update_support_thread_status', {
        p_thread_id: input.threadId,
        p_status: input.status,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; status: string };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['support-threads'] });
    },
  });
}
