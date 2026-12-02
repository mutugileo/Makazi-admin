import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export const SUPPORT_TICKET_BUCKET = 'support-ticket-attachments';
export const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;

export type SupportTicketStatus = 'received' | 'todo' | 'in_progress' | 'done' | 'completed';
export type SupportTicketCategory = 'bug' | 'payments' | 'billing' | 'account' | 'feature' | 'other';
export type SupportTicketPriority = 'low' | 'normal' | 'high' | 'urgent';

export const SUPPORT_TICKET_STATUSES: ReadonlyArray<{
  value: SupportTicketStatus;
  label: string;
  stepIndex: number;
}> = [
  { value: 'received', label: 'Received', stepIndex: 0 },
  { value: 'todo', label: 'To Do', stepIndex: 1 },
  { value: 'in_progress', label: 'In Progress', stepIndex: 2 },
  { value: 'done', label: 'Done', stepIndex: 3 },
  { value: 'completed', label: 'Completed', stepIndex: 4 },
];

export const SUPPORT_TICKET_CATEGORIES: ReadonlyArray<{
  value: SupportTicketCategory;
  label: string;
}> = [
  { value: 'bug', label: 'Bug or error' },
  { value: 'payments', label: 'Payments & M-Pesa' },
  { value: 'billing', label: 'Billing & subscription' },
  { value: 'account', label: 'Account & staff access' },
  { value: 'feature', label: 'Feature request' },
  { value: 'other', label: 'Other' },
];

export const SUPPORT_TICKET_PRIORITIES: ReadonlyArray<{
  value: SupportTicketPriority;
  label: string;
}> = [
  { value: 'low', label: 'Low' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];

const VALID_CATEGORIES = new Set<string>(SUPPORT_TICKET_CATEGORIES.map((c) => c.value));
const VALID_PRIORITIES = new Set<string>(SUPPORT_TICKET_PRIORITIES.map((p) => p.value));

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export interface SupportTicketRow {
  id: string;
  ticket_code: string;
  product_slug: string;
  company_id: string;
  tenant_name: string | null;
  reporter_user_id: string | null;
  reporter_name: string;
  reporter_email: string | null;
  reporter_phone: string | null;
  reporter_role: string;
  title: string;
  description: string;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  status: SupportTicketStatus;
  attachment_path: string | null;
  attachment_url?: string | null;
  screen_context: string | null;
  app_version: string | null;
  resolution_note: string | null;
  reporter_feedback: string | null;
  done_at: string | null;
  completed_at: string | null;
  completed_by_email: string | null;
  created_at: string;
  updated_at: string;
}

export function statusLabel(status: string): string {
  return SUPPORT_TICKET_STATUSES.find((s) => s.value === status)?.label ?? 'Received';
}

export function statusStepIndex(status: string): number {
  return SUPPORT_TICKET_STATUSES.find((s) => s.value === status)?.stepIndex ?? 0;
}

export function categoryLabel(category: string): string {
  return SUPPORT_TICKET_CATEGORIES.find((c) => c.value === category)?.label ?? 'Bug or error';
}

export function priorityLabel(priority: string): string {
  return SUPPORT_TICKET_PRIORITIES.find((p) => p.value === priority)?.label ?? 'Normal';
}

export function canConfirmCompleted(status: string): boolean {
  return status === 'done';
}

export function buildMakaziTicketCode(now = new Date()): string {
  const y = now.getUTCFullYear().toString().padStart(4, '0');
  const m = (now.getUTCMonth() + 1).toString().padStart(2, '0');
  const d = now.getUTCDate().toString().padStart(2, '0');
  const suffix = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
  return `MKZ-${y}${m}${d}-${suffix}`;
}

export function validateSupportTicketInput(raw: {
  title: string;
  description: string;
  category: string;
  priority: string;
  screenContext?: string;
}):
  | {
      ok: true;
      data: {
        title: string;
        description: string;
        category: SupportTicketCategory;
        priority: SupportTicketPriority;
        screenContext: string | null;
      };
    }
  | { ok: false; error: string } {
  const title = raw.title.trim();
  const description = raw.description.trim();
  if (title.length < 3 || title.length > 160) {
    return { ok: false, error: 'Enter a summary between 3 and 160 characters.' };
  }
  if (description.length < 5 || description.length > 4000) {
    return { ok: false, error: 'Describe what happened in at least 5 characters.' };
  }
  const category: SupportTicketCategory = VALID_CATEGORIES.has(raw.category)
    ? (raw.category as SupportTicketCategory)
    : 'bug';
  const priority: SupportTicketPriority = VALID_PRIORITIES.has(raw.priority)
    ? (raw.priority as SupportTicketPriority)
    : 'normal';
  const screenContext = raw.screenContext?.trim() ? raw.screenContext.trim().slice(0, 120) : null;

  return {
    ok: true,
    data: { title, description, category, priority, screenContext },
  };
}

export function matchesImageMagicBytes(mimeType: string, bytes: Uint8Array): boolean {
  const starts = (sig: number[], offset = 0) =>
    bytes.length >= offset + sig.length && sig.every((b, i) => bytes[offset + i] === b);
  if (mimeType === 'image/jpeg') return starts([0xff, 0xd8, 0xff]);
  if (mimeType === 'image/png') return starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (mimeType === 'image/webp') {
    return starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8);
  }
  return false;
}

export function validateScreenshotFile(
  mimeType: string,
  bytes: Uint8Array
): { ok: true; extension: string } | { ok: false; error: string; status: number } {
  const extension = EXTENSIONS[mimeType];
  if (!extension) {
    return { ok: false, error: 'Choose a JPEG, PNG or WebP screenshot.', status: 400 };
  }
  if (bytes.length > MAX_SCREENSHOT_BYTES) {
    return { ok: false, error: 'Screenshot is larger than 5 MB. Choose a smaller image.', status: 413 };
  }
  if (!matchesImageMagicBytes(mimeType, bytes)) {
    return { ok: false, error: 'That file is not a valid JPEG, PNG or WebP image.', status: 400 };
  }
  return { ok: true, extension };
}

export async function listCompanySupportTickets(
  supabase: SupabaseClient,
  companyId: string
): Promise<SupportTicketRow[]> {
  const { data, error } = await supabase
    .from('support_tickets')
    .select('*')
    .eq('company_id', companyId)
    .order('created_at', { ascending: false });

  if (error || !data) return [];

  const rows = data as SupportTicketRow[];
  const withUrls = await Promise.all(
    rows.map(async (row) => {
      if (!row.attachment_path) return { ...row, attachment_url: null };
      const { data: signed } = await supabase.storage
        .from(SUPPORT_TICKET_BUCKET)
        .createSignedUrl(row.attachment_path, 3600);
      return { ...row, attachment_url: signed?.signedUrl ?? null };
    })
  );
  return withUrls;
}

export async function countReadyForReviewTickets(
  supabase: SupabaseClient,
  companyId: string
): Promise<number> {
  const { count, error } = await supabase
    .from('support_tickets')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('status', 'done');

  if (error || typeof count !== 'number') return 0;
  return count;
}
