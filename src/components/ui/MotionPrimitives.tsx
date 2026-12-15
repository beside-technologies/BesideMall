import React, { useEffect, useRef, useState } from 'react';
import { formatNairaFromKobo } from '../../lib/money.ts';

interface RevealProps {
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
  direction?: 'up' | 'left' | 'right' | 'scale';
}

export const Reveal: React.FC<RevealProps> = ({
  children,
  className = '',
  delayMs = 0,
  direction = 'up',
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.1, rootMargin: '0px 0px -32px 0px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const hiddenTransform =
    direction === 'left'
      ? 'translate3d(-24px, 0, 0)'
      : direction === 'right'
        ? 'translate3d(24px, 0, 0)'
        : direction === 'scale'
          ? 'scale(0.96) translate3d(0, 12px, 0)'
          : 'translate3d(0, 20px, 0)';

  return (
    <div
      ref={ref}
      className={className}
      style={{
        opacity: visible ? 1 : 0,
        transform: visible ? 'translate3d(0, 0, 0) scale(1)' : hiddenTransform,
        transition: `opacity 0.65s cubic-bezier(0.22, 1, 0.36, 1) ${delayMs}ms, transform 0.65s cubic-bezier(0.22, 1, 0.36, 1) ${delayMs}ms`,
      }}
    >
      {children}
    </div>
  );
};

interface SpotlightCardProps {
  children: React.ReactNode;
  className?: string;
  tilt?: boolean;
  maxTiltDeg?: number;
}

export const SpotlightCard: React.FC<SpotlightCardProps> = ({
  children,
  className = '',
  tilt = false,
  maxTiltDeg = 3.5,
}) => {
  const cardRef = useRef<HTMLDivElement | null>(null);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    el.style.setProperty('--mx', `${x}px`);
    el.style.setProperty('--my', `${y}px`);

    if (tilt && rect.width > 0 && rect.height > 0) {
      const px = x / rect.width - 0.5;
      const py = y / rect.height - 0.5;
      el.style.setProperty('--ry', `${(px * maxTiltDeg * 2).toFixed(2)}deg`);
      el.style.setProperty('--rx', `${(-py * maxTiltDeg * 2).toFixed(2)}deg`);
    }
  };

  const handleMouseLeave = () => {
    const el = cardRef.current;
    if (!el) return;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
  };

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`bm-spotlight-card ${className}`}
    >
      {children}
    </div>
  );
};

export const AnimatedNaira: React.FC<{ kobo: number; className?: string }> = ({
  kobo,
  className = '',
}) => {
  const [displayKobo, setDisplayKobo] = useState(kobo);
  const previousRef = useRef(kobo);

  useEffect(() => {
    const from = previousRef.current;
    const to = kobo;
    if (from === to) return;

    let rafId = 0;
    const start = performance.now();
    const duration = 280;

    const tick = (now: number) => {
      const elapsed = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - elapsed, 3);
      setDisplayKobo(Math.round(from + (to - from) * eased));
      if (elapsed < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        previousRef.current = to;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      previousRef.current = to;
    };
  }, [kobo]);

  return <span className={className}>{formatNairaFromKobo(displayKobo)}</span>;
};
