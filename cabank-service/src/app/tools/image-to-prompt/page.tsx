'use client'

import { useState, useRef } from 'react'
import { useSession } from 'next-auth/react'
import Link from 'next/link'

export default function ImageToPromptPage() {
  const { data: session } = useSession()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle')
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  function handleFile(f: File) {
    setFile(f)
    setPreview(URL.createObjectURL(f))
    setStatus('idle')
    setResult(null)
    setError(null)
  }

  async function handleAnalyze() {
    if (!file) return
    setStatus('loading')
    setError(null)

    const formData = new FormData()
    formData.append('image', file)

    const res = await fetch('/api/analyze-image', { method: 'POST', body: formData })
    const data = await res.json()

    if (!res.ok) {
      setError(data.error ?? '분석에 실패했습니다.')
      setStatus('error')
      return
    }

    setResult(data.prompt)
    setStatus('done')
  }

  function handleCopy() {
    if (!result) return
    navigator.clipboard.writeText(result)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <main className="flex-1">
      <section className="mx-auto max-w-3xl px-6 pt-16 pb-24">
        <p className="text-xs font-semibold tracking-[0.2em] text-neutral-400">TOOL</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">이미지 → 프롬프트</h1>
        <p className="mt-3 text-neutral-500">
          사진을 올리면 카메라 앵글·조명·스타일까지 담아 그대로 재현할 수 있는 프롬프트를 추출합니다.
        </p>

        <div className="mt-10 rounded-3xl bg-neutral-50 p-6 sm:p-10">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) handleFile(f)
            }}
          />

          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex aspect-video w-full items-center justify-center overflow-hidden rounded-2xl bg-neutral-200 transition hover:bg-neutral-300/70"
          >
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="업로드한 이미지" className="h-full w-full object-contain" />
            ) : (
              <span className="text-sm font-medium text-neutral-500">클릭해서 이미지 업로드</span>
            )}
          </button>

          <div className="mt-6">
            {session?.user ? (
              <button
                onClick={handleAnalyze}
                disabled={!file || status === 'loading'}
                className="w-full rounded-full bg-neutral-900 px-8 py-4 text-sm font-semibold text-white transition hover:bg-neutral-700 disabled:opacity-40 sm:w-auto"
              >
                {status === 'loading' ? '분석 중…' : '프롬프트 추출하기'}
              </button>
            ) : (
              <Link
                href="/login"
                className="inline-flex rounded-full bg-neutral-900 px-8 py-4 text-sm font-semibold text-white transition hover:bg-neutral-700"
              >
                로그인하고 분석하기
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
            {!error && <p className="mt-3 text-xs text-neutral-400">1회 분석당 1크레딧이 소모됩니다.</p>}
          </div>

          {status === 'done' && result && (
            <div className="mt-8">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold tracking-[0.2em] text-neutral-400">RESULT</p>
                <button onClick={handleCopy} className="text-xs font-semibold text-neutral-500 hover:text-neutral-900">
                  {copied ? '복사됨' : '복사하기'}
                </button>
              </div>
              <p className="mt-2 whitespace-pre-wrap rounded-2xl bg-white p-5 text-sm leading-relaxed text-neutral-700 ring-1 ring-neutral-200">
                {result}
              </p>
            </div>
          )}
        </div>
      </section>
    </main>
  )
}
