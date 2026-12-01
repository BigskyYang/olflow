import type { Metadata } from "next";
import { Suspense } from "react";
import { SignageScreen } from "@/components/signage/SignageScreen";

export const metadata: Metadata = { title: "현장 사이니지", robots: { index: false } };

export default function SignagePage() {
  return (
    <Suspense fallback={<div className="fixed inset-0" style={{ background: "#0F1B2D" }} />}>
      <SignageScreen />
    </Suspense>
  );
}
