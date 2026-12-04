import { redirect } from 'next/navigation'
import { auth } from '@/lib/auth'
import { sql } from '@/lib/db'
import { CreditPurchase } from '@/components/CreditPurchase'

// 로그인 세션 기반 페이지라 정적 프리렌더 대상이 아님
export const instant = false

export default async function AccountPage() {
  const session = await auth()
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) redirect('/login')

  const rows = await sql`select credits from users where id = ${userId}`
  const credits = (rows[0] as { credits: number } | undefined)?.credits ?? 0

  return (
    <main className="flex-1">
      <section className="mx-auto max-w-2xl px-6 py-16">
        <p className="text-xs font-semibold tracking-[0.2em] text-neutral-400">ACCOUNT</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">{session?.user?.email}</h1>

        <div className="mt-8 rounded-2xl bg-neutral-900 p-6 text-white">
          <p className="text-xs font-medium text-neutral-400">보유 크레딧</p>
          <p className="mt-1 text-4xl font-bold">{credits}</p>
        </div>

        <h2 className="mt-10 text-lg font-bold">크레딧 충전</h2>
        <div className="mt-4">
          <CreditPurchase />
        </div>
      </section>
    </main>
  )
}
