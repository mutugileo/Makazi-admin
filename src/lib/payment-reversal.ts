export interface ValidatedPaymentReversal {
  receiptNumber: string;
  reason: string;
  notifyTenant: boolean;
}

export type PaymentReversalValidationResult =
  | { ok: true; value: ValidatedPaymentReversal }
  | { ok: false; error: string };

const RECEIPT_NUMBER_PATTERN = /^RCT-[A-Z0-9-]+$/;

export function validatePaymentReversalInput(body: unknown): PaymentReversalValidationResult {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Choose a valid payment receipt to reverse.' };
  }

  const record = body as Record<string, unknown>;
  const receiptNumber = typeof record.receiptNumber === 'string' ? record.receiptNumber.trim().toUpperCase() : '';
  if (!receiptNumber || receiptNumber.length > 40 || !RECEIPT_NUMBER_PATTERN.test(receiptNumber)) {
    return { ok: false, error: 'Choose a valid payment receipt to reverse.' };
  }

  const reason = typeof record.reason === 'string' ? record.reason.trim() : '';
  if (reason.length < 3 || reason.length > 300) {
    return { ok: false, error: 'Enter a short reason (3 to 300 characters) for reversing this payment.' };
  }

  const notifyTenant = record.notifyTenant !== false;
  return { ok: true, value: { receiptNumber, reason, notifyTenant } };
}

export function buildPaymentReversalNotification(
  amount: number,
  reference: string,
  receiptNumber: string,
  reason: string,
): { title: string; body: string } {
  const formattedAmount = amount.toLocaleString('en-KE');
  const cleanReason = reason.trim().slice(0, 300);
  return {
    title: 'Payment reversed',
    body: `KES ${formattedAmount} (${reference}) on receipt ${receiptNumber} was reversed: ${cleanReason}`,
  };
}
