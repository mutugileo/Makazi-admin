import type { APIRoute } from 'astro';
import { errorMessage } from '../../lib/errors';
import { makeSupabaseClient } from '../../lib/supabase';
import { notifyTenancy } from '../../lib/realtime';
import { clearLiveCache, markFresh } from '../../data/portfolio';
import {
  buildPaymentReversalNotification,
  validatePaymentReversalInput,
} from '../../lib/payment-reversal';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export const POST: APIRoute = async ({ request, locals, cookies }) => {
  const user = locals.user;
  if (!user) return json({ error: 'Unauthorized' }, 401);
  if (user.role !== 'owner') {
    return json({ error: 'Only the owner can reverse or delete payments.' }, 403);
  }

  const supabase = makeSupabaseClient(cookies);
  if (!supabase) return json({ error: 'Database not configured' }, 500);

  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = validatePaymentReversalInput(rawBody);
    if (!parsed.ok) return json({ error: parsed.error }, 400);

    const { receiptNumber, reason, notifyTenant } = parsed.value;
    const companyId = user.companyId;

    const { data: payment, error: findErr } = await supabase
      .from('payments')
      .select('receipt_number, tenancy_id, amount, date, time, method, reference')
      .eq('company_id', companyId)
      .eq('receipt_number', receiptNumber)
      .maybeSingle();

    if (findErr) throw findErr;
    if (!payment) {
      return json({ error: 'Payment receipt not found.' }, 404);
    }

    const { error: claimErr } = await supabase
      .from('payment_claims')
      .update({
        status: 'rejected',
        receipt_number: null,
        review_note: reason,
        reviewed_by: user.name || user.email,
        reviewed_at: new Date().toISOString(),
      })
      .eq('company_id', companyId)
      .eq('tenancy_id', payment.tenancy_id)
      .eq('receipt_number', receiptNumber);
    if (claimErr) throw claimErr;

    const { error: cleanNotifErr } = await supabase
      .from('notifications')
      .delete()
      .eq('company_id', companyId)
      .eq('tenancy_id', payment.tenancy_id)
      .eq('title', 'Payment confirmed')
      .ilike('body', `%Receipt ${receiptNumber}%`);
    if (cleanNotifErr) {
      console.error('[reverse-payment] prior confirmation notification cleanup failed:', cleanNotifErr);
    }

    const { data: deletedRows, error: deleteErr } = await supabase
      .from('payments')
      .delete()
      .eq('company_id', companyId)
      .eq('tenancy_id', payment.tenancy_id)
      .eq('receipt_number', receiptNumber)
      .select('receipt_number');
    if (deleteErr) throw deleteErr;
    if (!deletedRows?.length) {
      return json({ error: 'Payment receipt was already removed.' }, 404);
    }

    if (notifyTenant) {
      const notice = buildPaymentReversalNotification(
        payment.amount,
        payment.reference,
        receiptNumber,
        reason,
      );
      const { error: notifErr } = await supabase.from('notifications').insert({
        company_id: companyId,
        tenancy_id: payment.tenancy_id,
        kind: 'general',
        title: notice.title,
        body: notice.body,
      });
      if (notifErr) console.error('[reverse-payment] tenant notification not saved:', notifErr);
    }

    const { error: auditErr } = await supabase.from('audit_log').insert({
      company_id: companyId,
      actor: null,
      action: 'payment_reversed',
      target: receiptNumber,
      detail: {
        tenancyId: payment.tenancy_id,
        amount: payment.amount,
        date: payment.date,
        time: payment.time,
        method: payment.method,
        reference: payment.reference,
        reason,
        notifyTenant,
        reversedBy: user.email,
      },
    });
    if (auditErr) console.error('[reverse-payment] audit_log insert failed:', auditErr);

    clearLiveCache(companyId);
    markFresh(cookies);
    await notifyTenancy(supabase, payment.tenancy_id, 'data_updated', { action: 'payment_reversed' });

    return json({ success: true, receiptNumber });
  } catch (err: unknown) {
    console.error('[reverse-payment]', err);
    return json({ error: errorMessage(err, 'Could not reverse the payment. Try again.') }, 500);
  }
};
