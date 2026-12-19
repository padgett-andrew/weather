export interface ChartSeries {
  readonly id: string;
  readonly label: string;
  readonly color: string;
  readonly values: readonly (number | null)[];
  readonly kind?: "line" | "area" | "bar";
  readonly yAxis?: "left" | "right";
  readonly dashed?: boolean;
  readonly strokeWidth?: number;
  readonly fillOpacity?: number;
  readonly unit?: string;
  readonly formatValue?: (value: number, index: number) => string;
}

export interface ChartBand {
  readonly label: string;
  readonly color: string;
  readonly lower: readonly (number | null)[];
  readonly upper: readonly (number | null)[];
  readonly opacity?: number;
  readonly showInLegend?: boolean;
}

export interface ReferenceLineSpec {
  readonly value: number;
  readonly color: string;
  readonly label?: string;
  readonly includeInBounds?: boolean;
}

export interface VerticalMarkerSpec {
  readonly index: number;
  readonly color: string;
  readonly label?: string;
}

export interface WeatherSvgChartProps {
  readonly labels: readonly string[];
  readonly series: readonly ChartSeries[];
  readonly band?: ChartBand;
  readonly referenceLines?: readonly ReferenceLineSpec[];
  readonly verticalMarkers?: readonly VerticalMarkerSpec[];
  readonly readoutNotes?: readonly (string | null | undefined)[];
  readonly height?: number;
  readonly yUnit?: string;
  readonly yMin?: number;
  readonly yMax?: number;
  readonly yRightUnit?: string;
  readonly yRightMin?: number;
  readonly yRightMax?: number;
  readonly ariaLabel?: string;
}
