import type { Metadata } from "next";
import { LaundryPage } from "@/components/LaundryPage";

export const metadata: Metadata = { title: "Пральня", robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  return <LaundryPage code={(await params).code.toLowerCase()} />;
}
