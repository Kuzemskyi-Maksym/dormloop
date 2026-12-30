"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorText } from "@/components/LaundryPage";
import { Shell } from "@/components/Shell";
import { api, ApiError } from "@/lib/client";
import { useLang } from "@/lib/i18n";

export default function NewDorm() {
  const { t } = useLang();
  const router = useRouter();
  const [failed, setFailed] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <Shell>
      <h1 className="mt-4 text-2xl">{t("newTitle")}</h1>
      <p className="mt-2 text-soft">{t("newIntro")}</p>
      <form
        className="panel mt-6 grid gap-4 p-5"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setPending(true);
          setFailed(null);
          try {
            const { dormId, secret } = await api<{ dormId: string; secret: string }>("/api/dorms", {
              dormName: f.get("dormName"),
              laundryName: f.get("laundryName"),
              washers: Number(f.get("washers")),
              dryers: Number(f.get("dryers")),
            });
            // The secret travels in the fragment, which browsers never send to a server.
            router.push(`/admin/${dormId}#${secret}`);
          } catch (e) {
            setFailed(e instanceof ApiError ? e.message : "server");
            setPending(false);
          }
        }}
      >
        <label className="block">
          <span className="mb-1 block font-semibold">{t("dormName")}</span>
          <input className="field" name="dormName" required maxLength={60} placeholder={t("dormPh")} />
        </label>
        <label className="block">
          <span className="mb-1 block font-semibold">{t("laundryName")}</span>
          <input className="field" name="laundryName" required maxLength={60} placeholder={t("laundryPh")} />
        </label>
        <div className="flex gap-3">
          <label className="flex-1">
            <span className="mb-1 block font-semibold">{t("nWashers")}</span>
            <input className="field" name="washers" type="number" inputMode="numeric" required min={0} max={20} defaultValue={3} />
          </label>
          <label className="flex-1">
            <span className="mb-1 block font-semibold">{t("nDryers")}</span>
            <input className="field" name="dryers" type="number" inputMode="numeric" required min={0} max={20} defaultValue={0} />
          </label>
        </div>
        <button className="btn btn-main w-full" disabled={pending}>
          {t("create")}
        </button>
        <p role="alert" className="font-semibold text-wait empty:hidden">
          {failed && errorText(t, failed)}
        </p>
      </form>
    </Shell>
  );
}
