/** When things show on the order screen. Pure. */

export type TimeSlot = { id: string; name: string; days: number[]; start: string; end: string };

export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** Is the slot on at `now` (device local time)? A slot that ends earlier than it starts runs past midnight. */
export function slotActive(slot: TimeSlot, now: Date): boolean {
  const t = now.getHours() * 60 + now.getMinutes();
  const start = minutes(slot.start);
  const end = minutes(slot.end);
  const day = now.getDay();
  if (start === end) return slot.days.includes(day); // all day
  if (start < end) return slot.days.includes(day) && t >= start && t < end;
  // Overnight: the part after midnight belongs to the previous day's slot.
  return (slot.days.includes(day) && t >= start) || (slot.days.includes((day + 6) % 7) && t < end);
}

/** Visible when it has no slots, or any of its slots is on. Unknown slot ids are ignored. */
export function visibleNow(timeSlotIds: string[] | undefined, slots: TimeSlot[], now: Date): boolean {
  if (!timeSlotIds?.length) return true;
  const known = slots.filter((s) => timeSlotIds.includes(s.id));
  if (!known.length) return true;
  return known.some((s) => slotActive(s, now));
}

export function describeSlot(s: TimeSlot) {
  const days = s.days.length === 7 ? "Every day" : [...s.days].sort().map((d) => DAY_NAMES[d]).join(", ");
  return `${days} · ${s.start === s.end ? "all day" : `${s.start}–${s.end}`}`;
}
