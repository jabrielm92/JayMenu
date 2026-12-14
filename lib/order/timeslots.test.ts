import { describe, expect, it } from "vitest";
import { slotActive, visibleNow, type TimeSlot } from "./timeslots";

const breakfast: TimeSlot = { id: "b", name: "Breakfast", days: [1, 2, 3, 4, 5], start: "06:00", end: "11:00" };
const late: TimeSlot = { id: "l", name: "Late night", days: [5, 6], start: "22:00", end: "02:00" };
const at = (day: number, hh: number, mm = 0) => new Date(2026, 11, 13 + day, hh, mm); // Dec 13 2026 is a Sunday

describe("time slots", () => {
  it("weekday morning window", () => {
    expect(slotActive(breakfast, at(1, 6))).toBe(true);
    expect(slotActive(breakfast, at(1, 10, 59))).toBe(true);
    expect(slotActive(breakfast, at(1, 11))).toBe(false);
    expect(slotActive(breakfast, at(0, 8))).toBe(false); // Sunday
  });
  it("overnight window belongs to the day it starts", () => {
    expect(slotActive(late, at(5, 23))).toBe(true); // Fri 23:00
    expect(slotActive(late, at(6, 1))).toBe(true); // Sat 01:00 (Friday's slot)
    expect(slotActive(late, at(0, 1))).toBe(true); // Sun 01:00 (Saturday's slot)
    expect(slotActive(late, at(1, 1))).toBe(false); // Mon 01:00 (no Sunday slot)
  });
  it("no slots = always; any active slot = visible", () => {
    expect(visibleNow([], [breakfast], at(0, 3))).toBe(true);
    expect(visibleNow(["b"], [breakfast], at(0, 3))).toBe(false);
    expect(visibleNow(["b", "l"], [breakfast, late], at(6, 1))).toBe(true);
    expect(visibleNow(["gone"], [breakfast], at(0, 3))).toBe(true);
  });
});
