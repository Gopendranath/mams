/** Plain option shapes shared by server pages and client components. */

export type BaseOption = {
  id: string;
  code: string;
  name: string;
};

export type TrackingMode = "QUANTITY" | "SERIALIZED";

export type EquipmentOption = {
  id: string;
  name: string;
  category: string;
  trackingMode: TrackingMode;
  unitOfMeasure: string;
};

/** Next.js searchParams value as received by a page. */
export type RawSearchParams = Record<string, string | string[] | undefined>;
