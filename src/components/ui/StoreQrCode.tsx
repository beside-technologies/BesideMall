import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download } from 'lucide-react';

interface StoreQrCodeProps {
  url: string;
  storeName: string;
  accentHex?: string;
  size?: number;
}

export const StoreQrCode: React.FC<StoreQrCodeProps> = ({
  url,
  storeName,
  accentHex = '#0F3D3E',
  size = 176,
}) => {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(url, {
      width: size * 2,
      margin: 2,
      color: {
        dark: /^#[0-9A-Fa-f]{6}$/.test(accentHex) ? accentHex : '#0F3D3E',
        light: '#FFFFFF',
      },
    })
      .then((out) => {
        if (active) setDataUrl(out);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [accentHex, size, url]);

  const handleDownloadPoster = () => {
    if (!dataUrl) return;
    const canvas = document.createElement('canvas');
    const w = 640;
    const h = 820;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const accent = /^#[0-9A-Fa-f]{6}$/.test(accentHex) ? accentHex : '#0F3D3E';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    // Header band
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, w, 148);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('BESIDEMALL VERIFIED STOREFRONT', w / 2, 54);

    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(storeName.slice(0, 28), w / 2, 108);

    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, (w - 420) / 2, 196, 420, 420);

      ctx.fillStyle = '#1C1917';
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText('Scan to shop our foodstuff online', w / 2, 668);

      ctx.fillStyle = '#57534E';
      ctx.font = '16px monospace';
      ctx.fillText(url.replace(/^https?:\/\//, ''), w / 2, 712);

      ctx.fillStyle = '#A8A29E';
      ctx.font = '14px sans-serif';
      ctx.fillText('Scale-verified weight • Escrow protected • Nationwide delivery', w / 2, 764);

      const link = document.createElement('a');
      link.download = `${storeName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-qr-poster.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    };
    img.src = dataUrl;
  };

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className="animate-pulse rounded-xl border border-line bg-surface-soft"
      />
    );
  }

  return (
    <div className="inline-flex flex-col items-center gap-2.5">
      <img
        src={dataUrl}
        alt={`QR code for ${storeName}`}
        width={size}
        height={size}
        className="rounded-xl border border-line bg-white p-2 shadow-sm"
      />
      <button
        type="button"
        onClick={handleDownloadPoster}
        className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-surface-soft"
      >
        <Download className="h-3.5 w-3.5 text-brand" />
        Download Printable QR Poster
      </button>
    </div>
  );
};
