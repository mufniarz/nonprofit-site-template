// Schema-driven admin form renderers. Pure and unit-testable; no DOM/Firestore here.
import { escapeHtml } from './catalogue.js';

export function fieldInputHtml(field, value = '') {
  const v = value ?? '';
  const id = `f-${field.key}`;
  const req = field.required !== false ? ' <span class="req" aria-hidden="true">*</span>' : '';
  const label = `<label for="${id}">${escapeHtml(field.label)}${req}</label>`;
  switch (field.type) {
    case 'textarea':
      return `${label}<textarea id="${id}" name="${field.key}" maxlength="${field.maxLength || 500}">${escapeHtml(v)}</textarea>`;
    case 'select': {
      const opts = (field.options || [])
        .map((o) => `<option value="${escapeHtml(o)}"${o === v ? ' selected' : ''}>${escapeHtml(o)}</option>`)
        .join('');
      return `${label}<select id="${id}" name="${field.key}">${opts}</select>`;
    }
    case 'number':
      return `${label}<input type="number" id="${id}" name="${field.key}" value="${escapeHtml(v)}" />`;
    case 'date':
      return `${label}<input type="date" id="${id}" name="${field.key}" value="${escapeHtml(v)}" />`;
    case 'boolean':
      return `<label class="inline">${label}<input type="checkbox" id="${id}" name="${field.key}"${v ? ' checked' : ''} /></label>`;
    default:
      return `${label}<input type="text" id="${id}" name="${field.key}" maxlength="${field.maxLength || 120}" value="${escapeHtml(v)}" />`;
  }
}

export function listingFormHtml(pack, item = {}) {
  const statusOpts = pack.statuses
    .map((s) => `<option value="${escapeHtml(s.id)}"${s.id === (item.status || pack.defaultStatus) ? ' selected' : ''}>${escapeHtml(s.label)}</option>`)
    .join('');
  const publicFields = (pack.publicFields || []).map((f) => fieldInputHtml(f, item[f.key])).join('\n');
  const photoUrls = (item.photos || []).map((p) => p && p.url ? p.url : '').join('\n');
  return [
    `<label for="f-title">Title<span class="req" aria-hidden="true">*</span></label><input type="text" id="f-title" name="title" maxlength="120" value="${escapeHtml(item.title || '')}" />`,
    `<label for="f-subtitle">Subtitle</label><input type="text" id="f-subtitle" name="subtitle" maxlength="160" value="${escapeHtml(item.subtitle || '')}" />`,
    `<label for="f-description">Description</label><textarea id="f-description" name="description" maxlength="2000">${escapeHtml(item.description || '')}</textarea>`,
    `<label for="f-status">Status</label><select id="f-status" name="status">${statusOpts}</select>`,
    publicFields,
    `<label for="f-photo-file">Upload a photo (JPEG/PNG/WebP, under 5 MB)</label><input type="file" id="f-photo-file" accept="image/jpeg,image/png,image/webp" data-listing-photo-upload /><p class="small muted" data-photo-status></p>`,
    `<label for="f-photos">Photo URLs (one per line, https)</label><textarea id="f-photos" name="photos">${escapeHtml(photoUrls)}</textarea>`,
  ].filter(Boolean).join('\n');
}

export function privateFormHtml(pack, priv = {}) {
  return (pack.privateFields || [])
    .map((f) => fieldInputHtml(f, priv[f.key]))
    .join('\n');
}

export function listingRowHtml(pack, item) {
  const badge = pack.statuses.find((s) => s.id === item.status);
  const subtitle = pack.card?.subtitleField ? item[pack.card.subtitleField] : '';
  return [
    `<div class="listing-row" data-id="${escapeHtml(item.id)}">`,
    `  <span class="listing-row__badge">${escapeHtml(badge ? badge.label : item.status)}</span>`,
    `  <span class="listing-row__title">${escapeHtml(item.title)}</span>`,
    subtitle ? `  <span class="listing-row__subtitle">${escapeHtml(subtitle)}</span>` : '',
    `  <button type="button" data-edit="${escapeHtml(item.id)}">Edit</button>`,
    `  <button type="button" data-delete="${escapeHtml(item.id)}" class="danger-text">Delete</button>`,
    `</div>`,
  ].filter(Boolean).join('\n');
}
