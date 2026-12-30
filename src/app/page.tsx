"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Porthole } from "@/components/Porthole";
import { Shell } from "@/components/Shell";
import { store } from "@/lib/client";
import { useLang } from "@/lib/i18n";

export default function Home() {
  const { t } = useLang();
  const router = useRouter();
  const [last, setLast] = useState<string | null>(null);
  const [code, setCode] = useState("");
  useEffect(() => setLast(store.get("dormloop.last")), []);

  return (
    <Shell>
      <div className="mt-6 flex justify-between gap-2" aria-hidden="true">
        <Porthole status="busy" left={23} progress={0.4} unit={t("minLeft")} />
        <Porthole status="done" left={0} progress={1} unit="" />
        <Porthole status="free" left={0} progress={0} unit="" />
      </div>
      <h1 className="mt-8 text-[1.75rem] sm:text-4xl">{t("tagline")}</h1>
      <p className="mt-4 text-lg text-soft">{t("intro")}</p>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        {last && (
          <Link href={`/l/${last}`} className="btn btn-main text-lg">
            {t("yourLaundry")}
          </Link>
        )}
        <Link href="/l/demo" className={`btn text-lg ${last ? "btn-line" : "btn-main"}`}>
          {t("tryDemo")}
        </Link>
        <Link href="/new" className="btn btn-line text-lg">
          {t("createDorm")}
        </Link>
      </div>

      <ol className="panel mt-10 divide-y-2 divide-enamel">
        {([["step1t", "step1"], ["step2t", "step2"], ["step3t", "step3"]] as const).map(([h, b]) => (
          <li key={h} className="p-5">
            <h2 className="text-base">{t(h)}</h2>
            <p className="mt-1 text-soft">{t(b)}</p>
          </li>
        ))}
      </ol>

      <form
        className="mt-8"
        onSubmit={(e) => {
          e.preventDefault();
          router.push(`/l/${encodeURIComponent(code.trim().toLowerCase())}`);
        }}
      >
        <label htmlFor="code" className="mb-1 block font-semibold">
          {t("haveCode")}
        </label>
        <div className="flex gap-3">
          <input id="code" className="field" required maxLength={12} autoComplete="off" autoCapitalize="none" value={code} onChange={(e) => setCode(e.target.value)} />
          <button className="btn btn-line">{t("open")}</button>
        </div>
      </form>
      <p className="mt-10 text-sm text-soft">{t("privacy")}</p>
    </Shell>
  );
}
