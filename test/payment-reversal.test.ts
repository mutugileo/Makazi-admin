import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPaymentReversalNotification,
  validatePaymentReversalInput,
} from '../src/lib/payment-reversal.ts';

describe('payment reversal contract', () => {
  it('accepts a valid receipt number and reason, normalizing receipt case', () => {
    const res = validatePaymentReversalInput({
      receiptNumber: ' rct-2611-0053 ',
      reason: '  Disputed charge reversed by M-Pesa  ',
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.value.receiptNumber, 'RCT-2611-0053');
      assert.equal(res.value.reason, 'Disputed charge reversed by M-Pesa');
      assert.equal(res.value.notifyTenant, true);
    }
  });

  it('honours notifyTenant=false when reversing silently', () => {
    const res = validatePaymentReversalInput({
      receiptNumber: 'RCT-2612-0001',
      reason: 'Duplicate admin entry',
      notifyTenant: false,
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.value.notifyTenant, false);
    }
  });

  it('rejects malformed or wildcard-bearing receipt numbers', () => {
    for (const bad of ['', '12345', 'RCT-2611-0053%', 'RCT_2611_0053', 'INV-001']) {
      const res = validatePaymentReversalInput({ receiptNumber: bad, reason: 'Reversed payment' });
      assert.equal(res.ok, false, `expected ${bad} to be rejected`);
    }
  });

  it('rejects missing, short, or oversized reasons', () => {
    assert.equal(validatePaymentReversalInput({ receiptNumber: 'RCT-2611-0053', reason: 'no' }).ok, false);
    assert.equal(validatePaymentReversalInput({ receiptNumber: 'RCT-2611-0053', reason: 'x'.repeat(301) }).ok, false);
    assert.equal(validatePaymentReversalInput(null).ok, false);
  });

  it('formats tenant reversal notification clearly', () => {
    const msg = buildPaymentReversalNotification(2000, 'UKUD13VEKG', 'RCT-2611-0053', 'Disputed M-Pesa reversal');
    assert.equal(msg.title, 'Payment reversed');
    assert.equal(
      msg.body,
      'KES 2,000 (UKUD13VEKG) on receipt RCT-2611-0053 was reversed: Disputed M-Pesa reversal',
    );
  });
});
