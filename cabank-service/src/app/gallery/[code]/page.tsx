import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { CATALOG, getCharacter } from "@/data/catalog";

export function generateStaticParams() {
  return CATALOG.map((c) => ({ code: c.code }));
}

export default async function CharacterPage(props: PageProps<"/gallery/[code]">) {
  const { code } = await props.params;
  const character = getCharacter(code);
  if (!character) notFound();

  return (
    <main className="flex-1">
      <section className="mx-auto max-w-5xl px-6 pt-16 pb-4">
        <Link href="/gallery" className="text-sm text-neutral-500 hover:underline">
          ← 갤러리
        </Link>
        <h1 className="mt-4 text-3xl font-bold tracking-tight">{character.label}</h1>
        <p className="mt-2 max-w-2xl text-neutral-600">{character.summary}</p>
      </section>

      <section className="mx-auto max-w-5xl px-6 pb-24">
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3">
          {character.styles.map((s) => (
            <div key={s.code} className="overflow-hidden rounded-xl border border-neutral-200 bg-white">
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
                <p className="text-xs font-mono text-neutral-400">{s.code}</p>
                <p className="text-sm font-semibold">{s.label}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
