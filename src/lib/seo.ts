import { useEffect } from 'react';

const SITE_ORIGIN = 'https://besidemall.com';
const DEFAULT_TITLE = 'BesideMall — Fresh Nigerian Foodstuff & Pantry Market';
const DEFAULT_DESCRIPTION =
  'Shop cleanly packed Nigerian rice, garri, honey beans, cooking oils, and fresh produce measured to exact kilogram weight with Escrow protection.';

export interface PageSeoOptions {
  title: string;
  description?: string;
  imageUrl?: string;
  canonicalPath?: string;
  jsonLd?: Record<string, unknown> | null;
}

function setMetaTag(attr: 'name' | 'property', key: string, content: string) {
  let el = document.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

export function usePageSeo({
  title,
  description = DEFAULT_DESCRIPTION,
  imageUrl,
  canonicalPath = '/',
  jsonLd = null,
}: PageSeoOptions) {
  useEffect(() => {
    const fullTitle = title.includes('BesideMall') ? title : `${title} | BesideMall`;
    document.title = fullTitle;

    const canonicalUrl = `${SITE_ORIGIN}${canonicalPath.startsWith('/') ? canonicalPath : `/${canonicalPath}`}`;
    setMetaTag('name', 'description', description);
    setMetaTag('property', 'og:title', fullTitle);
    setMetaTag('property', 'og:description', description);
    setMetaTag('property', 'og:url', canonicalUrl);
    if (imageUrl) {
      setMetaTag('property', 'og:image', imageUrl);
    }

    let link = document.querySelector('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.setAttribute('rel', 'canonical');
      document.head.appendChild(link);
    }
    link.setAttribute('href', canonicalUrl);

    const scriptId = 'besidemall-page-jsonld';
    const existingScript = document.getElementById(scriptId);
    if (existingScript) existingScript.remove();

    if (jsonLd) {
      const script = document.createElement('script');
      script.id = scriptId;
      script.type = 'application/ld+json';
      script.textContent = JSON.stringify({ '@context': 'https://schema.org', ...jsonLd });
      document.head.appendChild(script);
    }

    return () => {
      document.title = DEFAULT_TITLE;
      const old = document.getElementById(scriptId);
      if (old) old.remove();
    };
  }, [title, description, imageUrl, canonicalPath, jsonLd]);
}
