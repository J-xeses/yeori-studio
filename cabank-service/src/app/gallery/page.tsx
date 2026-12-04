import Link from "next/link";
import Image from "next/image";
import { CATALOG } from "@/data/catalog";

export default function GalleryPage() {
  return (
    <main className="flex-1">
      <section className="mx-auto max-w-5xl px-6 pt-16 pb-4">
        <Link href="/" className="text-sm text-neutral-500 hover:underline">
          ← 홈
        </Link>
        <h1 className="mt-4 text-3xl font-bold tracking-tight">캐릭터 갤러리</h1>
        <p className="mt-2 text-neutral-600">
          성별·인종별 기본 캐릭터 4종. 각 캐릭터를 눌러 스타일 변형을 확인하세요.
        </p>
      </section>

      <section className="mx-auto max-w-5xl px-6 pb-24">
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
          {CATALOG.map((c) => (
            <Link
              key={c.code}
              href={`/gallery/${c.code}`}
              className="group overflow-hidden rounded-xl border border-neutral-200 bg-white"
            >
              <div className="relative aspect-[3/4] w-full">
                <Image
                  src={c.cover}
                  alt={c.label}
                  fill
                  className="object-cover transition group-hover:scale-105"
                  sizes="(min-width: 640px) 25vw, 50vw"
                />
              </div>
              <div className="p-3">
                <p className="text-sm font-semibold">{c.label}</p>
                <p className="mt-1 text-xs text-neutral-500">{c.styles.length}개 스타일</p>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}
