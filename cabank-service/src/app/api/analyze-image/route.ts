import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { sql } from '@/lib/db'
import { getAnthropic, IMAGE_TO_PROMPT_INSTRUCTIONS } from '@/lib/anthropic'

export const maxDuration = 30

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_BYTES = 5 * 1024 * 1024 // 5MB

export async function POST(req: Request) {
  const session = await auth()
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 })

  const formData = await req.formData()
  const file = formData.get('image')
  if (!(file instanceof File) || !ALLOWED_TYPES.includes(file.type)) {
    return NextResponse.json({ error: 'JPEG/PNG/WEBP 이미지를 업로드하세요.' }, { status: 400 })
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: '이미지 용량은 5MB 이하여야 합니다.' }, { status: 400 })
  }

  const spent = await sql`
    update users set credits = credits - 1
    where id = ${userId} and credits > 0
    returning credits
  `
  if (spent.length === 0) {
    return NextResponse.json({ error: '크레딧이 부족합니다.' }, { status: 402 })
  }

  try {
    const bytes = Buffer.from(await file.arrayBuffer())
    const base64 = bytes.toString('base64')

    const message = await getAnthropic().messages.create({
      model: 'claude-sonnet-5',
      max_tokens: 1024,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: file.type as 'image/jpeg' | 'image/png' | 'image/webp',
                data: base64,
              },
            },
            { type: 'text', text: IMAGE_TO_PROMPT_INSTRUCTIONS },
          ],
        },
      ],
    })

    const textBlock = message.content.find((block) => block.type === 'text')
    const prompt = textBlock && 'text' in textBlock ? textBlock.text : null
    if (!prompt) throw new Error('분석 결과가 비어있습니다.')

    await sql`
      insert into credit_transactions (user_id, kind, amount)
      values (${userId}, 'image_analysis', -1)
    `

    return NextResponse.json({ prompt })
  } catch {
    await sql`update users set credits = credits + 1 where id = ${userId}`
    return NextResponse.json(
      { error: '분석 중 오류가 발생했습니다. 크레딧은 환불되었습니다.' },
      { status: 500 },
    )
  }
}
