import type { VizCartesianSpec } from "@ui/lib/viz";
import type { OriginChart, UsageOrigin } from "./usage-model";

export function chartOrigins(chart: OriginChart, order: readonly UsageOrigin[]): UsageOrigin[] {
  return order.filter((origin) => chart.buckets.some((bucket) => bucket.values[origin] > 0));
}

export function originChartSpec(
  chart: OriginChart,
  options: {
    title: string;
    order: readonly UsageOrigin[];
    originName(origin: UsageOrigin): string;
    bucketLabel(at: Date): string;
    currency: string;
  },
): VizCartesianSpec {
  const categories = chart.buckets.map((bucket) => options.bucketLabel(bucket.at));
  return {
    type: "bar",
    title: options.title,
    stacked: true,
    categories,
    series: chartOrigins(chart, options.order).map((origin) => ({
      name: options.originName(origin),
      data: chart.buckets.map((bucket, index) => ({
        label: categories[index] ?? "",
        value: bucket.values[origin],
      })),
    })),
    format:
      chart.measure === "cost"
        ? { style: "currency", currency: options.currency }
        : { style: "number", compact: true },
  };
}
