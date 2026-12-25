import { createContext, createSignal, type ParentProps, useContext } from "solid-js";

export type TempUnit = "F" | "C";

const TEMP_UNIT_STORAGE_KEY = "weather:temp-unit:v1";

export function convertTempFromF(tempF: number | null | undefined, unit: TempUnit): number | null {
  if (tempF === null || tempF === undefined || !Number.isFinite(tempF)) return null;
  if (unit === "C") return ((tempF - 32) * 5) / 9;
  return tempF;
}

export function convertTempDeltaFromF(
  deltaF: number | null | undefined,
  unit: TempUnit
): number | null {
  if (deltaF === null || deltaF === undefined || !Number.isFinite(deltaF)) return null;
  if (unit === "C") return (deltaF * 5) / 9;
  return deltaF;
}

export function formatTemp(
  tempF: number | null | undefined,
  unit: TempUnit,
  includeSymbol = false
): string {
  const v = convertTempFromF(tempF, unit);
  if (v === null) return "—";
  const rounded = Math.round(v);
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  return includeSymbol ? `${normalized}°${unit}` : `${normalized}°`;
}

function readStoredUnit(): TempUnit {
  if (typeof window === "undefined") return "F";
  try {
    const raw = window.localStorage.getItem(TEMP_UNIT_STORAGE_KEY);
    return raw === "C" ? "C" : "F";
  } catch {
    return "F";
  }
}

export interface TempUnitContextValue {
  readonly unit: () => TempUnit;
  readonly setUnit: (next: TempUnit) => void;
  readonly toggleUnit: () => void;
}

const DEFAULT_CONTEXT: TempUnitContextValue = {
  unit: () => "F",
  setUnit: () => undefined,
  toggleUnit: () => undefined,
};

const TempUnitContext = createContext<TempUnitContextValue>(DEFAULT_CONTEXT);

export function TempUnitProvider(props: ParentProps) {
  const [unit, setUnitSignal] = createSignal<TempUnit>(readStoredUnit());

  const setUnit = (next: TempUnit) => {
    setUnitSignal(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(TEMP_UNIT_STORAGE_KEY, next);
      } catch {
        // Ignore restricted storage errors
      }
    }
  };

  const toggleUnit = () => setUnit(unit() === "F" ? "C" : "F");

  return <TempUnitContext value={{ unit, setUnit, toggleUnit }}>{props.children}</TempUnitContext>;
}

export function useTempUnit(): TempUnitContextValue {
  return useContext(TempUnitContext);
}
