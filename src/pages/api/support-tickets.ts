import type { APIRoute } from 'astro';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { makeSupabaseClient } from '../../lib/supabase';
import { errorMessage } from '../../lib/errors';
import {
  SUPPORT_TICKET_BUCKET,
  buildMakaziTicketCode,
  listCompanySupportTickets,
  validateScreenshotFile,
  validateSupportTicketInput,
} from '../../lib/support-tickets';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

export const GET: APIRoute = async ({ locals, cookies }) => {
  const user = locals.user;
  if (!user) return json({ error: 'Unauthorized' }, 401);

  const supabase = makeSupabaseClient(cookies);
  if (!supabase) return json({ error: 'Database not configured' }, 500);

  const tickets = await listCompanySupportTickets(supabase, user.companyId);
  return json({ tickets });
};

export const POST: APIRoute = async ({ request, locals, cookies }) => {
  const user = locals.user;
  if (!user) return json({ error: 'Unauthorized' }, 401);

  const supabase = makeSupabaseClient(cookies);
  if (!supabase) return json({ error: 'Database not configured' }, 500);

  let uploadedPath: string | null = null;
  try {
    const contentType = request.headers.get('content-type') ?? '';
    let title = '';
    let description = '';
    let category = 'bug';
    let priority = 'normal';
    let screenContext = '';
    let file: File | null = null;

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      title = String(formData.get('title') ?? '');
      description = String(formData.get('description') ?? '');
      category = String(formData.get('category') ?? 'bug');
      priority = String(formData.get('priority') ?? 'normal');
      screenContext = String(formData.get('screenContext') ?? '');
      const rawFile = formData.get('screenshot');
      if (rawFile instanceof File && rawFile.size > 0) {
        file = rawFile;
      }
    } else {
      const body = (await request.json()) as Record<string, unknown>;
      title = String(body.title ?? '');
      description = String(body.description ?? '');
      category = String(body.category ?? 'bug');
      priority = String(body.priority ?? 'normal');
      screenContext = String(body.screenContext ?? '');
    }

    const validated = validateSupportTicketInput({
      title,
      description,
      category,
      priority,
      screenContext,
    });
    if (!validated.ok) {
      return json({ error: validated.error }, 400);
    }

    if (file) {
      const fileBuffer = Buffer.from(await file.arrayBuffer());
      const checked = validateScreenshotFile(file.type, fileBuffer);
      if (!checked.ok) {
        return json({ error: checked.error }, checked.status);
      }
      const storagePath = `${user.companyId}/${randomUUID()}.${checked.extension}`;
      const { error: uploadErr } = await supabase.storage
        .from(SUPPORT_TICKET_BUCKET)
        .upload(storagePath, fileBuffer, {
          contentType: file.type,
          upsert: false,
        });
      if (uploadErr) {
        throw uploadErr;
      }
      uploadedPath = storagePath;
    }

    const { data: companyRow } = await supabase
      .from('companies')
      .select('name')
      .eq('id', user.companyId)
      .maybeSingle();

    const { data: inserted, error: insertErr } = await supabase
      .from('support_tickets')
      .insert({
        ticket_code: buildMakaziTicketCode(),
        product_slug: 'makazi',
        company_id: user.companyId,
        tenant_name: (companyRow as { name?: string } | null)?.name ?? null,
        reporter_user_id: user.staffId ?? null,
        reporter_name: user.name || 'Makazi Admin',
        reporter_email: user.email,
        reporter_role: user.role,
        title: validated.data.title,
        description: validated.data.description,
        category: validated.data.category,
        priority: validated.data.priority,
        status: 'received',
        attachment_path: uploadedPath,
        screen_context: validated.data.screenContext ?? 'PropAdmin Support',
        app_version: 'propadmin-web',
      })
      .select()
      .single();

    if (insertErr || !inserted) {
      if (uploadedPath) {
        await supabase.storage.from(SUPPORT_TICKET_BUCKET).remove([uploadedPath]);
      }
      throw insertErr ?? new Error('Could not save support ticket.');
    }

    let attachmentUrl: string | null = null;
    if (uploadedPath) {
      const { data: signed } = await supabase.storage
        .from(SUPPORT_TICKET_BUCKET)
        .createSignedUrl(uploadedPath, 3600);
      attachmentUrl = signed?.signedUrl ?? null;
    }

    return json({ ticket: { ...inserted, attachment_url: attachmentUrl } }, 201);
  } catch (err: unknown) {
    if (uploadedPath) {
      await supabase.storage.from(SUPPORT_TICKET_BUCKET).remove([uploadedPath]).catch(() => {});
    }
    return json({ error: errorMessage(err, 'Could not submit your ticket. Try again.') }, 500);
  }
};
