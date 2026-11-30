import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/layout/page-header";
import { EntryCard } from "@/components/entries/entry-card";
import { EntriesFilter } from "@/components/entries/entries-filter";
import { Pagination } from "@/components/entries/pagination";
import { categoriesForUser } from "@/lib/smart-log-server";
import { EmployeeEntryActions } from "@/components/entries/employee-entry-actions";
import { AddTimeButton } from "@/components/entries/add-time-button";
import { EditEntryButton } from "@/components/entries/edit-entry-button";
import { DeleteEntryButton } from "@/components/entries/delete-entry-button";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { SMART_LOG_CATEGORIES } from "@/lib/smart-log";
import { normalizeClientName } from "@/lib/client-name";
import { Download, Copy } from "lucide-react";
import {
  buildEntryWhere,
  buildExportHref,
  hasActiveFilters,
  parsePage,
  PAGE_SIZE,
  type EntrySearchParams,
} from "@/lib/entry-filter";

export default async function EmployeeHistoryPage({
  searchParams,
}: {
  searchParams: EntrySearchParams & { page?: string };
}) {
  const session = await requireUser(["EMPLOYEE"]);
  const categories = await categoriesForUser(session.userId);
  // Scope goes LAST. Spread the other way round, a URL filter such as
  // ?employee=<other id> overwrites employeeId and exposes someone else's
  // entries — there is no organizationId in this query to fall back on.
  const where = {
    ...buildEntryWhere(searchParams),
    organizationId: session.organizationId,
    employeeId: session.userId,
  };

  const [total, user, clientSource] = await Promise.all([
    prisma.invisibleWorkEntry.count({ where }),
    prisma.user.findUnique({
      where: { id: session.userId },
      include: { workRole: { include: { duties: true } } },
    }),
    prisma.invisibleWorkEntry.findMany({
      where: { employeeId: session.userId, deletedAt: null },
      select: { clientId: true, clientName: true, client: { select: { name: true } } },
    }),
  ]);

  const editableClients = await prisma.client.findMany({
    where: {
      organizationId: session.organizationId,
      status: "active",
      ...(user?.canSeeAllClients
        ? {}
        : { assignments: { some: { employeeId: session.userId } } }),
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });

  // Client filter: the employee's own clients, plus any client found in their
  // entries (e.g. one typed in by name), so the filter is there from day one.
  const clientOptionMap = new Map<string, string>();
  for (const c of editableClients) clientOptionMap.set(`id:${c.id}`, c.name);
  for (const e of clientSource) {
    if (e.clientId) {
      if (!clientOptionMap.has(`id:${e.clientId}`)) {
        clientOptionMap.set(`id:${e.clientId}`, e.client?.name ?? e.clientName ?? e.clientId);
      }
    } else if (e.clientName) {
      clientOptionMap.set(`name:${e.clientName}`, e.clientName);
    }
  }
  const clientOptions = Array.from(clientOptionMap.entries())
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "lv"));

  // An entry with a client typed in by name still links to the client's page
  // when the name matches one of the employee's clients.
  const clientIdByName = new Map(editableClients.map((c) => [normalizeClientName(c.name), c.id]));
  const clientIdFor = (e: { clientId: string | null; clientName: string | null }) =>
    e.clientId ?? (e.clientName ? clientIdByName.get(normalizeClientName(e.clientName)) : undefined);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(parsePage(searchParams.page), totalPages);

  const entries = await prisma.invisibleWorkEntry.findMany({
    where,
    orderBy: { createdAt: "desc" },
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    select: {
      id: true, title: true, category: true, description: true,
      clientName: true, clientId: true,
      client: { select: { name: true } },
      workDate: true, createdAt: true, durationMinutes: true, status: true,
      managerComment: true, isOutsideRole: true,
      helpedColleague: true,
      helpedUser: { select: { name: true } },
      timeLogs: { select: { minutes: true } },
    },
  });

  const duties = user?.workRole?.duties.map((d: { text: string }) => d.text) ?? [];
  const filtered = hasActiveFilters(searchParams);

  return (
    <>
      <PageHeader
        title="Mana vēsture"
        description="Visi jūsu iesniegtie darba ieraksti un to statuss."
        actions={
          <Button asChild variant="outline">
            <a href={buildExportHref(searchParams)}>
              <Download className="h-4 w-4" /> Eksportēt CSV
            </a>
          </Button>
        }
      />

      {entries.length > 0 || filtered ? (
        <EntriesFilter categories={SMART_LOG_CATEGORIES.map((c) => c.label)} clients={clientOptions} />
      ) : null}

      {entries.length === 0 ? (
        filtered ? (
          <EmptyState
            title="Nav atrasts neviens ieraksts"
            description="Mēģiniet mainīt vai notīrīt filtrus."
          />
        ) : (
          <EmptyState
            title="Vēl nav iesniegtu ierakstu"
            description="Iesāciet, izveidojot pirmo ierakstu."
            action={
              <Button asChild>
                <Link href="/employee/new-entry">Iesniegt pirmo ierakstu</Link>
              </Button>
            }
          />
        )
      ) : (
        <div className="grid gap-4">
          {entries.map((e) => {
            const totalMinutes = e.durationMinutes + e.timeLogs.reduce((s, l) => s + l.minutes, 0);
            return (
              <EntryCard
                key={e.id}
                title={e.title}
                category={e.category}
                description={e.description}
                clientName={e.clientName ?? e.client?.name ?? undefined}
                clientHref={(() => {
                  const id = clientIdFor(e);
                  return id ? `/employee/clients/${id}` : undefined;
                })()}
                workDate={e.workDate}
                createdAt={e.createdAt}
                durationMinutes={totalMinutes}
                status={e.status}
                managerComment={e.managerComment}
                helpedColleague={e.helpedColleague}
                helpedName={e.helpedUser?.name}
                footer={
                  <div className="flex flex-wrap items-center gap-2">
                    {e.status === "PENDING" || e.status === "RETURNED" ? (
                      <EmployeeEntryActions
                        entryId={e.id}
                        title={e.title}
                        category={e.category}
                        description={e.description}
                        workDate={e.workDate.toISOString().slice(0, 10)}
                        durationMinutes={e.durationMinutes}
                        clients={editableClients}
                        clientId={e.clientId}
                        clientName={e.clientName}
                        categories={categories}
                      />
                    ) : e.status === "APPROVED" ? (
                      <>
                        <AddTimeButton entryId={e.id} />
                        <EditEntryButton
                          entryId={e.id}
                          title={e.title}
                          category={e.category}
                          description={e.description}
                          workDate={e.workDate.toISOString().slice(0, 10)}
                          durationMinutes={e.durationMinutes}
                          clients={editableClients}
                          clientId={e.clientId}
                          clientName={e.clientName}
                          categories={categories}
                        />
                        <DeleteEntryButton entryId={e.id} />
                      </>
                    ) : null}
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/employee/new-entry?copyFrom=${e.id}`}>
                        <Copy className="h-3.5 w-3.5" />
                        Kopēt
                      </Link>
                    </Button>
                  </div>
                }
              />
            );
          })}
        </div>
      )}

      <Pagination page={page} totalPages={totalPages} />
    </>
  );
}
