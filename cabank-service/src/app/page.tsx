import Link from "next/link";
import Image from "next/image";
import { CATALOG } from "@/data/catalog";

const SHOWCASE = [
  { src: "/catalog/east_asian_female/demo/scene_cafe.png", alt: "카페" },
  { src: "/catalog/east_asian_female/BASE_CHAR_03_minimal_office.jpg", alt: "오피스룩" },
  { src: "/catalog/east_asian_female/demo/scene_street.png", alt: "거리" },
];

const FEATURES = [
  {
    title: "고정된 얼굴·체형",
    body: "어떤 스타일로 바꿔도 동일 인물로 인식되는 캐릭터 코드.",
  },
  {
    title: "실시간 조합 생성",
    body: "장소·분위기를 고르면 그 조합으로 즉시 새로 생성합니다.",
  },
  {
    title: "다양한 라인업",
    body: "성별·인종별 기본 캐릭터와 검증된 스타일 레퍼런스.",
  },
];

export default function Home() {
  return (
    <main className="flex-1">
      <section className="mx-auto grid max-w-6xl items-center gap-12 px-6 pt-20 pb-24 lg:grid-cols-2 lg:pt-28">
        <div>
          <p className="text-xs font-semibold tracking-[0.2em] text-neutral-400">
            VIRTUAL CHARACTER PLATFORM
          </p>
          <h1 className="mt-4 text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl">
            하나의 얼굴,
            <br />
            무한한 장면.
          </h1>
          <p className="mt-6 max-w-md text-base leading-relaxed text-neutral-500">
            같은 얼굴과 체형을 유지한 채, 장소와 분위기만 바꿔 원하는 장면을
            그 자리에서 생성하세요. 콘텐츠 제작을 위한 일관된 가상 캐릭터.
          </p>
          <div className="mt-10 flex items-center gap-4">
            <Link
              href="/gallery"
              className="inline-flex items-center rounded-full bg-neutral-900 px-7 py-3.5 text-sm font-semibold text-white transition hover:bg-neutral-700"
            >
              캐릭터 둘러보기
            </Link>
            <Link
              href="/gallery/east_asian_female"
              className="text-sm font-semibold text-neutral-600 transition hover:text-neutral-900"
            >
              데모 체험하기 →
            </Link>
          </div>
        </div>

        <div className="relative mx-auto h-[360px] w-full max-w-sm sm:h-[420px]">
          <div className="absolute left-0 top-6 h-64 w-48 -rotate-6 overflow-hidden rounded-2xl shadow-xl ring-1 ring-black/5 sm:h-72 sm:w-56">
            <Image src={SHOWCASE[0].src} alt={SHOWCASE[0].alt} fill className="object-cover" sizes="224px" />
          </div>
          <div className="absolute left-1/2 top-0 h-72 w-52 -translate-x-1/2 overflow-hidden rounded-2xl shadow-2xl ring-1 ring-black/5 sm:h-80 sm:w-60">
            <Image src={SHOWCASE[1].src} alt={SHOWCASE[1].alt} fill className="object-cover" sizes="240px" priority />
          </div>
          <div className="absolute right-0 top-10 h-64 w-48 rotate-6 overflow-hidden rounded-2xl shadow-xl ring-1 ring-black/5 sm:h-72 sm:w-56">
            <Image src={SHOWCASE[2].src} alt={SHOWCASE[2].alt} fill className="object-cover" sizes="224px" />
          </div>
        </div>
      </section>

      <section className="border-y border-neutral-100 bg-neutral-50/60">
        <div className="mx-auto grid max-w-6xl gap-10 px-6 py-16 sm:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title}>
              <h3 className="text-sm font-bold text-neutral-900">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-neutral-500">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-20">
        <div className="flex items-baseline justify-between">
          <h2 className="text-2xl font-bold tracking-tight">캐릭터 라인업</h2>
          <Link href="/gallery" className="text-sm font-semibold text-neutral-500 hover:text-neutral-900">
            전체 보기 →
          </Link>
        </div>
        <div className="mt-8 grid grid-cols-2 gap-5 sm:grid-cols-4">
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
