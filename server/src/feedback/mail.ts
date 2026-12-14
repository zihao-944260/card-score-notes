import nodemailer from 'nodemailer'
import { getPrisma } from '../db/prisma'

export function startFeedbackMail(): () => void {
  const { SMTP_HOST, SMTP_USER, SMTP_PASS, FEEDBACK_MAIL_TO, SMTP_FROM = SMTP_USER } = process.env
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !SMTP_FROM || !FEEDBACK_MAIL_TO) {
    console.info('[feedback] 邮箱未配置，反馈将保留待发送')
    return () => {}
  }

  const port = Number(process.env.SMTP_PORT || 465)
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 30000,
  })
  let stopped = false
  let timer: ReturnType<typeof setTimeout>
  async function drain(): Promise<void> {
    let delay = 15000
    try {
      const feedback = getPrisma().feedback
      const due = { notifiedAt: null, nextAttemptAt: { lte: new Date() } }
      const item = await feedback.findFirst({ where: due, orderBy: { nextAttemptAt: 'asc' } })
      if (!item) return
      // 领取期间其他实例跳过此条，进程中断后可重新领取。
      const attempts = item.attempts + 1
      const claimed = await feedback.updateMany({
        where: { id: item.id, ...due, attempts: item.attempts },
        data: { attempts, nextAttemptAt: new Date(Date.now() + 300000) },
      })
      delay = 0
      if (!claimed.count) return
      const where = { id: item.id, attempts }
      try {
        const images = await getPrisma().feedbackImage.findMany({
          where: { feedbackId: item.id },
          orderBy: { position: 'asc' },
        })
        await transport.sendMail({
          from: SMTP_FROM,
          to: FEEDBACK_MAIL_TO,
          subject: ['打牌记账', item.category, item.title || '新的意见反馈']
            .filter(Boolean)
            .join(' · '),
          messageId: `<feedback-${item.id}@card-score-notes.local>`,
          text: [
            item.content,
            ...images
              .filter((img) => img.url)
              .map(
                (img) =>
                  `反馈图片 ${img.position + 1} ${img.url}${img.password ? '\n访问密码 ' + img.password : ''}`,
              ),
          ].join('\n\n'),
          attachments: images.flatMap((image) =>
            image.data
              ? [
                  {
                    filename: `反馈图片-${image.position + 1}.${image.format}`,
                    contentType: `image/${image.format}`,
                    content: image.data,
                  },
                ]
              : [],
          ),
        })
      } catch {
        const backoff = Math.min(3600000, 60000 * 2 ** Math.min(6, attempts - 1))
        await feedback.updateMany({
          where,
          data: { nextAttemptAt: new Date(Date.now() + backoff) },
        })
        console.error('[feedback] 邮件发送失败，将重试', item.id)
        return
      }
      await feedback.updateMany({ where, data: { notifiedAt: new Date() } })
    } catch {
      console.error('[feedback] 邮件队列处理失败')
      delay = 15000
    } finally {
      if (!stopped) timer = setTimeout(() => void drain(), delay)
    }
  }
  void drain()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
