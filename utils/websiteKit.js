// NOVYA's ready-made website design: themes, sections and pages.
// Kora only writes the words and picks the sections; this file owns the layout, so a generated site always
// looks finished. Prices, contact details and opening hours come from business records, never from the model.
import { escapeWebsiteText as esc } from './websiteText.js';

const START = '/*kora-kit*/', END = '/*kora-kit-end*/';
const sans = 'system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif', serif = 'Georgia,"Times New Roman",serif';

export const THEMES = {
  clean: { label: 'Clean', hint: 'Bright and simple', bg: '#ffffff', surface: '#f3f6fb', text: '#132033', muted: '#55637a', accent: '#1f5eff', onAccent: '#ffffff', line: '#dfe6f0', heading: sans, body: sans, radius: 14 },
  warm: { label: 'Warm', hint: 'Friendly and cosy', bg: '#fffaf3', surface: '#f7ecdd', text: '#3a2618', muted: '#775f4e', accent: '#b4501f', onAccent: '#ffffff', line: '#ead9c4', heading: serif, body: sans, radius: 18 },
  dark: { label: 'Night', hint: 'Dark and premium', bg: '#0f1114', surface: '#191d22', text: '#f4f1ea', muted: '#aeb3bb', accent: '#d9b36c', onAccent: '#1a1408', line: '#2b3138', heading: serif, body: sans, radius: 6 },
  fresh: { label: 'Fresh', hint: 'Natural and calm', bg: '#fbfdf9', surface: '#eaf3e6', text: '#1c3024', muted: '#54695b', accent: '#2c7a4b', onAccent: '#ffffff', line: '#d5e4d2', heading: sans, body: sans, radius: 22 },
  bold: { label: 'Bold', hint: 'Strong and modern', bg: '#ffffff', surface: '#f4f4f5', text: '#111111', muted: '#565660', accent: '#d61f45', onAccent: '#ffffff', line: '#dedee3', heading: '"Arial Black",Impact,Arial,sans-serif', body: sans, radius: 2 },
  soft: { label: 'Soft', hint: 'Elegant and light', bg: '#fffafb', surface: '#f8e9ee', text: '#38222c', muted: '#7a5d69', accent: '#a13d67', onAccent: '#ffffff', line: '#eed7df', heading: serif, body: sans, radius: 26 },
};

export const SECTIONS = {
  hero: { label: 'Welcome banner', hint: 'Big headline with a button' },
  about: { label: 'About us', hint: 'Your story in a few lines' },
  services: { label: 'Services', hint: 'What you offer, with prices' },
  pricing: { label: 'Price list', hint: 'A simple list of prices' },
  gallery: { label: 'Photo gallery', hint: 'Show your best work' },
  reviews: { label: 'Customer reviews', hint: 'What your customers say' },
  team: { label: 'Our team', hint: 'The people behind it' },
  steps: { label: 'How it works', hint: 'Explain it in 3 steps' },
  faq: { label: 'Questions & answers', hint: 'Common questions' },
  hours: { label: 'Opening hours', hint: 'When you are open' },
  contact: { label: 'Contact', hint: 'Phone, email and address' },
  cta: { label: 'Call to action', hint: 'A strip that invites people to act' },
  text: { label: 'Text', hint: 'A heading and a paragraph' },
};

export const PAGES = {
  home: { label: 'Home', sections: ['hero', 'services', 'about', 'steps', 'cta'], required: true },
  services: { label: 'Services', sections: ['services', 'faq', 'cta'] },
  about: { label: 'About', sections: ['about', 'steps', 'cta'] },
  gallery: { label: 'Gallery', sections: ['gallery', 'cta'] },
  reviews: { label: 'Reviews', sections: ['reviews', 'cta'] },
  team: { label: 'Team', sections: ['team', 'cta'] },
  faq: { label: 'FAQ', sections: ['faq', 'cta'] },
  contact: { label: 'Contact', sections: ['contact', 'hours'] },
  legal: { label: 'Legal notice', sections: ['legal'] },
};

