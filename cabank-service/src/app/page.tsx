import Link from "next/link";
import Image from "next/image";
import { CATALOG } from "@/data/catalog";

export default function Home() {
  return (
    <main className="flex-1">
      <section className="mx-auto max-w-3xl px-6 pt-24 pb-16 text-center">
        <p className="text-sm font-medium tracking-wide text-neutral-500">CA_BANK</p>
        <h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">
          가상모델 아카데미
        </h1>
        <p className="mt-6 text-lg text-neutral-600">
          어떤 스타일로 바꿔도 같은 얼굴, 같은 체형 — 콘텐츠 제작에 쓸 수 있는
          일관된 캐릭터를 코드로 제공합니다.
        </p>
        <div className="mt-10">
          <Link
            href="/gallery"
            className="inline-flex items-center rounded-full bg-neutral-900 px-6 py-3 text-sm font-semibold text-white hover:bg-neutral-700"
          >
            캐릭터 둘러보기
          </Link>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-6 pb-24">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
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
              </div>
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}
