import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatCurrencyCents, formatStatusLabel, ROLE_LABELS } from './format.ts';

describe('RouteSphere formatting & plain-English labels', () => {
  it('maps technical status keys to human-friendly labels', () => {
    assert.equal(formatStatusLabel('pending_dispatch'), 'Ready to assign');
    assert.equal(formatStatusLabel('in_transit'), 'On the road');
    assert.equal(formatStatusLabel('in_maintenance'), 'In service');
  });

  it('provides plain-English role names for all 5 PDF roles', () => {
    assert.equal(Object.keys(ROLE_LABELS).length, 5);
    assert.equal(ROLE_LABELS.warehouse_operator, 'Warehouse Team');
    assert.equal(ROLE_LABELS.fleet_admin, 'Fleet Manager');
  });

  it('formats maintenance cost consistently', () => {
    assert.equal(formatCurrencyCents(64500), '$645');
  });
});
