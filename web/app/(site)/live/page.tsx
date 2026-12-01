import type { Metadata } from "next";
import { LiveView } from "@/components/LiveView";

export const metadata: Metadata = { title: "실시간" };

export default function LivePage() {
  return <LiveView />;
}
