import {
  NOTIFICATION_KIND_LABELS,
  NOTIFICATION_URGENCY_LABELS,
  type NotificationKind,
  type NotificationUrgency,
} from '@corecheck/shared';

export interface EmailNotice {
  kind: NotificationKind;
  title: string;
  body: string;
  action: string | null;
  urgency: NotificationUrgency;
  escalated: boolean;
  link: string | null;
  organisation: string;
  recipientName: string;
}

const escapeHtml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const URGENCY_COLOURS: Record<NotificationUrgency, { bg: string; fg: string }> = {
  normal: { bg: '#EEF2F7', fg: '#334155' },
  high: { bg: '#FFF4E5', fg: '#8A4B00' },
  critical: { bg: '#FDECEC', fg: '#A11A1A' },
};

/**
 * The email for one notification (NTF-005): what it concerns, what
 * happened, how urgent it is and what to do, with a link into CoreCheck.
 * Nothing beyond what the in-app notification shows the same person, so
 * no unauthorised data leaves the app. Urgency is written out, not shown by
 * colour alone.
 */
export const renderEmail = (
  notice: EmailNotice,
  webAppUrl: string,
): { subject: string; html: string; text: string } => {
  const urgency = NOTIFICATION_URGENCY_LABELS[notice.urgency];
  const prefix =
    notice.escalated ? 'Escalated: ' : notice.urgency === 'normal' ? '' : `${urgency}: `;
  const subject = `${prefix}${notice.title}`;
  const url = notice.link ? `${webAppUrl}${notice.link}` : webAppUrl;
  const preferences = `${webAppUrl}/profile#notifications`;
  const event = NOTIFICATION_KIND_LABELS[notice.kind];
  const colours = URGENCY_COLOURS[notice.urgency];

  const text = [
    `Hello ${notice.recipientName},`,
    '',
    notice.title,
    notice.body,
    '',
    `Event: ${event}`,
    `Urgency: ${urgency}${notice.escalated ? ' (escalated: still waiting)' : ''}`,
    ...(notice.action ? [`What to do: ${notice.action}`] : []),
    '',
    `Open in CoreCheck: ${url}`,
    '',
    `${notice.organisation} · CoreCheck`,
    `Change which notifications you receive: ${preferences}`,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#F4F6FA;font-family:Arial,Helvetica,sans-serif;color:#1F2937">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6FA;padding:24px 12px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:12px">
        <tr><td style="padding:20px 24px;border-bottom:1px solid #E2E8F0">
          <strong style="font-size:18px;color:#1556C0">CoreCheck</strong>
          <span style="font-size:13px;color:#64748B"> · ${escapeHtml(notice.organisation)}</span>
        </td></tr>
        <tr><td style="padding:24px">
          <p style="margin:0 0 12px;font-size:14px;color:#64748B">Hello ${escapeHtml(notice.recipientName)},</p>
          <p style="margin:0 0 12px">
            <span style="display:inline-block;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:bold;background:${colours.bg};color:${colours.fg}">${escapeHtml(urgency)} urgency${notice.escalated ? ' · Escalated' : ''}</span>
            <span style="font-size:12px;color:#64748B;margin-left:6px">${escapeHtml(event)}</span>
          </p>
          <h1 style="margin:0 0 8px;font-size:20px;line-height:1.3;color:#0F172A">${escapeHtml(notice.title)}</h1>
          <p style="margin:0 0 16px;font-size:15px;line-height:1.5">${escapeHtml(notice.body)}</p>
          ${
            notice.action
              ? `<p style="margin:0 0 20px;padding:12px 14px;background:#F1F5F9;border-radius:8px;font-size:14px"><strong>What to do:</strong> ${escapeHtml(notice.action)}</p>`
              : ''
          }
          <a href="${escapeHtml(url)}" style="display:inline-block;background:#1556C0;color:#FFFFFF;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:8px">Open in CoreCheck</a>
        </td></tr>
        <tr><td style="padding:16px 24px;border-top:1px solid #E2E8F0;font-size:12px;color:#64748B">
          You receive this because of your role in ${escapeHtml(notice.organisation)}.
          <a href="${escapeHtml(preferences)}" style="color:#1556C0">Change which notifications you receive</a>; mandatory ones stay on.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
};
