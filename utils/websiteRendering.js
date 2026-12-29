import { sanitizeWebsiteHtml } from './websiteContent.js';
import { escapeWebsiteText } from './websiteText.js';
import { kitHeader, splitKit } from './websiteKit.js';

export { escapeWebsiteText };
export function renderWebsitePage(page, release = {}) {
  const escape = escapeWebsiteText;
  const menu = (release.navigation || []).filter(item => item.visible !== false).map(item => {
    const target = release.snapshot?.find(p => String(p._id) === String(item.page_id));
    return target ? `<a href="./${escape(target.slug)}"${item.depth ? ' class="kora-menu-child"' : ''}>${escape(item.label || target.title)}</a>` : '';
  }).join('');
  const css = String(page.css || '').replace(/<\/style/gi, match => `\\3c ${match.slice(1)}`);
  // Resolve generated root-relative internal links inside both public hosting surfaces.
  const html = sanitizeWebsiteHtml(page.html).replace(/href="\/([a-z0-9-]+)\/?"/gi, (_all, slug) => `href="./${slug}"`);
  const home = release.snapshot?.find(item => item.slug === 'home') || release.snapshot?.[0];
  const header = splitKit(css).kit && release.theme?.name ? kitHeader(release.theme, menu, `./${home?.slug || page.slug}`)
    : menu ? `<nav class="kora-published-menu" aria-label="Website navigation">${menu}</nav>` : '';
  return `<!doctype html><html lang="${escape(release.theme?.language || 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(page.seo?.title || page.title)}</title><meta name="description" content="${escape(page.seo?.description || '')}"><meta name="robots" content="${page.seo?.noindex ? 'noindex,nofollow' : 'index,follow'}"><style>body{margin:0}*{box-sizing:border-box}.kora-published-menu{display:flex;gap:24px;flex-wrap:wrap;padding:16px 5%;background:#0c1017;color:#e8edf4;font:13px system-ui}.kora-published-menu a{color:inherit;text-decoration:none}.kora-menu-child{opacity:.7}${css}</style></head><body>${header}${html}</body></html>`;
}
