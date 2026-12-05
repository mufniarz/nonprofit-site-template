import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  publicStatuses, filterItems, cardHtml, filtersHtml, filterOptions, statusLabel, escapeHtml,
} from '../../public/js/catalogue.js';

const shelter = JSON.parse(readFileSync('verticals/shelter/catalogue.json', 'utf8'));
const pantry = JSON.parse(readFileSync('verticals/pantry/catalogue.json', 'utf8'));

test('shelter public statuses are available + pending', () => {
  assert.deepEqual(publicStatuses(shelter), ['available', 'pending']);
});
test('pantry public statuses are in_stock + low', () => {
  assert.deepEqual(publicStatuses(pantry), ['in_stock', 'low']);
});
test('filterItems hides non-public statuses', () => {
  const items = [
    { id: 'a', status: 'available', species: 'Dog' },
    { id: 'b', status: 'adopted', species: 'Dog' },
  ];
  assert.deepEqual(filterItems(shelter, { filters: {} }, items).map((i) => i.id), ['a']);
});
test('filterItems applies shelter species filter (schema-driven)', () => {
  const items = [
    { id: 'a', status: 'available', species: 'Dog' },
    { id: 'b', status: 'available', species: 'Cat' },
  ];
  assert.deepEqual(filterItems(shelter, { filters: { species: 'Cat' } }, items).map((i) => i.id), ['b']);
});
test('filterItems applies pantry category filter (schema-driven)', () => {
  const items = [
    { id: 'a', status: 'in_stock', category: 'Grains' },
    { id: 'b', status: 'in_stock', category: 'Canned' },
  ];
  assert.deepEqual(filterItems(pantry, { filters: { category: 'Canned' } }, items).map((i) => i.id), ['b']);
});
test('cardHtml uses the pack subtitle field (breed)', () => {
  const h = cardHtml(shelter, { id: '1', title: 'Buddy', status: 'available', breed: 'Mixed' });
  assert.match(h, /Buddy/);
  assert.match(h, /Mixed/);
  assert.match(h, /Available/);
});
test('cardHtml uses the pantry subtitle field (category)', () => {
  const h = cardHtml(pantry, { id: '1', title: 'Rice', status: 'in_stock', category: 'Grains' });
  assert.match(h, /Rice/);
  assert.match(h, /Grains/);
  assert.match(h, /In stock/);
});
test('filtersHtml renders only the pack filter fields', () => {
  const h = filtersHtml(shelter, { filters: {} }, []);
  assert.match(h, /Species/);
  assert.match(h, /Size/);
  assert.doesNotMatch(h, /Temperament/);
});
test('filtersHtml renders the pantry category filter only', () => {
  const h = filtersHtml(pantry, { filters: {} }, []);
  assert.match(h, /Category/);
  assert.doesNotMatch(h, /Quantity/);
});
test('filterOptions derives unique options in item order', () => {
  const opts = filterOptions(shelter, [{ species: 'Dog' }, { species: 'Dog' }, { species: 'Cat' }]);
  assert.deepEqual(opts.species, ['Dog', 'Cat']);
});
test('statusLabel falls back to the raw status', () => {
  assert.equal(statusLabel(shelter, 'banana'), 'banana');
});
test('escapeHtml escapes markup', () => {
  assert.equal(escapeHtml('<b>&"'), '&lt;b&gt;&amp;&quot;');
});
