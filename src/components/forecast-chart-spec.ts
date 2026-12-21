import type { ChartThemePalette } from "@apadgett/design/tokens";
import { computePrecipRateAxisMax, computeSnowRateAxisMax } from "@/components/charts/chart-bounds";
import type { ChartSeries } from "@/components/charts/chart-types";

export type ForecastChartMetric = "temp" | "precip" | "wind" | "clouds";
export type ForecastChartScope = "day" | "48h" | "10d";
export type PrecipPlotMode = "snow" | "liquid";

export interface ForecastChartDatum {
  readonly tick: string;
  readonly condition: string;
  readonly tempF: number | null;
  readonly feelsLikeF: number | null;
  readonly dewpointF: number | null;
  readonly precipProbPct: number | null;
  readonly precipIn: number | null;
  readonly snowfallIn: number | null;
  readonly windMph: number | null;
  readonly windGustMph: number | null;
  readonly windCompass: string;
  readonly cloudCoverPct: number | null;
  readonly humidityPct: number | null;
}

export interface ForecastChartSpec {
  readonly series: ChartSeries[];
  readonly yUnit: string;
  readonly yMin?: number;
  readonly yMax?: number;
  readonly yRightUnit?: string;
  readonly yRightMin?: number;
  readonly yRightMax?: number;
}

function buildPrecipChartSpec(
  data: readonly ForecastChartDatum[],
  ct: ChartThemePalette,
  precipMode: PrecipPlotMode
): ForecastChartSpec {
  const hasSnow = data.some((d) => (d.snowfallIn ?? 0) > 0);
  const probSeries: ChartSeries = {
    id: "prob",
    label: "Chance",
    color: ct.accent,
    values: data.map((d) => d.precipProbPct),
    kind: "area",
    strokeWidth: 2,
    unit: "%",
  };

  if (hasSnow && precipMode === "snow") {
    const snowValues = data.map((d) => d.snowfallIn);
    return {
      yUnit: "%",
      yMin: 0,
      yMax: 100,
      yRightUnit: '"',
      yRightMin: 0,
      yRightMax: computeSnowRateAxisMax(snowValues),
      series: [
        {
          id: "snow",
          label: "Snow (in/hr)",
          color: ct.teal,
          values: snowValues,
          kind: "bar",
          yAxis: "right",
          fillOpacity: 0.72,
          formatValue: (v, idx) => {
            const liq = data[idx]?.precipIn;
            const rate = `${v.toFixed(1)}"/hr`;
            return liq !== null && liq !== undefined && liq >= 0.005
              ? `${rate} · ${liq.toFixed(2)}" liquid`
              : rate;
          },
        },
        probSeries,
      ],
    };
  }

  const precipValues = data.map((d) => d.precipIn);
  return {
    yUnit: "%",
    yMin: 0,
    yMax: 100,
    yRightUnit: '"',
    yRightMin: 0,
    yRightMax: computePrecipRateAxisMax(precipValues),
    series: [
      probSeries,
      {
        id: "precip",
        label: hasSnow ? "Liquid (in/hr)" : "Rain (in/hr)",
        color: ct.teal,
        values: precipValues,
        kind: "bar",
        yAxis: "right",
        fillOpacity: 0.65,
        formatValue: (v, idx) => {
          const snow = data[idx]?.snowfallIn;
          const rate = `${v.toFixed(2)}"/hr`;
          return hasSnow && snow !== null && snow !== undefined && snow >= 0.05
            ? `${rate} · ${snow.toFixed(1)}" snow`
            : rate;
        },
      },
    ],
  };
}

export function buildForecastChartSpec(
  metric: ForecastChartMetric,
  data: readonly ForecastChartDatum[],
  ct: ChartThemePalette,
  precipMode: PrecipPlotMode = "snow"
): ForecastChartSpec {
  if (metric === "temp") {
    return {
      yUnit: "°",
      series: [
        {
          id: "temp",
          label: "Temp",
          color: ct.amber,
          values: data.map((d) => d.tempF),
          kind: "area",
          strokeWidth: 2.2,
          unit: "°",
        },
        {
          id: "feels",
          label: "Feels like",
          color: ct.accent,
          values: data.map((d) => d.feelsLikeF),
          dashed: true,
          strokeWidth: 1.6,
          unit: "°",
        },
        {
          id: "dew",
          label: "Dew Point",
          color: ct.sage,
          values: data.map((d) => d.dewpointF),
          dashed: true,
          strokeWidth: 1.4,
          unit: "°",
        },
      ],
    };
  }

  if (metric === "precip") {
    return buildPrecipChartSpec(data, ct, precipMode);
  }

  if (metric === "wind") {
    return {
      yUnit: " mph",
      yMin: 0,
      series: [
        {
          id: "wind",
          label: "Wind",
          color: ct.teal,
          values: data.map((d) => d.windMph),
          kind: "area",
          strokeWidth: 2,
          unit: " mph",
          formatValue: (v, idx) => {
            const dir = data[idx]?.windCompass;
            return dir && dir !== "—" ? `${dir} ${Math.round(v)} mph` : `${Math.round(v)} mph`;
          },
        },
        {
          id: "gust",
          label: "Gusts",
          color: ct.amber,
          values: data.map((d) => d.windGustMph),
          dashed: true,
          strokeWidth: 1.7,
          unit: " mph",
        },
      ],
    };
  }

  return {
    yUnit: "%",
    yMin: 0,
    yMax: 100,
    series: [
      {
        id: "clouds",
        label: "Clouds",
        color: ct.muted,
        values: data.map((d) => d.cloudCoverPct),
        kind: "area",
        strokeWidth: 2,
        unit: "%",
      },
      {
        id: "humidity",
        label: "Humidity",
        color: ct.accent,
        values: data.map((d) => d.humidityPct),
        dashed: true,
        strokeWidth: 1.7,
        unit: "%",
      },
    ],
  };
}
