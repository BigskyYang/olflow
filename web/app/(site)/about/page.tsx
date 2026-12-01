import type { Metadata } from "next";
import { AboutView } from "@/components/AboutView";
import { getMetrics } from "@/lib/data";

export const metadata: Metadata = { title: "데이터·근거" };

export default async function AboutPage() {
  const metrics = await getMetrics();
  return <AboutView metrics={metrics} />;
}
