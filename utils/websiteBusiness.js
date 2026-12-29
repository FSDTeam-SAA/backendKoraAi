import Service from '../model/service.model.js';
import { loadBusinessOpeningHours } from './businessOpeningHours.js';

const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
// Facts Kora may put on a public website. The owner confirms contact details in the builder (site.theme.contact);
// login emails, customers, staff and financial records are never included.
export async function websiteBusiness(org, site) {
  const [services, policy] = await Promise.all([
    Service.find({ owner_id: org.owner_id, isActive: true }).select('name description duration price archivedAt').sort({ createdAt: 1 }).limit(40).lean(),
    loadBusinessOpeningHours(org.owner_id),
  ]);
  const primary = (org.contacts || []).find(item => item.primary) || org.contacts?.[0] || {};
  const location = (org.locations || []).find(item => item.active !== false && (item.address || item.city)) || {};
  const saved = site?.theme?.contact;
  return {
    name: site?.name || org.name, legalName: org.legalName || org.name, industry: org.industry || '', currency: org.currency || 'eur', about: site?.theme?.about || '',
    services: services.filter(item => !item.archivedAt).slice(0, 24).map(({ name, description, duration, price }) => ({ name, description: description || '', duration, price })),
    hours: policy ? days.map(day => policy.weekly[day] || '') : null,
    contact: saved || { phone: primary.phone || '', email: primary.email || '', address: [location.address, location.city].filter(Boolean).join(', ') },
    legal: { vatId: org.legal?.vatId || '', address: org.legal?.address || '', signatory: org.legal?.signatory || '' },
  };
}
