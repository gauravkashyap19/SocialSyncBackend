import nodemailer from 'nodemailer'

let smtpTransporter

export async function sendEmail({ to, subject, html }) {
  const from = process.env.EMAIL_FROM
  const smtpHost = process.env.SMTP_HOST

  if (smtpHost) {
    const smtpUser = process.env.SMTP_USER
    const smtpPass = process.env.SMTP_PASS
    if (!smtpUser || !smtpPass || !from) throw new Error('SMTP email settings are incomplete.')
    if (!smtpTransporter) {
      const port = Number(process.env.SMTP_PORT || 465)
      smtpTransporter = nodemailer.createTransport({
        host: smtpHost,
        port,
        secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
        auth: { user: smtpUser, pass: smtpPass },
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 10000,
      })
    }
    await smtpTransporter.sendMail({ from, to, subject, html })
    return
  }

  const apiKey = process.env.RESEND_API_KEY
  if (apiKey && from) {
    const response = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to: [to], subject, html }), signal: AbortSignal.timeout(8000) })
    if (!response.ok) throw new Error(`Email provider returned ${response.status}.`)
    return
  }

  if (!from || !apiKey) {
    if (process.env.NODE_ENV === 'production') throw new Error('Email delivery is not configured.')
    console.info(`Email preview for ${to}\nSubject: ${subject}\n${html.replace(/<[^>]+>/g, ' ')}`)
  }
}
