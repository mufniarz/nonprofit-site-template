// Pure save/validation logic for the schema-driven admin. No DOM/Firestore.
import { escapeHtml } from './catalogue.js';

export const RETENTION_MS = 365 * 86400 * 1000; // 12 months (365 days)

export function parsePhotoUrls(text) {
  return String(text || '').split('\n').map((s) => s.trim()).filter(Boolean).map((url) => ({ url, alt: '' }));
}

// Mixed-timestamp contract: lastConfirmedAt = now - 60s (integer ms, skew margin);
// visibleUntil = lastConfirmedAt + 45d exactly, so the rules' `visibleUntil ==
// lastConfirmedAt + duration.value(45,'d')` holds. updatedAt stays serverTimestamp()
// at write time (not computed here).
export function buildListingPayload(pack, form, nowMs = Date.now()) {
  const lastConfirmedAt = nowMs - 60_000;
  const visibleUntil = lastConfirmedAt + 45 * 86400 * 1000;
  const out = {
    title: String(form.title || '').trim(),
    subtitle: String(form.subtitle || '').trim(),
    description: String(form.description || '').trim(),
    status: form.status || pack.defaultStatus,
    photos: parsePhotoUrls(form.photos),
    sortOrder: 1,
    featured: false,
    public: (pack.statuses.find((s) => s.id === (form.status || pack.defaultStatus)) || {}).public === true,
    lastConfirmedAt,
    visibleUntil,
  };
  for (const f of pack.publicFields || []) {
    const v = form[f.key];
    if (f.type === 'number') out[f.key] = (v === '' || v == null) ? 0 : Number(v);
    else if (f.type === 'boolean') out[f.key] = Boolean(v);
    else out[f.key] = v == null ? '' : String(v);
  }
  return out;
}

export function validateListing(pack, form) {
  const errors = [];
  if (!String(form.title || '').trim()) errors.push('Title is required.');
  const status = form.status || pack.defaultStatus;
  if (!pack.statuses.some((s) => s.id === status)) errors.push('Invalid status.');
  for (const f of pack.publicFields || []) {
    const v = form[f.key];
    if (f.required !== false && (v == null || String(v).trim() === '')) errors.push(`${f.label} is required.`);
    if (f.type === 'select' && v && !(f.options || []).includes(v)) errors.push(`${f.label} has an invalid value.`);
    if ((f.type === 'text' || f.type === 'textarea') && String(v).length > (f.maxLength || 500)) errors.push(`${f.label} is too long.`);
  }
  return errors;
}

export function buildPrivatePayload(pack, form, existing = {}) {
  const out = {};
  for (const f of pack.privateFields || []) {
    out[f.key] = form[f.key] == null ? '' : String(form[f.key]);
  }
  out.photosContainPeople = form.photosContainPeople === true;
  out.photoConsent = (existing && existing.photoConsent) || [];
  return out;
}

// Photo-consent retention (rev 3.15 correction #1): a hard delete is blocked while
// any consent entry has a live clock (photoRemovedAt == null OR within 12 months).
export function hasLiveConsentClock(entry, nowMs = Date.now()) {
  if (!entry) return false;
  return entry.photoRemovedAt == null || entry.photoRemovedAt + RETENTION_MS > nowMs;
}
export function canHardDelete(privateDoc, nowMs = Date.now()) {
  const entries = (privateDoc && privateDoc.photoConsent) || [];
  return !entries.some((e) => hasLiveConsentClock(e, nowMs));
}
export function onPhotoRemoved(privateDoc, removedUrl, nowMs = Date.now()) {
  return {
    ...privateDoc,
    photoConsent: ((privateDoc && privateDoc.photoConsent) || []).map((e) =>
      e.photoUrl === removedUrl && e.photoRemovedAt == null ? { ...e, photoRemovedAt: nowMs } : e
    ),
  };
}
