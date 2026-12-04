import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { CATALOG, getCharacter } from "@/data/catalog";
import { CombinationBuilder } from "@/components/CombinationBuilder";

export function generateStaticParams() {
  return CATALOG.map((c) => ({ code: c.code }));
}

export default async function CharacterPage(props: PageProps<"/gallery/[code]">) {
  const { code } = await props.params;
  const character = getCharacter(code);
  if (!character) notFound();

  return (
    <main className="flex-1">
      <section className="mx-auto max-w-6xl px-6 pt-12 pb-8">
        <Link href="/gallery" className="text-sm font-medium text-neutral-400 hover:text-neutral-700">
          ← 갤러리
        </Link>
        <p className="mt-6 text-xs font-semibold tracking-[0.2em] text-neutral-400">CHARACTER</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{character.label}</h1>
        <p className="mt-3 max-w-xl text-neutral-500">{character.summary}</p>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-20">
        {character.demo ? (
          <CombinationBuilder characterCode={character.code} demo={character.demo} />
        ) : (
          <div className="rounded-2xl bg-neutral-50 p-10 text-center text-sm text-neutral-400">
            이 캐릭터의 조합 생성은 준비 중입니다.
          </div>
        )}
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-24">
        <h2 className="text-xl font-bold tracking-tight">룩북</h2>
        <p className="mt-1 text-sm text-neutral-500">동일한 얼굴·체형을 유지한 스타일 레퍼런스입니다.</p>
        <div className="mt-6 grid grid-cols-2 gap-5 sm:grid-cols-3">
          {character.styles.map((s) => (
            <div key={s.code} className="overflow-hidden rounded-2xl bg-neutral-100 transition hover:shadow-lg">
              <div className="relative aspect-[3/4] w-full">
                <Image
                  src={s.image}
                  alt={s.label}
                  fill
                  className="object-cover"
                  sizes="(min-width: 640px) 33vw, 50vw"
                />
              </div>
              <div className="p-3">
                <p className="text-sm font-semibold">{s.label}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
