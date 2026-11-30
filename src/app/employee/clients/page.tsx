import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PeriodTabs } from "@/components/dashboard/period-tabs";
import { TopBarSlot } from "@/components/layout/top-bar-slot";
import { resolveDateRange } from "@/lib/date-range";
import { normalizeClientName } from "@/lib/client-name";
import { formatDurationLV } from "@/lib/utils";
import { Building2, ChevronRight } from "lucide-react";

interface ClientRow {
  key: string;
  name: string;
  /** Link to the client page; only for clients in the firm's list. */
  id?: string;
  minutes: number;
  entries: number;
}

/**
 * The employee's own time per client for the selected period. Only the
 * employee's own entries count, the same as on the client page.
 */
export default async function EmployeeClientsPage({
  searchParams,
}: {
  searchParams?: { period?: string; from?: string; to?: string };
}) {
  const session = await requireUser(["EMPLOYEE"]);
  const range = resolveDateRange(searchParams, { defaultKey: "30d" });

  const employee = await prisma.user.findFirst({
    where: { id: session.userId, organizationId: session.organizationId },
    select: { canSeeAllClients: true },
  });

  const [clients, entries] = await Promise.all([
    prisma.client.findMany({
      where: {
        organizationId: session.organizationId,
        status: "active",
        ...(!employee?.canSeeAllClients
          ? { assignments: { some: { employeeId: session.userId } } }
          : {}),
      },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.invisibleWorkEntry.findMany({
      where: {
        employeeId: session.userId,
        organizationId: session.organizationId,
        deletedAt: null,
        ...(range.start || range.end
          ? { workDate: { ...(range.start ? { gte: range.start } : {}), ...(range.end ? { lt: range.end } : {}) } }
          : {}),
      },
      select: {
        clientId: true,
        clientName: true,
        durationMinutes: true,
        timeLogs: { select: { minutes: true } },
      },
    }),
  ]);

  // Entries match a client by id, or by name when the client was typed in.
  const rows = new Map<string, ClientRow>();
  const byName = new Map<string, string>();
  for (const c of clients) {
    rows.set(c.id, { key: c.id, name: c.name, id: c.id, minutes: 0, entries: 0 });
    byName.set(normalizeClientName(c.name), c.id);
  }
  for (const e of entries) {
    const minutes = e.durationMinutes + e.timeLogs.reduce((s, l) => s + l.minutes, 0);
    let key: string | undefined;
    if (e.clientId && rows.has(e.clientId)) key = e.clientId;
    else if (e.clientName) {
      const norm = normalizeClientName(e.clientName);
      key = byName.get(norm) ?? `name:${norm}`;
      if (!rows.has(key)) rows.set(key, { key, name: e.clientName, minutes: 0, entries: 0 });
    }
    if (!key) continue;
    const row = rows.get(key)!;
    row.minutes += minutes;
    row.entries += 1;
  }

  // With access to every client of the firm the list would be long, so it
  // shows only the clients worked on in the period.
  const list = Array.from(rows.values())
    .filter((r) => r.minutes > 0 || !employee?.canSeeAllClients)
    .sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name, "lv"));
  const totalMinutes = list.reduce((s, r) => s + r.minutes, 0);
  const maxMinutes = Math.max(1, ...list.map((r) => r.minutes));

  // Carry the period over to the client page.
  const query = new URLSearchParams();
  if (searchParams?.period) query.set("period", searchParams.period);
  if (searchParams?.from) query.set("from", searchParams.from);
  if (searchParams?.to) query.set("to", searchParams.to);
  const qs = query.toString() ? `?${query.toString()}` : "";

  return (
    <>
      <TopBarSlot>
        <PeriodTabs current={range.key} apple />
      </TopBarSlot>

      <PageHeader
        title="Mani klienti"
        description={`Cik laika tu esi ierakstījis katram klientam: ${range.label}. Redzami tikai tavi ieraksti.`}
      />

      {list.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-5 w-5" />}
          title="Periodā nav ierakstu ar klientu"
          description="Izvēlies garāku periodu vai norādi klientu, kad pievieno ierakstu."
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="flex items-center justify-between border-b border-border px-5 py-3 text-sm">
            <span className="text-muted-foreground">Kopā periodā</span>
            <span className="font-medium tabular-nums">{formatDurationLV(totalMinutes)}</span>
          </div>
          <ul className="divide-y divide-border">
            {list.map((r) => {
              const body = (
                <>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{r.name}</div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary/50"
                        style={{ width: `${(r.minutes / maxMinutes) * 100}%` }}
                      />
                    </div>
                  </div>
                  <div className="w-24 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                    {r.entries > 0 ? `${r.entries} ${r.entries % 10 === 1 && r.entries % 100 !== 11 ? "ieraksts" : "ieraksti"}` : ""}
                  </div>
                  <div className="w-24 shrink-0 text-right text-sm font-medium tabular-nums">
                    {r.minutes > 0 ? formatDurationLV(r.minutes) : "-"}
                  </div>
                  <ChevronRight className={`h-4 w-4 shrink-0 ${r.id ? "text-muted-foreground" : "invisible"}`} />
                </>
              );
              return (
                <li key={r.key}>
                  {r.id ? (
                    <Link
                      href={`/employee/clients/${r.id}${qs}`}
                      className="flex items-center gap-4 px-5 py-3 transition-colors hover:bg-muted/40"
                    >
                      {body}
                    </Link>
                  ) : (
                    <div className="flex items-center gap-4 px-5 py-3" title="Klients nav uzņēmuma klientu sarakstā">
                      {body}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </>
  );
}
