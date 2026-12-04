import Stripe from 'stripe'

let _stripe: Stripe | null = null

// 빌드 타임에는 STRIPE_SECRET_KEY가 없을 수 있어 지연 생성한다.
export function getStripe(): Stripe {
  if (!_stripe) _stripe = new Stripe(process.env.STRIPE_SECRET_KEY!)
  return _stripe
}

export const CREDIT_PACKS = {
  pack_10: { credits: 10, amountKrw: 2000, label: '10 크레딧' },
  pack_50: { credits: 50, amountKrw: 9000, label: '50 크레딧' },
} as const

export type CreditPackId = keyof typeof CREDIT_PACKS
