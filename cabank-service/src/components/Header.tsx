import Link from "next/link";
import { auth } from "@/lib/auth";

export function HeaderFallback() {
  return (
    <header className="sticky top-0 z-30 border-b border-neutral-200/70 bg-white/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
        <Link href="/" className="text-base font-bold tracking-tight text-neutral-900">
          CA<span className="text-neutral-300">_</span>BANK
        </Link>
        <nav className="flex items-center gap-8 text-sm font-medium text-neutral-500">
          <Link href="/gallery" className="transition hover:text-neutral-900">
            갤러리
          </Link>
          <Link href="/tools/image-to-prompt" className="transition hover:text-neutral-900">
            이미지→프롬프트
          </Link>
        </nav>
      </div>
    </header>
  );
}

export async function Header() {
  const session = await auth();

  return (
    <header className="sticky top-0 z-30 border-b border-neutral-200/70 bg-white/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
        <Link href="/" className="text-base font-bold tracking-tight text-neutral-900">
          CA<span className="text-neutral-300">_</span>BANK
        </Link>
        <nav className="flex items-center gap-8 text-sm font-medium text-neutral-500">
          <Link href="/gallery" className="transition hover:text-neutral-900">
            갤러리
          </Link>
          <Link href="/tools/image-to-prompt" className="transition hover:text-neutral-900">
            이미지→프롬프트
          </Link>
          {session?.user ? (
            <Link
              href="/account"
              className="rounded-full bg-neutral-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-neutral-700"
            >
              내 계정
            </Link>
          ) : (
            <Link
              href="/login"
              className="rounded-full bg-neutral-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-neutral-700"
            >
              로그인
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
