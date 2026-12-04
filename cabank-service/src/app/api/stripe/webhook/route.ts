import { NextResponse } from 'next/server'
import { getStripe } from '@/lib/stripe'
import { sql } from '@/lib/db'

export async function POST(req: Request) {
  const body = await req.text()
  const signature = req.headers.get('stripe-signature')

  let event
  try {
    event = getStripe().webhooks.constructEvent(body, signature!, process.env.STRIPE_WEBHOOK_SECRET!)
  } catch {
    return NextResponse.json({ error: 'invalid signature' }, { status: 400 })
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object
    const userId = session.metadata?.userId
    const credits = Number(session.metadata?.credits ?? 0)

    if (userId && credits > 0) {
      await sql`update users set credits = credits + ${credits} where id = ${userId}`
      await sql`
        insert into credit_transactions (user_id, kind, amount, stripe_session_id)
        values (${userId}, 'top_up', ${credits}, ${session.id})
      `
    }
  }

  return NextResponse.json({ received: true })
}
