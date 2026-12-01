import type { Metadata } from "next";
import { Suspense } from "react";
import { MobileView } from "@/components/MobileView";

export const metadata: Metadata = { title: "출차 안내" };

export default function MobilePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-canvas" />}>
      <MobileView />
    </Suspense>
  );
}
