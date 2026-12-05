import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { listingFormHtml, privateFormHtml, listingRowHtml, fieldInputHtml } from '../../public/js/admin-form.js';

const shelter = JSON.parse(readFileSync('verticals/shelter/catalogue.json', 'utf8'));
const pantry = JSON.parse(readFileSync('verticals/pantry/catalogue.json', 'utf8'));

test('shelter form renders shelter public fields, not pantry fields', () => {
  const h = listingFormHtml(shelter, {});
  assert.match(h, /Species/);
  assert.match(h, /Size/);
  assert.match(h, /Temperament/);
  assert.doesNotMatch(h, /Quantity/);
  assert.doesNotMatch(h, /Category/);
});
test('pantry form renders pantry public fields, not shelter fields', () => {
  const h = listingFormHtml(pantry, {});
  assert.match(h, /Category/);
  assert.match(h, /Quantity/);
  assert.match(h, /Unit/);
  assert.doesNotMatch(h, /Species/);
  assert.doesNotMatch(h, /Breed/);
});
test('select field renders its options', () => {
  const species = shelter.publicFields.find((f) => f.key === 'species');
  const h = fieldInputHtml(species, 'Dog');
  assert.match(h, /<option value="Dog" selected>/);
  assert.match(h, /<option value="Cat">/);
  assert.match(h, /<option value="Other">/);
});
test('number field renders input type=number', () => {
  const quantity = pantry.publicFields.find((f) => f.key === 'quantity');
  const h = fieldInputHtml(quantity, 50);
  assert.match(h, /<input type="number"[^>]*value="50"/);
});
test('status select renders every pack status', () => {
  const h = listingFormHtml(shelter, { status: 'available' });
  for (const s of shelter.statuses) assert.match(h, new RegExp(s.id));
  assert.match(h, /<option value="available" selected>/);
});
test('form pre-fills existing values', () => {
  const h = listingFormHtml(shelter, { title: 'Buddy', species: 'Dog', breed: 'Mixed' });
  assert.match(h, /value="Buddy"/);
  assert.match(h, /<option value="Dog" selected>/);
  assert.match(h, /value="Mixed"/);
});
test('form includes core fields (title/subtitle/description/photos)', () => {
  const h = listingFormHtml(shelter, {});
  for (const name of ['title', 'subtitle', 'description', 'status', 'photos']) assert.match(h, new RegExp(`name="${name}"`));
});
test('privateFormHtml renders the pack private fields (internalNotes)', () => {
  const h = privateFormHtml(shelter, { internalNotes: 'needs vet' });
  assert.match(h, /Internal notes/);
  assert.match(h, /needs vet/);
});
test('listingRowHtml shows status label + subtitle field', () => {
  const h = listingRowHtml(shelter, { id: '1', title: 'Buddy', status: 'available', breed: 'Mixed' });
  assert.match(h, /Buddy/);
  assert.match(h, /Mixed/);
  assert.match(h, /Available/);
  assert.match(h, /data-edit="1"/);
  assert.match(h, /data-delete="1"/);
});
test('listingRowHtml pantry uses category subtitle', () => {
  const h = listingRowHtml(pantry, { id: '2', title: 'Rice', status: 'in_stock', category: 'Grains' });
  assert.match(h, /Rice/);
  assert.match(h, /Grains/);
  assert.match(h, /In stock/);
});
