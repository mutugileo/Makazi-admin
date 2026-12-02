import type { APIRoute } from 'astro';
import { makeSupabaseClient } from '../../../lib/supabase';
import { errorMessage } from '../../../lib/errors';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

export const POST: APIRoute = async ({ request, locals, cookies }) => {
  const user = locals.user;
  if (!user) return json({ error: 'Unauthorized' }, 401);

  const supabase = makeSupabaseClient(cookies);
  if (!supabase) return json({ error: 'Database not configured' }, 500);

  try {
    const body = (await request.json()) as { ticketId?: string; feedback?: string };
    const ticketId = typeof body.ticketId === 'string' ? body.ticketId.trim() : '';
    const feedback = typeof body.feedback === 'string' ? body.feedback.trim().slice(0, 1000) : '';

    if (!ticketId) {
      return json({ error: 'Ticket ID is required.' }, 400);
    }

    const { data, error } = await supabase.rpc('confirm_support_ticket_completed', {
      p_ticket_id: ticketId,
      p_company_id: user.companyId,
      p_completed_by_email: user.email,
      p_feedback: feedback || null,
    });

    if (error || !data) {
      const message = errorMessage(
        error,
        'Ticket must be marked Done before you can mark it Completed.'
      );
      return json({ error: message }, 400);
    }

    const ticket = Array.isArray(data) ? data[0] : data;
    return json({ ticket });
  } catch (err: unknown) {
    return json(
      { error: errorMessage(err, 'Could not mark this ticket as completed. Try again.') },
      500
    );
  }
};
