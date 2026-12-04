import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { getStripe, CREDIT_PACKS, type CreditPackId } from '@/lib/stripe'

export async function POST(req: Request) {
  const session = await auth()
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 })

  const { packId } = (await req.json()) as { packId?: CreditPackId }
  const pack = packId ? CREDIT_PACKS[packId] : undefined
  if (!pack) return NextResponse.json({ error: '존재하지 않는 크레딧 팩입니다.' }, { status: 400 })

  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL ?? 'http://localhost:3000'

  const checkoutSession = await getStripe().checkout.sessions.create({
    mode: 'payment',
    line_items: [
      {
        price_data: {
          currency: 'krw',
          product_data: { name: pack.label },
          unit_amount: pack.amountKrw,
        },
        quantity: 1,
      },
    ],
    metadata: { userId, credits: String(pack.credits) },
    success_url: `${baseUrl}/account?purchase=success`,
    cancel_url: `${baseUrl}/account?purchase=cancelled`,
  })

  return NextResponse.json({ url: checkoutSession.url })
}
