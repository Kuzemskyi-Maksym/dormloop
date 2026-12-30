"use client";
import Link from "next/link";
import { useLang } from "@/lib/i18n";

export function Shell({ children }: { children: React.ReactNode }) {
  const { lang, setLang } = useLang();
  return (
    <div className="mx-auto min-h-dvh max-w-xl px-4 pb-16">
      <header className="flex items-center justify-between py-4">
        <Link href="/" className="flex min-h-11 items-center gap-2.5 font-display text-lg font-semibold">
          <svg viewBox="0 0 32 32" className="size-7" aria-hidden="true">
            <circle cx="16" cy="16" r="13" fill="none" stroke="var(--color-water)" strokeWidth="4" />
            <path d="M7 17q4.500-4 9 0t9 0a9 9 0 0 1-18 0z" fill="var(--color-water)" />
          </svg>
          DormLoop
        </Link>
        <div role="group" aria-label="Мова / Language" className="flex rounded-xl bg-panel p-1">
          {(["uk", "en"] as const).map((l) => (
            <button
              key={l}
              type="button"
              aria-pressed={lang === l}
              onClick={() => setLang(l)}
              className={`min-h-9 min-w-11 rounded-lg px-2 text-sm font-semibold ${lang === l ? "bg-ink text-white" : "text-soft"}`}
            >
              {l === "uk" ? "УКР" : "EN"}
            </button>
          ))}
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}

export function Problem({ title, body }: { title: string; body: string }) {
  const { t } = useLang();
  return (
    <Shell>
      <div className="panel mt-6 p-6">
        <h1 className="text-xl">{title}</h1>
        <p className="mt-2 text-soft">{body}</p>
        <Link href="/" className="btn btn-main mt-5">
          {t("home")}
        </Link>
      </div>
    </Shell>
  );
}
