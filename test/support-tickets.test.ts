import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_SCREENSHOT_BYTES,
  buildMakaziTicketCode,
  canConfirmCompleted,
  matchesImageMagicBytes,
  statusLabel,
  statusStepIndex,
  validateScreenshotFile,
  validateSupportTicketInput,
} from '../src/lib/support-tickets.ts';

describe('Makazi support tickets contract', () => {
  it('maps all five lifecycle stages in order', () => {
    assert.equal(statusStepIndex('received'), 0);
    assert.equal(statusStepIndex('todo'), 1);
    assert.equal(statusStepIndex('in_progress'), 2);
    assert.equal(statusStepIndex('done'), 3);
    assert.equal(statusStepIndex('completed'), 4);
    assert.equal(statusLabel('in_progress'), 'In Progress');
    assert.equal(statusLabel('done'), 'Done');
    assert.equal(statusLabel('completed'), 'Completed');
  });

  it('allows reporter completion confirmation only when status is done', () => {
    assert.equal(canConfirmCompleted('received'), false);
    assert.equal(canConfirmCompleted('todo'), false);
    assert.equal(canConfirmCompleted('in_progress'), false);
    assert.equal(canConfirmCompleted('done'), true);
    assert.equal(canConfirmCompleted('completed'), false);
  });

  it('validates title and description bounds', () => {
    const tooShort = validateSupportTicketInput({
      title: 'Hi',
      description: 'Valid description text',
      category: 'bug',
      priority: 'high',
    });
    assert.equal(tooShort.ok, false);

    const ok = validateSupportTicketInput({
      title: 'Rent statement PDF missing meter reading',
      description: 'Water units are omitted when generating the November statement.',
      category: 'billing',
      priority: 'high',
      screenContext: '/bills',
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.data.category, 'billing');
      assert.equal(ok.data.priority, 'high');
    }
  });

  it('verifies screenshot magic bytes and rejects oversized files', () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    assert.equal(matchesImageMagicBytes('image/png', pngBytes), true);
    assert.equal(validateScreenshotFile('image/png', pngBytes).ok, true);

    const fakePng = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    assert.equal(validateScreenshotFile('image/png', fakePng).ok, false);

    const huge = new Uint8Array(MAX_SCREENSHOT_BYTES + 1);
    huge.set(pngBytes);
    const oversized = validateScreenshotFile('image/png', huge);
    assert.equal(oversized.ok, false);
    if (!oversized.ok) assert.equal(oversized.status, 413);
  });

  it('formats ticket codes with MKZ prefix and UTC date', () => {
    const code = buildMakaziTicketCode(new Date('2026-12-01T10:00:00Z'));
    assert.match(code, /^MKZ-20261201-[A-F0-9]{6}$/);
  });
});
