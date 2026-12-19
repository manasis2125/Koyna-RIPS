"use client";

import { parseVolumeUnit, type VolumeUnit } from "@/lib/format";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

interface UnitCtx {
  unit: VolumeUnit;
  setUnit: (next: VolumeUnit) => void;
}

const UnitContext = createContext<UnitCtx>({ unit: "MCM", setUnit: () => {} });

export function UnitProvider({ children }: { children: ReactNode }) {
  const [unit, setUnitState] = useState<VolumeUnit>("MCM");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setUnitState(parseVolumeUnit(params.get("unit") ?? undefined));
  }, []);

  const setUnit = useCallback((next: VolumeUnit) => {
    setUnitState(next);
    try {
      const url = new URL(window.location.href);
      if (next === "MCM") url.searchParams.delete("unit");
      else url.searchParams.set("unit", next);
      window.history.replaceState(null, "", url.toString());
    } catch {
      // ignore
    }
  }, []);

  return <UnitContext.Provider value={{ unit, setUnit }}>{children}</UnitContext.Provider>;
}

export function useVolumeUnit() {
  return useContext(UnitContext);
}
