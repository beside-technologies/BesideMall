import React from 'react';
import { FileText, ExternalLink, Image as ImageIcon, Video } from 'lucide-react';
import type { SupportAttachment } from '../../hooks/useLiveCrmSupport.ts';

interface Props {
  attachments: SupportAttachment[];
  invertColors?: boolean;
}

export const SupportAttachmentPreview: React.FC<Props> = ({
  attachments,
  invertColors = false,
}) => {
  if (!Array.isArray(attachments) || attachments.length === 0) return null;

  return (
    <div className="mt-2 space-y-2">
      {attachments.map((att, idx) => {
        if (att.kind === 'image') {
          return (
            <a
              key={`${att.url}-${idx}`}
              href={att.url}
              target="_blank"
              rel="noreferrer"
              className="block overflow-hidden rounded-lg border border-black/10"
            >
              <img
                src={att.url}
                alt={att.name || 'Support attachment'}
                className="max-h-56 w-auto max-w-full rounded-lg object-cover"
              />
              <span
                className={`mt-1 flex items-center gap-1 px-1.5 pb-1 text-[10px] ${
                  invertColors ? 'text-white/85' : 'text-ink-muted'
                }`}
              >
                <ImageIcon className="h-3 w-3 shrink-0" />
                <span className="truncate">{att.name || 'Image attachment'}</span>
                <ExternalLink className="ml-auto h-3 w-3 shrink-0" />
              </span>
            </a>
          );
        }

        if (att.kind === 'video') {
          return (
            <div
              key={`${att.url}-${idx}`}
              className="overflow-hidden rounded-lg border border-black/10 bg-black/5"
            >
              <video
                src={att.url}
                controls
                preload="metadata"
                className="max-h-60 w-full rounded-t-lg bg-black"
              />
              <a
                href={att.url}
                target="_blank"
                rel="noreferrer"
                className={`flex items-center gap-1.5 px-2 py-1 text-[10px] font-medium hover:underline ${
                  invertColors ? 'text-white/90' : 'text-ink-muted'
                }`}
              >
                <Video className="h-3 w-3 shrink-0" />
                <span className="truncate">{att.name || 'Video attachment'}</span>
                <ExternalLink className="ml-auto h-3 w-3 shrink-0" />
              </a>
            </div>
          );
        }

        return (
          <a
            key={`${att.url}-${idx}`}
            href={att.url}
            target="_blank"
            rel="noreferrer"
            className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-[11px] font-medium transition ${
              invertColors
                ? 'border-white/25 bg-white/10 text-white hover:bg-white/20'
                : 'border-line bg-bg text-ink hover:border-brand'
            }`}
          >
            <FileText className="h-4 w-4 shrink-0" />
            <span className="truncate">{att.name || 'Document (PDF)'}</span>
            <ExternalLink className="ml-auto h-3.5 w-3.5 shrink-0 opacity-75" />
          </a>
        );
      })}
    </div>
  );
};
