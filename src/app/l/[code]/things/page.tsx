import type { Metadata } from "next";
import { ThingsPage } from "@/components/ThingsPage";

export const metadata: Metadata = { title: "Дошка речей", robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  return <ThingsPage code={(await params).code.toLowerCase()} />;
}
