import type { Metadata } from "next";
import { AdminPage } from "@/components/AdminPage";

export const metadata: Metadata = { title: "Керування", robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ dormId: string }> }) {
  return <AdminPage dormId={(await params).dormId} />;
}
