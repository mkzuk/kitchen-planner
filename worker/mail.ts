export const BREVO_URL = 'https://api.brevo.com/v3/smtp/email'
// Brevo expires an API key after 90 days without a call; reset mails alone can be rarer.
export const BREVO_KEEPALIVE_URL = 'https://api.brevo.com/v3/smtp/statistics/aggregatedReport?days=1'
export const DEFAULT_SENDER_NAME = 'Furniture Planner'
export const RESET_SUBJECT = 'Ustawienie nowego hasła'

export type MailConfig = { BREVO_API_KEY?: string; MAIL_FROM?: string; MAIL_FROM_NAME?: string }
export type Mail = { to: string; subject: string; html: string; text: string }

export const mailConfigured = (config: MailConfig) => Boolean(config.BREVO_API_KEY && config.MAIL_FROM)

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export function resetMail(to: string, link: string, companyName?: string | null): Mail {
  const greeting = companyName ? `Otrzymaliśmy prośbę o ustawienie nowego hasła w aplikacji firmy ${companyName.replace(/\.$/, '')}.` : 'Otrzymaliśmy prośbę o ustawienie nowego hasła.'
  const notice = 'Link jest ważny przez 60 minut. Jeśli to nie Ty prosiłeś o zmianę hasła, zignoruj tę wiadomość.'
  return {
    to,
    subject: RESET_SUBJECT,
    text: `${greeting}\n\nUstaw nowe hasło: ${link}\n\n${notice}\n`,
    html: `<p>${escapeHtml(greeting)}</p><p><a href="${escapeHtml(link)}">Ustaw nowe hasło</a></p><p>${escapeHtml(notice)}</p>`,
  }
}

export type SendResult = { status: number; messageId?: string }

export async function sendMail(config: MailConfig, mail: Mail, fetchImpl: typeof fetch): Promise<SendResult> {
  if (!config.BREVO_API_KEY || !config.MAIL_FROM) throw new Error('mail is not configured')
  const response = await fetchImpl(BREVO_URL, {
    method: 'POST',
    headers: { 'api-key': config.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: config.MAIL_FROM, name: config.MAIL_FROM_NAME || DEFAULT_SENDER_NAME },
      to: [{ email: mail.to }],
      subject: mail.subject,
      htmlContent: mail.html,
      textContent: mail.text,
    }),
  })
  const body = (await response.json().catch(() => null)) as { messageId?: unknown } | null
  if (!response.ok) throw new Error(`Brevo answered HTTP ${response.status}`)
  return { status: response.status, messageId: typeof body?.messageId === 'string' ? body.messageId : undefined }
}

export async function keepMailKeyAlive(config: MailConfig, fetchImpl: typeof fetch): Promise<void> {
  if (!mailConfigured(config)) return
  const response = await fetchImpl(BREVO_KEEPALIVE_URL, { headers: { 'api-key': config.BREVO_API_KEY!, Accept: 'application/json' } })
  await response.body?.cancel()
  if (!response.ok) throw new Error(`Brevo keep-alive answered HTTP ${response.status}`)
}