// Text used when Kora's AI is unavailable, and for fixed labels. Anything in [square brackets] is a gap the owner must fill.
const COPY = {
  en: {
    pages: { home: 'Home', services: 'Services', about: 'About', gallery: 'Gallery', reviews: 'Reviews', team: 'Team', faq: 'FAQ', contact: 'Contact', legal: 'Legal notice' },
    heroText: 'Welcome. We are glad you are here.', heroButton: 'Get in touch', services: 'Our services', servicesText: 'Here is how we can help you.', about: 'About us', aboutText: '[Tell visitors who you are and what makes your business special.]',
    pricing: 'Prices', gallery: 'Gallery', galleryText: 'A look at our work.', reviews: 'What our customers say', team: 'Our team', steps: 'How it works', faq: 'Questions and answers', hours: 'Opening hours', contact: 'Contact', contactText: 'We look forward to hearing from you.', cta: 'Ready to get started?', ctaText: 'Contact us today. We are happy to help.', text: 'New section', textText: '[Write your text here.]',
    review: { title: '[Customer name]', text: '[Add a real customer review here.]' }, member: { title: '[Name]', text: '[Role]' }, service: { title: '[Service name]', text: '[Describe this service.]' },
    stepItems: [['Get in touch', 'Call us or send us a message.'], ['We plan together', 'Tell us what you need and we find the right option.'], ['We take care of it', 'Relax, we do the rest.']],
    faqItems: [['How can I reach you?', 'You will find our contact details on the contact page.'], ['[Your question]', '[Your answer]']],
    photo: '[Your photo]', phone: 'Phone', email: 'Email', address: 'Address', map: 'Open in Maps', call: 'Call now', closed: 'Closed', minutes: 'min', legal: 'Legal notice', legalIntro: 'Information about the provider of this website', represented: 'Represented by', vat: 'VAT ID', missing: { phone: '[Your phone number]', email: '[Your email]', address: '[Your address]', name: '[Legal name]', hours: '[Your opening hours]' },
    days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  },
  de: {
    pages: { home: 'Start', services: 'Leistungen', about: 'Über uns', gallery: 'Galerie', reviews: 'Bewertungen', team: 'Team', faq: 'FAQ', contact: 'Kontakt', legal: 'Impressum' },
    heroText: 'Herzlich willkommen. Schön, dass Sie da sind.', heroButton: 'Kontakt aufnehmen', services: 'Unsere Leistungen', servicesText: 'So können wir Ihnen helfen.', about: 'Über uns', aboutText: '[Erzählen Sie, wer Sie sind und was Ihr Unternehmen besonders macht.]',
    pricing: 'Preise', gallery: 'Galerie', galleryText: 'Ein Einblick in unsere Arbeit.', reviews: 'Das sagen unsere Kunden', team: 'Unser Team', steps: 'So funktioniert es', faq: 'Fragen und Antworten', hours: 'Öffnungszeiten', contact: 'Kontakt', contactText: 'Wir freuen uns auf Ihre Nachricht.', cta: 'Bereit loszulegen?', ctaText: 'Kontaktieren Sie uns noch heute. Wir helfen gerne.', text: 'Neuer Abschnitt', textText: '[Schreiben Sie hier Ihren Text.]',
    review: { title: '[Name des Kunden]', text: '[Hier eine echte Kundenbewertung einfügen.]' }, member: { title: '[Name]', text: '[Position]' }, service: { title: '[Name der Leistung]', text: '[Beschreiben Sie diese Leistung.]' },
    stepItems: [['Kontakt aufnehmen', 'Rufen Sie an oder schreiben Sie uns.'], ['Gemeinsam planen', 'Sagen Sie uns, was Sie brauchen, und wir finden die passende Lösung.'], ['Wir kümmern uns', 'Den Rest übernehmen wir.']],
    faqItems: [['Wie kann ich Sie erreichen?', 'Unsere Kontaktdaten finden Sie auf der Kontaktseite.'], ['[Ihre Frage]', '[Ihre Antwort]']],
    photo: '[Ihr Foto]', phone: 'Telefon', email: 'E-Mail', address: 'Adresse', map: 'In Karten öffnen', call: 'Jetzt anrufen', closed: 'Geschlossen', minutes: 'Min.', legal: 'Impressum', legalIntro: 'Angaben zum Anbieter dieser Website', represented: 'Vertreten durch', vat: 'USt-IdNr.', missing: { phone: '[Ihre Telefonnummer]', email: '[Ihre E-Mail]', address: '[Ihre Adresse]', name: '[Firmenname]', hours: '[Ihre Öffnungszeiten]' },
    days: ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'],
  },
};
// Other languages are written by Kora; fixed labels fall back to English.
export const LANGUAGES = { en: 'English', de: 'Deutsch', fr: 'Français', es: 'Español', it: 'Italiano', nl: 'Nederlands', tr: 'Türkçe', bn: 'বাংলা' };
export const copyFor = language => COPY[language] || COPY.en;
export const pageTitle = (slug, language) => copyFor(language).pages[slug] || PAGES[slug]?.label || slug;

