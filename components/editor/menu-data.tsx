"use client";

/** Gives deep components (copy dialogs) the store's categories → items and modifier groups without prop drilling. */
import { createContext, useContext } from "react";
import type { ResolvedCategory, TemplateSummary } from "@/lib/menu/resolve";
import type { TimeSlot } from "@/lib/order/timeslots";

type MenuData = { categories: ResolvedCategory[]; templates: TemplateSummary[]; timeSlots?: TimeSlot[] };
const MenuDataContext = createContext<MenuData>({ categories: [], templates: [] });

export function MenuDataProvider({ categories, templates, timeSlots, children }: MenuData & { children: React.ReactNode }) {
  return <MenuDataContext.Provider value={{ categories, templates, timeSlots }}>{children}</MenuDataContext.Provider>;
}

export const useMenuTimeSlots = () => useContext(MenuDataContext).timeSlots ?? [];

export const useMenuCategories = () => useContext(MenuDataContext).categories;
export const useMenuTemplates = () => useContext(MenuDataContext).templates;
