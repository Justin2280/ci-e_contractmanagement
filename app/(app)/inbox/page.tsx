import Link from "next/link";
import { desc } from "drizzle-orm";
import { PageHeader } from "@/components/app/page-header";
import { MailStatusBadge } from "@/components/app/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { db } from "@/lib/db";
import { emailsIn } from "@/lib/db/schema";
import { fmtDate } from "@/lib/format";
import { graphConfigured } from "@/lib/graph/client";
import { SyncButton } from "./sync-button";
import { naamVoorAchter } from "@/lib/rules/tekst";

export const metadata = { title: "Inbox" };

const CLASS_LABEL: Record<string, string> = {
  contract: "Contract",
  verlenging_of_tarievenbrief: "Verlenging / tarieven",
  opzegging: "Opzegging",
  planning_update: "Planning-update",
  indexatie_akkoord: "Indexatie-akkoord",
  inzetafspraak: "Inzetafspraak (contract volgt)",
  klanttevredenheid: "Klanttevredenheid",
  overig: "Overig",
};

/** Afzender op één manier: "Justin de Weert", ook als Outlook "Weert, Justin de" meegeeft (3C-F26). */
const afzender = (m: { vanNaam: string | null; vanEmail: string | null }) => naamVoorAchter(m.vanNaam) ?? m.vanEmail;
const bijlagenTekst = (n: number) => (n === 0 ? null : n === 1 ? "1 bijlage" : `${n} bijlagen`);

export default async function InboxPage() {
  const rows = await db.query.emailsIn.findMany({ orderBy: [desc(emailsIn.ontvangenOp)], with: { bijlagen: true }, limit: 200 });
  const mailbox = process.env.GRAPH_SHARED_MAILBOX ?? "contracten@…";
  return (
    <div>
      <PageHeader
        title="Inbox"
        description={`Mails die zijn doorgestuurd naar ${mailbox}. Contracten worden automatisch uitgelezen en ter beoordeling aangeboden.`}
        actions={<SyncButton configured={graphConfigured()} />}
      />
      {rows.length === 0 ? (
        <p className="rounded-lg border bg-card px-4 py-8 text-center text-sm text-muted-foreground">Nog geen mails ontvangen. Stuur een contract door naar {mailbox}.</p>
      ) : (
        <>
          {/* Telefoon en tablet: één kaartje per mail onder elkaar, zonder zijwaarts scrollen (B-119). */}
          <ul className="divide-y overflow-hidden rounded-lg border bg-card lg:hidden">
            {rows.map((m) => (
              <li key={m.id}>
                <Link href={`/inbox/${m.id}`} className="block space-y-1 px-4 py-3 hover:bg-brand-soft/70">
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0 font-medium break-words">{m.onderwerp ?? "(geen onderwerp)"}</span>
                    <MailStatusBadge status={m.verwerkstatus} />
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {[afzender(m), fmtDate(m.ontvangenOp, "d MMM yyyy HH:mm"), m.classificatie ? (CLASS_LABEL[m.classificatie] ?? m.classificatie) : null, bijlagenTekst(m.bijlagen.length)].filter(Boolean).join(" · ")}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          {/* Breed scherm: tabel; het onderwerp krijgt de ruimte en loopt door op een tweede regel in plaats van af te kappen. */}
          <div className="hidden overflow-hidden rounded-lg border bg-card lg:block">
            <Table className="min-w-[54rem] table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-36">Ontvangen</TableHead>
                  <TableHead className="w-48">Van</TableHead>
                  <TableHead>Onderwerp</TableHead>
                  <TableHead className="w-56">Soort</TableHead>
                  <TableHead className="w-32">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="align-top tabular-nums">{fmtDate(m.ontvangenOp, "d MMM yyyy HH:mm")}</TableCell>
                    <TableCell className="align-top text-sm whitespace-normal break-words" title={m.vanEmail ?? undefined}>
                      {afzender(m) ?? "—"}
                    </TableCell>
                    <TableCell className="align-top whitespace-normal">
                      <Link href={`/inbox/${m.id}`} className="font-medium break-words hover:underline">
                        {m.onderwerp ?? "(geen onderwerp)"}
                      </Link>
                      {m.bijlagen.length ? (
                        <div className="truncate text-xs text-muted-foreground" title={m.bijlagen.map((b) => b.naam).join(", ")}>
                          {bijlagenTekst(m.bijlagen.length)}: {m.bijlagen.map((b) => b.naam).join(", ")}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="align-top text-sm whitespace-normal">{m.classificatie ? (CLASS_LABEL[m.classificatie] ?? m.classificatie) : "—"}</TableCell>
                    <TableCell className="align-top">
                      <MailStatusBadge status={m.verwerkstatus} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
