import parkSpots from "@/data/park_spots.json";
import { inSeason } from "./format";
import { walkMinutes } from "./geo";
import { inBloom, spotOpen } from "./olflow";
import type { ParkSpot } from "./types";

const SPOTS = parkSpots as ParkSpot[];

/** Places that can be visited at `now` (FAQ hours, lawn season), nearest first; roses ranked
 *  last outside the bloom months. */
export function availableSpots(now: Date, dateIso: string, origin: { lat: number; lng: number } | null): ParkSpot[] {
  const open = SPOTS.filter((s) => spotOpen(s, now, dateIso, inSeason));
  const bloom = inBloom(now);
  const score = (s: ParkSpot) => (origin ? walkMinutes(origin, s) : 0) + (s.id === "rose" && !bloom ? 100 : 0);
  return [...open].sort((a, b) => score(a) - score(b));
}

export function closedSpots(now: Date, dateIso: string): ParkSpot[] {
  return SPOTS.filter((s) => !spotOpen(s, now, dateIso, inSeason));
}