export function kitCss(themeId) {
  const t = THEMES[themeId] || THEMES.clean;
  return `${START}
:root{--k-bg:${t.bg};--k-surface:${t.surface};--k-text:${t.text};--k-muted:${t.muted};--k-accent:${t.accent};--k-on:${t.onAccent};--k-line:${t.line};--k-r:${t.radius}px}
body{margin:0;background:var(--k-bg);color:var(--k-text);font:17px/1.65 ${t.body}}
.k-sec{padding:88px 24px}.k-sec:nth-of-type(even){background:var(--k-surface)}.k-in{max-width:1120px;margin:0 auto}
.k-sec h1,.k-sec h2,.k-sec h3{font-family:${t.heading};line-height:1.15;margin:0;overflow-wrap:break-word}.k-sec h1{font-size:clamp(38px,6vw,68px);letter-spacing:-.02em}.k-sec h2{font-size:clamp(28px,4vw,42px);letter-spacing:-.01em}.k-sec h3{font-size:20px}
.k-sec p{margin:0}.k-lead{color:var(--k-muted);font-size:19px;max-width:640px;margin-top:16px!important}
.k-btn{display:inline-block;margin-top:30px;padding:15px 30px;border-radius:var(--k-r);background:var(--k-accent);color:var(--k-on);font-weight:700;text-decoration:none}
.k-hero{padding:120px 24px;background:linear-gradient(140deg,var(--k-surface),var(--k-bg) 70%)}.k-split{display:grid;grid-template-columns:1.1fr 1fr;gap:56px;align-items:center}.k-split img{width:100%;height:440px;object-fit:cover;border-radius:var(--k-r);display:block}
.k-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:22px;margin-top:40px}
.k-card{background:var(--k-bg);border:1px solid var(--k-line);border-radius:var(--k-r);padding:28px}.k-card p{color:var(--k-muted);margin-top:10px}.k-card .k-price{color:var(--k-accent);font-weight:700;margin-top:16px}
.k-list{margin-top:32px;border-top:1px solid var(--k-line)}.k-row{display:flex;justify-content:space-between;gap:24px;padding:18px 0;border-bottom:1px solid var(--k-line)}.k-row strong{color:var(--k-accent);white-space:nowrap}
.k-photos{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px;margin-top:40px}.k-photos img,.k-empty{width:100%;height:260px;object-fit:cover;border-radius:var(--k-r);display:block}.k-empty{display:flex;align-items:center;justify-content:center;border:2px dashed var(--k-line);color:var(--k-muted)}
.k-quote{font-size:19px;font-style:italic;color:var(--k-text)!important;margin-top:0!important}.k-num{display:inline-flex;width:44px;height:44px;align-items:center;justify-content:center;border-radius:50%;background:var(--k-accent);color:var(--k-on);font-weight:700;margin-bottom:18px}
.k-avatar{display:flex;width:64px;height:64px;align-items:center;justify-content:center;border-radius:50%;background:var(--k-surface);color:var(--k-accent);font-size:24px;font-weight:700;margin-bottom:16px}
.k-sec.k-cta{background:var(--k-accent);color:var(--k-on);text-align:center}.k-cta .k-lead{color:inherit;opacity:.9;margin-left:auto;margin-right:auto}.k-cta .k-btn{background:var(--k-on);color:var(--k-accent)}
.k-sec a:not(.k-btn){color:var(--k-accent)}.k-sec .kora-inserted-image{display:block;max-width:100%;height:auto;margin:32px auto 0;border-radius:var(--k-r)}
.k-foot{padding:36px 24px;border-top:1px solid var(--k-line);color:var(--k-muted);font-size:14px}.k-foot .k-in{display:flex;justify-content:space-between;gap:20px;flex-wrap:wrap}.k-foot a{color:inherit}
.k-nav{display:flex;align-items:center;justify-content:space-between;gap:12px 32px;flex-wrap:wrap;padding:20px max(24px,calc((100% - 1120px)/2));border-bottom:1px solid var(--k-line);background:var(--k-bg)}.k-nav a{color:var(--k-text);text-decoration:none}.k-brand{font:700 21px ${t.heading}}.k-brand img{height:44px;width:auto;display:block}.k-menu{display:flex;gap:8px 26px;flex-wrap:wrap;font-size:15px}.k-menu a:hover{color:var(--k-accent)}.k-menu-child{opacity:.75}
@media(max-width:760px){body{font-size:16px}.k-sec{padding:60px 20px}.k-hero{padding:72px 20px}.k-split{grid-template-columns:1fr;gap:32px}.k-split img{height:280px}}
${END}`;
}
export function splitKit(css = '') {
  const from = css.indexOf(START), to = css.indexOf(END);
  if (from < 0 || to < from) return { kit: '', extra: css };
  return { kit: css.slice(from, to + END.length), extra: (css.slice(0, from) + css.slice(to + END.length)).trim() };
}
export const joinKit = (kit, extra) => [kit, extra].filter(Boolean).join('\n');

