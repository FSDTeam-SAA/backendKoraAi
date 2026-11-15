import sanitizeHtmlLibrary from 'sanitize-html';

// Both admin and owner generation use the same storage boundary.
export const sanitizeWebsiteHtml = (html = '') => sanitizeHtmlLibrary(String(html), {
  allowedTags: [...sanitizeHtmlLibrary.defaults.allowedTags, 'img', 'section', 'article', 'header', 'footer', 'nav', 'main', 'button'],
  allowedAttributes: { '*': ['class', 'id', 'title', 'role', 'aria-label'], a: ['href', 'target', 'rel'], img: ['src', 'alt', 'width', 'height'], button: ['type'] },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
});
