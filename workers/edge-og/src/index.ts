// Cloudflare Worker Edge OpenGraph injector for WhatsApp & social link previews
// Handles /store/:slug, /group/:code, /gift/:code (zero prices), and /pay-for-me/:code.

export interface Env {
  ORIGIN_URL?: string;
}

function buildMetaHtml(title: string, description: string, url: string): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="BesideMall" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:url" content="${esc(url)}" />
    <meta name="twitter:card" content="summary_large_image" />
  </head>
  <body></body>
</html>`;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const ua = (request.headers.get('user-agent') || '').toLowerCase();
    const isCrawler =
      ua.includes('whatsapp') ||
      ua.includes('twitterbot') ||
      ua.includes('facebookexternalhit') ||
      ua.includes('telegrambot');

    if (isCrawler) {
      if (url.pathname.startsWith('/gift/')) {
        return new Response(
          buildMetaHtml(
            'Someone sent you a BesideMall Gift Drop!',
            'Open your private claim link to confirm your pack and enter your Nigeria delivery address. No prices shown.',
            url.toString()
          ),
          { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60' } }
        );
      }

      if (url.pathname.startsWith('/group/')) {
        const code = url.pathname.split('/')[2] || 'POOL';
        return new Response(
          buildMetaHtml(
            `Join BesideMall Buy Together Pool (${code.toUpperCase()})`,
            'Split bulk foodstuff savings with friends or neighbours. Pay your own share directly or share a drop point.',
            url.toString()
          ),
          { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60' } }
        );
      }

      if (url.pathname.startsWith('/store/')) {
        const slug = (url.pathname.split('/')[2] || 'vendor').replace(/-/g, ' ');
        return new Response(
          buildMetaHtml(
            `Shop ${slug} on BesideMall`,
            'Verified Nigerian foodstuff storefront with scale-measured weight, Buy Together pools, Lock & Pay, and Gift Drops.',
            url.toString()
          ),
          { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60' } }
        );
      }
    }

    if (env.ORIGIN_URL) {
      return fetch(new Request(`${env.ORIGIN_URL}${url.pathname}${url.search}`, request));
    }
    return new Response('BesideMall Edge OG Worker ready', { status: 200 });
  },
};
