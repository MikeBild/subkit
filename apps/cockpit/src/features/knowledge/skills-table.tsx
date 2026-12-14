import { Link } from "@tanstack/react-router";
import { KindIcon } from "@ui/atoms/kind-icon";
import { StatusDot } from "@ui/atoms/status-dot";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@ui/molecules/table";
import { recordHref } from "@/app/links";
import { SKILL_TONE, type SkillView } from "@/features/knowledge/model/knowledge";
import { humanizeCategory } from "@/features/workflows";
import { useI18n } from "@/lib/i18n-context";
import { useRel } from "./shell";

function Usage({ item }: { item: SkillView }) {
  const { t } = useI18n();
  if (!item.usageDaily?.some((day) => day.count > 0)) {
    return <span className="text-muted-foreground">{t("kn.skills.noUsage")}</span>;
  }
  const counts = new Map(item.usageDaily.map((day) => [day.date, day.count]));
  const today = new Date().toISOString().slice(0, 10);
  const days = Array.from({ length: 14 }, (_, index) => {
    const date = new Date(Date.parse(today) - (13 - index) * 86400000).toISOString().slice(0, 10);
    return { date, count: counts.get(date) ?? 0 };
  });
  const max = Math.max(1, ...days.map((day) => day.count));
  return (
    <span
      className="inline-flex h-6 items-end gap-0.5"
      role="img"
      aria-label={days.map((day) => `${day.date}: ${day.count}`).join(", ")}
    >
      {days.map((day) => (
        <span
          key={day.date}
          data-usage-date={day.date}
          title={`${day.date}: ${day.count}`}
          aria-hidden="true"
          className={day.count ? "w-1.5 rounded-sm bg-primary" : "w-1.5 rounded-sm bg-muted"}
          style={{ height: `${Math.max(2, (day.count / max) * 24)}px` }}
        />
      ))}
    </span>
  );
}

export function SkillsTable({ items }: { items: readonly SkillView[] }) {
  const { t, dateTime } = useI18n();
  const rel = useRel();
  return (
    <section
      className="overflow-x-auto rounded-panel border bg-card"
      aria-label={t("kn.skills.title")}
    >
      <div className="min-w-[760px]">
        <Table aria-label={t("kn.skills.title")} className="table-auto">
          <TableHeader>
            <TableRow>
              {(
                [
                  "kn.skills.col.skill",
                  "kn.col.status",
                  "kn.skills.col.applies",
                  "kn.col.changed",
                  "kn.skills.col.usage",
                  "kn.skills.col.actions",
                ] as const
              ).map((key) => (
                <TableHead scope="col" key={key}>
                  {t(key)}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => (
              <TableRow key={item.id}>
                <TableCell>
                  <div className="flex items-center gap-3">
                    <KindIcon kind="brush" shape="circle" />
                    <div>
                      <Link
                        data-testid="kn-skills-name"
                        to={recordHref("skills", item.id)}
                        className="font-semibold hover:underline"
                      >
                        {item.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {humanizeCategory(item.category, t("catalog.categoryOther"))} · v
                        {item.version}
                      </p>
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <span className="inline-flex items-center gap-1.5">
                    <StatusDot tone={SKILL_TONE[item.status]} />
                    {t(
                      item.status === "draft"
                        ? "kn.skills.status.draft"
                        : item.status === "active"
                          ? "kn.status.active"
                          : "kn.status.off",
                    )}
                  </span>
                </TableCell>
                <TableCell>{t(`kn.skills.binding.${item.binding}`)}</TableCell>
                <TableCell>
                  <time dateTime={item.changed} title={dateTime(item.changed)}>
                    {rel(item.changed)}
                  </time>
                </TableCell>
                <TableCell>
                  <Usage item={item} />
                </TableCell>
                <TableCell>
                  <Link
                    data-testid="kn-skills-open"
                    to={recordHref("skills", item.id)}
                    aria-label={`${t("kn.skills.open")}: ${item.name}`}
                    className="text-primary hover:underline"
                  >
                    {t("kn.skills.open")}
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
