"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { isSecondPhone } from "@/lib/client";
import { useLang } from "@/lib/i18n";

export function Tabs({ code, active }: { code: string; active: "laundry" | "things" }) {
  const { t } = useLang();
  const [query, setQuery] = useState("");
  useEffect(() => setQuery(isSecondPhone() ? "?phone=2" : ""), []);
  const cls = (on: boolean) =>
    `flex min-h-11 flex-1 items-center justify-center rounded-xl font-semibold ${on ? "bg-ink text-white" : "text-ink"}`;
  return (
    <nav className="flex gap-1 rounded-2xl bg-panel p-1">
      <Link href={`/l/${code}${query}`} className={cls(active === "laundry")} aria-current={active === "laundry" ? "page" : undefined}>
        {t("tabLaundry")}
      </Link>
      <Link href={`/l/${code}/things${query}`} className={cls(active === "things")} aria-current={active === "things" ? "page" : undefined}>
        {t("tabThings")}
      </Link>
    </nav>
  );
}
