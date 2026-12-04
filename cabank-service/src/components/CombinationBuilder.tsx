'use client'

import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useSession } from 'next-auth/react'
import type { DemoScene } from '@/data/catalog'

export function CombinationBuilder({
  characterCode,
  demo,
}: {
  characterCode: string
  demo: DemoScene[]
}) {
  const { data: session } = useSession()
  const [selected, setSelected] = useState(demo[0].code)
  const [status, setStatus] = useState<'idle' | 'generating' | 'done' | 'error'>('idle')
  const [resultUrl, setResultUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const scene = demo.find((d) => d.code === selected)!

  async function handleGenerate() {
    setStatus('generating')
    setError(null)

    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ characterCode, sceneCode: selected }),
    })
    const data = await res.json()

    if (!res.ok) {
      setError(data.error ?? '생성에 실패했습니다.')
      setStatus('error')
      return
    }

    setResultUrl(data.imageUrl)
    setStatus('done')
  }

  return (
    <div className="grid gap-8 rounded-3xl bg-neutral-50 p-6 sm:p-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-12">
      <div className="relative mx-auto aspect-[4/5] w-full max-w-sm overflow-hidden rounded-2xl bg-neutral-200 shadow-sm">
        {status === 'done' && resultUrl ? (
          <Image src={resultUrl} alt={scene.label} fill unoptimized className="object-cover" sizes="(min-width: 1024px) 420px, 90vw" />
        ) : status === 'generating' ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-neutral-400">
            <div className="h-9 w-9 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-600" />
            <p className="text-sm font-medium">생성 중</p>
          </div>
        ) : (
          <Image src={scene.image} alt={scene.label} fill className="object-cover opacity-60" sizes="(min-width: 1024px) 420px, 90vw" />
        )}
      </div>

      <div className="flex flex-col justify-center">
        <p className="text-xs font-semibold tracking-[0.2em] text-neutral-400">CUSTOMIZE</p>
        <h2 className="mt-2 text-2xl font-bold tracking-tight">장소를 선택하세요</h2>
        <p className="mt-2 text-sm text-neutral-500">
          얼굴과 체형은 그대로, 장소와 분위기만 바꿔 새로운 장면을 생성합니다.
        </p>

        <div className="mt-6 flex flex-wrap gap-2">
          {demo.map((d) => (
            <button
              key={d.code}
              onClick={() => {
                setSelected(d.code)
                setStatus('idle')
                setResultUrl(null)
              }}
              className={`rounded-full px-5 py-2.5 text-sm font-semibold transition ${
                selected === d.code
                  ? 'bg-neutral-900 text-white'
                  : 'bg-white text-neutral-600 ring-1 ring-neutral-200 hover:ring-neutral-300'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>

        <div className="mt-8">
          {session?.user ? (
            <button
              onClick={handleGenerate}
              disabled={status === 'generating'}
              className="w-full rounded-full bg-neutral-900 px-8 py-4 text-sm font-semibold text-white transition hover:bg-neutral-700 disabled:opacity-50 sm:w-auto"
            >
              {status === 'generating' ? '생성 중…' : '이 조합으로 생성하기'}
            </button>
          ) : (
            <Link
              href="/login"
              className="inline-flex rounded-full bg-neutral-900 px-8 py-4 text-sm font-semibold text-white transition hover:bg-neutral-700"
            >
              로그인하고 생성하기
            </Link>
          )}
          {error && (
            <p className="mt-3 text-sm text-red-500">
              {error}
              {error.includes('크레딧') && (
                <>
                  {' '}
                  <Link href="/account" className="underline">
                    충전하러 가기
                  </Link>
                </>
              )}
            </p>
          )}
          {!error && <p className="mt-3 text-xs text-neutral-400">완성까지 약 30초가 걸려요. (1회당 1크레딧)</p>}
        </div>
      </div>
    </div>
  )
}
