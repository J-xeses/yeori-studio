'use client'

import { useState } from 'react'
import { CREDIT_PACKS, type CreditPackId } from '@/lib/stripe'

export function CreditPurchase() {
  const [loadingPack, setLoadingPack] = useState<CreditPackId | null>(null)

  async function handlePurchase(packId: CreditPackId) {
    setLoadingPack(packId)
    const res = await fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ packId }),
    })
    const data = await res.json()
    if (data.url) {
      window.location.href = data.url
    } else {
      setLoadingPack(null)
    }
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {(Object.entries(CREDIT_PACKS) as [CreditPackId, (typeof CREDIT_PACKS)[CreditPackId]][]).map(
        ([id, pack]) => (
          <button
            key={id}
            onClick={() => handlePurchase(id)}
            disabled={loadingPack !== null}
            className="flex items-center justify-between rounded-2xl bg-neutral-50 px-5 py-4 text-left transition hover:bg-neutral-100 disabled:opacity-50"
          >
            <div>
              <p className="font-semibold">{pack.label}</p>
              <p className="text-xs text-neutral-500">₩{pack.amountKrw.toLocaleString()}</p>
            </div>
            <span className="text-sm font-semibold text-neutral-900">
              {loadingPack === id ? '이동 중…' : '충전'}
            </span>
          </button>
        ),
      )}
    </div>
  )
}