const price = (value, currency, language) => {
  try { return new Intl.NumberFormat(language, { style: 'currency', currency: String(currency || 'EUR').toUpperCase(), maximumFractionDigits: value % 1 ? 2 : 0 }).format(value); } catch { return `${value} ${currency}`; }
};
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

// `business` is the record from websiteBusiness.js. `images` is consumed in order, so each photo is used once.
export function renderSection(section, { business, language = 'en', images = [], slugs = [] }) {
  const c = copyFor(language), { type } = section, contact = business.contact || {};
  const id = type, items = section.items || [];
  const head = (heading, text) => `<h2>${esc(section.heading || heading)}</h2>${section.text || text ? `<p class="k-lead">${esc(section.text || text)}</p>` : ''}`;
  const goal = slugs.includes('contact') ? './contact' : contact.phone ? `tel:${contact.phone.replace(/[^\d+]/g, '')}` : contact.email ? `mailto:${contact.email}` : '#contact';
  const button = label => `<a class="k-btn" href="${esc(goal)}">${esc(section.button || label)}</a>`;
  const wrap = (body, extra = '') => `<section class="k-sec${extra}" id="${id}"><div class="k-in">${body}</div></section>`;
  const cards = (list, draw) => `<div class="k-grid">${list.map(draw).join('')}</div>`;
  const card = item => `<div class="k-card"><h3>${esc(item.title)}</h3>${item.text ? `<p>${esc(item.text)}</p>` : ''}</div>`;
  const pairs = list => list.map(([title, text]) => ({ title, text }));
  if (type === 'hero') {
    const image = images.shift(), body = `<h1>${esc(section.heading || business.name)}</h1><p class="k-lead">${esc(section.text || c.heroText)}</p>${button(c.heroButton)}`;
    return wrap(image ? `<div class="k-split"><div>${body}</div><img src="${esc(image.url)}" alt="${esc(image.alt)}"></div>` : body, ' k-hero');
  }
  if (type === 'about') {
    const image = images.shift(), body = head(c.about, business.about || c.aboutText);
    return wrap(image ? `<div class="k-split"><div>${body}</div><img src="${esc(image.url)}" alt="${esc(image.alt)}"></div>` : body);
  }
  if (type === 'services' || type === 'pricing') {
    // Known services keep their real name, order and price; Kora may only improve the description.
    const list = business.services.length ? business.services.map(service => ({ title: service.name, text: items.find(item => same(item.title, service.name))?.text || service.description, price: service.price ? price(service.price, business.currency, language) : '', duration: service.duration }))
      : items.length ? items : [c.service, c.service, c.service];
    if (type === 'pricing') return wrap(`${head(c.pricing)}<div class="k-list">${list.map(item => `<div class="k-row"><span>${esc(item.title)}</span>${item.price ? `<strong>${esc(item.price)}</strong>` : ''}</div>`).join('')}</div>`);
    return wrap(head(c.services, c.servicesText) + cards(list, item => `<div class="k-card"><h3>${esc(item.title)}</h3>${item.text ? `<p>${esc(item.text)}</p>` : ''}${item.price ? `<p class="k-price">${esc(item.price)}${item.duration ? ` · ${esc(item.duration)} ${c.minutes}` : ''}</p>` : ''}</div>`));
  }
  if (type === 'gallery') {
    const photos = images.splice(0, 12);
    return wrap(`${head(c.gallery, c.galleryText)}<div class="k-photos">${photos.length ? photos.map(image => `<img src="${esc(image.url)}" alt="${esc(image.alt)}">`).join('') : [1, 2, 3].map(() => `<div class="k-empty">${c.photo}</div>`).join('')}</div>`);
  }
  // Reviews and team members are facts about real people: always placeholders until the owner fills them in.
  if (type === 'reviews') return wrap(head(c.reviews) + cards([c.review, c.review, c.review], item => `<div class="k-card"><p class="k-quote">${esc(item.text)}</p><p>${esc(item.title)}</p></div>`));
  if (type === 'team') return wrap(head(c.team) + cards([c.member, c.member, c.member], item => `<div class="k-card"><div class="k-avatar">+</div><h3>${esc(item.title)}</h3><p>${esc(item.text)}</p></div>`));
  if (type === 'steps') return wrap(head(c.steps) + cards(items.length ? items : pairs(c.stepItems), (item, index) => `<div class="k-card"><span class="k-num">${index + 1}</span><h3>${esc(item.title)}</h3><p>${esc(item.text)}</p></div>`));
  if (type === 'faq') return wrap(head(c.faq) + cards(items.length ? items : pairs(c.faqItems), card));
  if (type === 'hours') {
    const rows = c.days.map((day, index) => [day, business.hours?.[index]]).filter(([, value]) => value);
    return wrap(`${head(c.hours)}<div class="k-list">${rows.length ? rows.map(([day, value]) => `<div class="k-row"><span>${day}</span><strong>${value === 'closed' ? c.closed : esc(value.replace('-', ' – '))}</strong></div>`).join('') : `<div class="k-row"><span>${c.missing.hours}</span></div>`}</div>`);
  }
  if (type === 'contact') {
    const { phone, email, address } = contact;
    const known = [[c.phone, phone && `<a href="tel:${esc(phone.replace(/[^\d+]/g, ''))}">${esc(phone)}</a>`, c.missing.phone], [c.email, email && `<a href="mailto:${esc(email)}">${esc(email)}</a>`, c.missing.email], [c.address, address && `${esc(address)}<br><a href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(address)}">${c.map}</a>`, c.missing.address]];
    return wrap(head(c.contact, c.contactText) + cards(known.filter(([, value]) => value).length ? known.filter(([, value]) => value) : known, ([label, value, missing]) => `<div class="k-card"><h3>${label}</h3><p>${value || missing}</p></div>`));
  }
  if (type === 'cta') return wrap(`<h2>${esc(section.heading || c.cta)}</h2><p class="k-lead">${esc(section.text || c.ctaText)}</p>${button(c.heroButton)}`, ' k-cta');
  if (type === 'legal') {
    const legal = business.legal || {};
    return wrap(`<h1>${c.legal}</h1><p class="k-lead">${c.legalIntro}</p><div class="k-list">${[[business.legalName || c.missing.name, ''], [c.address, legal.address || contact.address || c.missing.address], legal.signatory && [c.represented, legal.signatory], [c.phone, contact.phone || c.missing.phone], [c.email, contact.email || c.missing.email], legal.vatId && [c.vat, legal.vatId]].filter(Boolean).map(([label, value]) => `<div class="k-row"><span>${esc(label)}</span><span>${esc(value)}</span></div>`).join('')}</div>`);
  }
  return wrap(head(c.text, c.textText));
}

