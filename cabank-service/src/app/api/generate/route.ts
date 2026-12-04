import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { sql } from '@/lib/db'
import { CHARACTER_REFS, SCENE_PROMPTS } from '@/lib/characterRefs'

export const maxDuration = 60

export async function POST(req: Request) {
  const session = await auth()
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 })

  const { characterCode, sceneCode } = (await req.json()) as {
    characterCode?: string
    sceneCode?: string
  }

  const customReferenceId = characterCode ? CHARACTER_REFS[characterCode] : undefined
  const prompt = sceneCode ? SCENE_PROMPTS[sceneCode] : undefined
  if (!customReferenceId || !prompt || !characterCode || !sceneCode) {
    return NextResponse.json({ error: '지원하지 않는 조합입니다.' }, { status: 400 })
  }

  // 크레딧 1개 선차감 (잔액 있을 때만 성공하는 원자적 업데이트)
  const spent = await sql`
    update users set credits = credits - 1
    where id = ${userId} and credits > 0
    returning credits
  `
  if (spent.length === 0) {
    return NextResponse.json({ error: '크레딧이 부족합니다.' }, { status: 402 })
  }

  try {
    const createRes = await fetch('https://api.higgsfield.ai/higgsfield-ai/soul/v2/standard', {
      method: 'POST',
      headers: {
        Authorization: `Key ${process.env.HF_CREDENTIALS}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prompt,
        custom_reference_id: customReferenceId,
        custom_reference_strength: 1.0,
        batch_size: 1,
        resolution: '1080p',
        aspect_ratio: '3:4',
        enhance_prompt: false,
      }),
    })
    const createData = await createRes.json()
    if (!createData.status_url) throw new Error('생성 요청 실패')

    let imageUrl: string | null = null
    for (let i = 0; i < 15; i++) {
      await new Promise((resolve) => setTimeout(resolve, 3000))
      const statusRes = await fetch(createData.status_url, {
        headers: { Authorization: `Key ${process.env.HF_CREDENTIALS}` },
      })
      const statusData = await statusRes.json()
      if (statusData.status === 'completed') {
        imageUrl = statusData.images[0].url
        break
      }
      if (statusData.status === 'failed') throw new Error('생성 실패')
    }

    if (!imageUrl) throw new Error('생성 시간 초과')

    await sql`
      insert into generations (user_id, character_code, scene_code, image_url, status, higgsfield_request_id)
      values (${userId}, ${characterCode}, ${sceneCode}, ${imageUrl}, 'completed', ${createData.request_id})
    `
    await sql`
      insert into credit_transactions (user_id, kind, amount)
      values (${userId}, 'generation', -1)
    `

    return NextResponse.json({ imageUrl })
  } catch {
    // 실패 시 선차감된 크레딧 환불
    await sql`update users set credits = credits + 1 where id = ${userId}`
    return NextResponse.json(
      { error: '생성 중 오류가 발생했습니다. 크레딧은 환불되었습니다.' },
      { status: 500 },
    )
  }
}
