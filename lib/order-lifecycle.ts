export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export function simulatedStatusForAge(ageMilliseconds: number): OrderStatus {
  if (!Number.isFinite(ageMilliseconds) || ageMilliseconds < 0) {
    throw new RangeError("Order age must be a non-negative number of milliseconds");
  }
  if (ageMilliseconds >= 120_000) return "DELIVERED";
  if (ageMilliseconds >= 60_000) return "OUT_FOR_DELIVERY";
  if (ageMilliseconds >= 30_000) return "PREPARING";
  if (ageMilliseconds >= 15_000) return "ACCEPTED";
  return "PLACED";
}
