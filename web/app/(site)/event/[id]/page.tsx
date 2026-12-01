import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EventDetail } from "@/components/EventDetail";
import type { MapPoints } from "@/components/ParkMap";
import mapPoints from "@/data/map_points.json";
import parkSpots from "@/data/park_spots.json";
import { getEventsIndex, getForecast } from "@/lib/data";
import type { ParkSpot } from "@/lib/types";

export async function generateStaticParams() {
  const events = await getEventsIndex();
  // Cache Components requires at least one param; fall back to a placeholder id.
  return events.length ? events.map((e) => ({ id: e.event_id })) : [{ id: "00000000-0000-NONE" }];
}

export async function generateMetadata({ params }: PageProps<"/event/[id]">): Promise<Metadata> {
  const { id } = await params;
  const fc = await getForecast(id);
  return { title: fc?.title ?? id };
}

async function EventContent({ params }: Pick<PageProps<"/event/[id]">, "params">) {
  const { id } = await params;
  const fc = await getForecast(id);
  if (!fc) notFound();
  return <EventDetail fc={fc} spots={parkSpots as ParkSpot[]} points={mapPoints as MapPoints} />;
}

export default function EventPage({ params }: PageProps<"/event/[id]">) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-slate-100" aria-busy="true" />}>
      <EventContent params={params} />
    </Suspense>
  );
}
