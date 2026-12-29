import { parseDocument, DomUtils } from 'htmlparser2';
import sanitizeHtmlLibrary from 'sanitize-html';

// Both admin and owner generation use the same storage boundary.
export const sanitizeWebsiteHtml = (html = '') => sanitizeHtmlLibrary(String(html), {
  allowedTags: [...sanitizeHtmlLibrary.defaults.allowedTags, 'img', 'section', 'article', 'header', 'footer', 'nav', 'main', 'button'],
  allowedAttributes: { '*': ['class', 'id', 'title', 'role', 'aria-label'], a: ['href', 'target', 'rel'], img: ['src', 'alt', 'width', 'height'], button: ['type'] },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
});

// Source positions of the top-level sections, matching what the editor shows (children of <main>, else of the page).
export function websiteSections(html = '') {
  const document = parseDocument(html, { withStartIndices: true, withEndIndices: true });
  const main = DomUtils.findOne(node => node.name === 'main', document.children);
  return (main || document).children.filter(node => node.type === 'tag').map(node => ({ start: node.startIndex, end: node.endIndex + 1, html: html.slice(node.startIndex, node.endIndex + 1) }));
}
