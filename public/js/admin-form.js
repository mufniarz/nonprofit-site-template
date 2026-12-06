// Schema-driven admin form renderers. Pure and unit-testable; no DOM/Firestore here.
import { escapeHtml } from './catalogue.js';

export function fieldInputHtml(field, value = '') {
  const v = value ?? '';
  const id = `f-${field.key}`;
  const req = field.required !== false ? ' <span class="req" aria-hidden="true">*</span>' : '';
  const head = `${escapeHtml(field.label)}${req}`;
  const wrap = (control) => `<label for="${id}">${head}${control}</label>`;
  switch (field.type) {
    case 'textarea':
      return wrap(`<textarea id="${id}" name="${field.key}" maxlength="${field.maxLength || 500}">${escapeHtml(v)}</textarea>`);
    case 'select': {
      const opts = (field.options || [])
        .map((o) => `<option value="${escapeHtml(o)}"${o === v ? ' selected' : ''}>${escapeHtml(o)}</option>`)
        .join('');
      return wrap(`<select id="${id}" name="${field.key}">${opts}</select>`);
    }
    case 'number':
      return wrap(`<input type="number" id="${id}" name="${field.key}" value="${escapeHtml(v)}" />`);
    case 'date':
      return wrap(`<input type="date" id="${id}" name="${field.key}" value="${escapeHtml(v)}" />`);
    case 'boolean':
      return `<label class="inline-check"><input type="checkbox" id="${id}" name="${field.key}"${v ? ' checked' : ''} /> ${head}</label>`;
    default:
      return wrap(`<input type="text" id="${id}" name="${field.key}" maxlength="${field.maxLength || 120}" value="${escapeHtml(v)}" />`);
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
    .map((f) => fieldInputHtml({ ...f, required: false }, priv[f.key]))
    .join('\n');
}

export function listingRowHtml(pack, item) {
  const badge = pack.statuses.find((s) => s.id === item.status);
  const photos = Array.isArray(item.photos) ? item.photos.filter((p) => p && p.url) : [];
  const photo = photos[0];
  const initial = String(item.title || "?").trim().charAt(0).toUpperCase() || "?";
  const sub = pack.card && pack.card.subtitleField ? item[pack.card.subtitleField] : '';
  const metaParts = [item.species, sub, item.ageText].filter(Boolean);
  const meta = [...new Set(metaParts)].join(' · ');
  const vis = item.public === true ? 'public' : 'hidden';
  return [
    `<div class="menu-row" data-id="${escapeHtml(item.id)}">`,
    `  <span class="drag-handle" draggable="true" data-drag-handle="${escapeHtml(item.id)}" title="Drag to reorder" aria-hidden="true">⠿</span>`,
    `  <div class="menu-media">${photo
      ? `<img class="menu-thumb" src="${escapeHtml(photo.url)}" alt="" loading="lazy" />`
      : `<div class="menu-thumb menu-thumb--empty" aria-hidden="true">${escapeHtml(initial)}</div>`}</div>`,
    `  <div class="menu-identity"><div class="name">${escapeHtml(item.title)}</div>${meta ? `<div class="menu-row__meta">${escapeHtml(meta)}</div>` : ''}</div>`,
    `  <span class="pill">${escapeHtml(badge ? badge.label : item.status)}</span>`,
    `  <span class="menu-row__meta">${vis}</span>`,
    `  <div class="menu-row__actions">`,
    `    <button type="button" class="btn ghost small" data-edit="${escapeHtml(item.id)}">Edit</button>`,
    `    <button type="button" class="btn ghost small danger-text" data-delete="${escapeHtml(item.id)}">Delete</button>`,
    `  </div>`,
    `</div>`,
  ].filter(Boolean).join('\n');
}
