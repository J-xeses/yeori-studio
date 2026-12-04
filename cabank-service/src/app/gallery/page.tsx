import Link from "next/link";
import Image from "next/image";
import { CATALOG } from "@/data/catalog";

export default function GalleryPage() {
  return (
    <main className="flex-1">
      <section className="mx-auto max-w-6xl px-6 pt-16 pb-10">
        <p className="text-xs font-semibold tracking-[0.2em] text-neutral-400">GALLERY</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">캐릭터 갤러리</h1>
        <p className="mt-3 max-w-xl text-neutral-500">
          성별·인종별 기본 캐릭터 4종. 캐릭터를 선택해 스타일과 조합을 확인하세요.
        </p>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-24">
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
          {CATALOG.map((c) => (
            <Link
              key={c.code}
              href={`/gallery/${c.code}`}
              className="group overflow-hidden rounded-2xl bg-neutral-100 transition hover:shadow-lg"
            >
              <div className="relative aspect-[3/4] w-full">
                <Image
                  src={c.cover}
                  alt={c.label}
                  fill
                  className="object-cover transition duration-300 group-hover:scale-105"
                  sizes="(min-width: 640px) 25vw, 50vw"
                />
              </div>
              <div className="p-4">
                <p className="text-sm font-semibold">{c.label}</p>
                <p className="mt-0.5 text-xs text-neutral-400">{c.styles.length}개 스타일</p>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}
