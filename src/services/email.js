export async function sendEmail({ to, subject, html }) {
  const apiKey = process.env.RESEND_API_KEY
  const from = process.env.EMAIL_FROM
  if (!apiKey || !from) {
    if (process.env.NODE_ENV === 'production') throw new Error('Email delivery is not configured.')
    console.info(`Email preview for ${to}\nSubject: ${subject}\n${html.replace(/<[^>]+>/g, ' ')}`)
    return
  }
  const response = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to: [to], subject, html }), signal: AbortSignal.timeout(8000) })
  if (!response.ok) throw new Error(`Email provider returned ${response.status}.`)
}