export function renderPage(page, options) {
  const { business, language, slugs = [] } = options, c = copyFor(language);
  const legal = slugs.includes('legal') ? `<a href="./legal">${c.legal}</a>` : '';
  return `<main>${page.sections.map(section => renderSection(section, options)).join('')}</main><footer class="k-foot"><div class="k-in"><span>© ${new Date().getFullYear()} ${esc(business.name)}</span>${legal}</div></footer>`;
}

// The menu is added at render time, so a new or renamed page shows up on every page at once.
export function kitHeader({ name, logo }, links, home = './home') {
  return `<header class="k-nav"><a class="k-brand" href="${esc(home)}">${logo ? `<img src="${esc(logo)}" alt="${esc(name)}">` : esc(name)}</a><nav class="k-menu" aria-label="Website navigation">${links}</nav></header>`;
}

const str = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
// Reduce a model answer to known pages and sections. Missing pages fall back to the standard layout.
export function normalizePlan(result, slugs) {
  const pages = Array.isArray(result?.pages) ? result.pages : [];
  return slugs.map(slug => {
    const found = slug === 'legal' ? null : pages.find(page => page?.slug === slug) || (slugs.length === 1 ? pages[0] : null);
    const sections = (Array.isArray(found?.sections) ? found.sections : []).filter(section => SECTIONS[section?.type]).slice(0, 10).map(section => ({
      type: section.type, heading: str(section.heading, 140), text: str(section.text, 1200), button: str(section.button, 40),
      items: (Array.isArray(section.items) ? section.items : []).slice(0, 12).map(item => ({ title: str(item?.title, 120), text: str(item?.text, 500) })).filter(item => item.title),
    }));
    return { slug, title: str(found?.title, 60), description: str(found?.description, 300), sections: sections.length ? sections : (PAGES[slug]?.sections || ['text', 'cta']).map(type => ({ type })) };
  });
}
