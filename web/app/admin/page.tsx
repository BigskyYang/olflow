import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import type { MapPoints } from "@/components/ParkMap";
import mapPoints from "@/data/map_points.json";
import { getEventsIndex, getForecast } from "@/lib/data";

export const metadata: Metadata = { title: "OLFLOW Ops", robots: { index: false } };

export default async function AdminPage() {
  const all = await getEventsIndex();
  // Only events that actually have a forecast file.
  const withFc = (await Promise.all(all.map(async (e) => ((await getForecast(e.event_id)) ? e : null)))).filter(
    (e): e is NonNullable<typeof e> => e !== null,
  );
  return (
    <Suspense fallback={<div className="h-screen bg-canvas" />}>
      <AdminDashboard events={withFc} points={mapPoints as MapPoints} />
    </Suspense>
  );
}
