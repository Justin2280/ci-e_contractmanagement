import Link from "next/link";
import { and, asc, eq, gte, inArray, lte, notInArray } from "drizzle-orm";
import { inzetFase } from "@/lib/inzetten/fase";
import { zonderEindbesluit } from "@/lib/inzetten/fase-sql";
import { addDays, parseISO } from "date-fns";
import { PageHeader } from "@/components/app/page-header";
import { InzetFaseBadge } from "@/components/app/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { db } from "@/lib/db";
import { acties, inzetten } from "@/lib/db/schema";
import { fmtDateShort, todayIso, toIsoDate } from "@/lib/format";
import { ACTIE_SOORT_LABELS } from "@/lib/labels";
import { LOOPT_AF_DAGEN, tellingen } from "@/lib/acties/tellingen";
import { OPEN_STATUSSEN, TEVREDENHEID_SOORTEN } from "@/lib/acties/groepen";
import { tevredenheidOnderwerp, tevredenheidOntvanger } from "@/lib/acties/weergave";
import { cn } from "@/lib/utils";

/** Zoveel regels per blok; de rest staat op de pagina erachter (het Dashboard is een startpunt, 3D-D5). */
const KORT = 6;

/** Eén regel in een blok: loopt tot de rand van de kaart, met een dunne lijn ertussen. */
const REGEL = "px-4 py-2.5 text-sm transition-colors outline-none hover:bg-brand-soft/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

export default async function DashboardPage() {
  const today = todayIso();
  const horizon = toIsoDate(addDays(parseISO(today), LOOPT_AF_DAGEN));

  const [t, openActies, tevredenheid, verlopend] = await Promise.all([
    tellingen(today),
    db.query.acties.findMany({
      where: and(inArray(acties.status, [...OPEN_STATUSSEN]), notInArray(acties.soort, [...TEVREDENHEID_SOORTEN])),
      with: { inzet: { with: { medewerker: true, klant: true } }, toegewezen: true },
      orderBy: [asc(acties.vervaldatum)],
      limit: KORT,
    }),
    db.query.acties.findMany({
      where: and(inArray(acties.status, [...OPEN_STATUSSEN]), inArray(acties.soort, [...TEVREDENHEID_SOORTEN])),
      with: { inzet: { with: { medewerker: true, klant: true } }, klant: true, enquetes: true },
      orderBy: [asc(acties.vervaldatum)],
      limit: KORT,
    }),
    db.query.inzetten.findMany({
      where: and(zonderEindbesluit(), eq(inzetten.einddatumType, "vast"), gte(inzetten.einddatum, today), lte(inzetten.einddatum, horizon)),
      with: { medewerker: true, klant: true, project: true },
      orderBy: [asc(inzetten.einddatum)],
      limit: KORT,
    }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" description={`Stand van zaken op ${fmtDateShort(today)}`} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Stat
          label="Open acties"
          value={t.openActies}
          sub={[t.overTijd ? `${t.overTijd} over tijd` : null, t.zonderReactie ? `${t.zonderReactie} zonder reactie` : null].filter(Boolean).join(" · ") || undefined}
          waarschuwing={t.overTijd > 0}
          href="/acties"
        />
        <Stat label="Mails te beoordelen" value={t.mailsTeBeoordelen} href="/inbox" />
        {/* A2: alleen wat vandaag echt loopt; een verstreken einde zonder besluit staat er apart onder. */}
        <Stat
          label="Lopende inzetten"
          value={t.lopendeInzetten}
          href="/inzetten?status=loopt"
          sub={t.eindeVerstreken ? `${t.eindeVerstreken} einde verstreken` : undefined}
          subHref="/inzetten?status=einde_verstreken"
          waarschuwing={t.eindeVerstreken > 0}
        />
        <Stat label={`Loopt af binnen ${LOOPT_AF_DAGEN} dagen`} value={t.looptAf90} href="/inzetten?sort=einde&dir=asc" />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-3">
        <Blok titel="Acties" aantal={t.openActies} meer={{ href: "/acties", tekst: `Alle ${t.openActies} acties` }} toonMeer={t.openActies > openActies.length}>
          {openActies.length === 0 ? <Leeg>Geen open acties.</Leeg> : null}
          {openActies.map((a) => {
            const late = Boolean(a.vervaldatum && a.vervaldatum < today);
            return (
              <Link
                key={a.id}
                href={`/acties?focus=${a.id}#${a.id}`}
                className={cn(REGEL, "block", late && "bg-red-50/60")}
              >
                <div className="truncate font-medium">{a.inzet ? `${a.inzet.medewerker.naam} · ${a.inzet.klant?.naam ?? "?"}` : a.titel}</div>
                <div className="text-xs text-muted-foreground">
                  {ACTIE_SOORT_LABELS[a.soort] ?? a.soort} · {a.vervaldatum ? `uiterlijk ${fmtDateShort(a.vervaldatum)}` : "geen datum"}
                  {late ? <span className="font-medium whitespace-nowrap text-red-700"> · over tijd</span> : null}
                  {a.toegewezen ? ` · ${a.toegewezen.naam ?? a.toegewezen.email}` : ""}
                </div>
              </Link>
            );
          })}
        </Blok>

        <Blok
          titel="Klanttevredenheid"
          aantal={t.tevredenheid}
          meer={{ href: "/tevredenheid", tekst: "Naar Klanttevredenheid" }}
          toonMeer
          extra={t.tevredenheid > tevredenheid.length ? { href: "/acties#klanttevredenheid", tekst: `Alle ${t.tevredenheid} uitnodigingen` } : undefined}
        >
          {tevredenheid.length === 0 ? <Leeg>Geen uitnodigingen om te versturen.</Leeg> : null}
          {tevredenheid.map((a) => {
            const ontvanger = tevredenheidOntvanger(a);
            return (
              <Link key={a.id} href={`/acties/${a.id}/mail`} className={cn(REGEL, "block", a.vervaldatum && a.vervaldatum < today && "bg-red-50/60")}>
                <div className="truncate font-medium">{tevredenheidOnderwerp(a)}</div>
                <div className="text-xs text-muted-foreground">
                  {ontvanger ? `aan ${ontvanger}` : <span className="text-amber-800">ontvanger nog onbekend</span>} · {a.vervaldatum ? fmtDateShort(a.vervaldatum) : "geen datum"}
                  {a.vervaldatum && a.vervaldatum < today ? <span className="font-medium whitespace-nowrap text-red-700"> · over tijd</span> : null}
                </div>
              </Link>
            );
          })}
        </Blok>

        <Blok
          titel="Loopt binnenkort af"
          aantal={t.looptAf90}
          meer={{ href: "/inzetten?sort=einde&dir=asc", tekst: `Alle ${t.looptAf90} op einddatum` }}
          toonMeer={t.looptAf90 > verlopend.length}
        >
          {verlopend.length === 0 ? <Leeg>Niets binnen {LOOPT_AF_DAGEN} dagen.</Leeg> : null}
          {verlopend.map((i) => (
            <Link key={i.id} href={`/inzetten/${i.id}`} className={cn(REGEL, "flex items-center justify-between gap-3")}>
              <div className="min-w-0">
                <div className="truncate font-medium">
                  {i.medewerker.naam} · {i.klant?.naam ?? "?"}
                </div>
                <div className="text-xs text-muted-foreground">
                  {i.project?.naam ? `${i.project.naam} · ` : ""}einde {fmtDateShort(i.einddatum)}
                </div>
              </div>
              <InzetFaseBadge fase={inzetFase(i, today)} />
            </Link>
          ))}
        </Blok>
      </div>
    </div>
  );
}

function Blok({
  titel,
  aantal,
  meer,
  toonMeer,
  extra,
  children,
}: {
  titel: string;
  aantal: number;
  meer: { href: string; tekst: string };
  toonMeer: boolean;
  extra?: { href: string; tekst: string };
  children: React.ReactNode;
}) {
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="border-b py-3 [.border-b]:pb-3">
        <CardTitle className="flex items-baseline gap-2">
          {titel}
          <span className="font-sans text-sm font-normal text-muted-foreground">{aantal}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="px-0">
        <div className="divide-y">{children}</div>
        {extra || toonMeer ? (
          <div className="flex flex-wrap gap-x-6 gap-y-1 border-t px-4 py-3 text-sm font-medium">
            {extra ? (
              <Link href={extra.href} className="underline-offset-4 hover:underline">
                {extra.tekst} →
              </Link>
            ) : null}
            {toonMeer ? (
              <Link href={meer.href} className="underline-offset-4 hover:underline">
                {meer.tekst} →
              </Link>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function Leeg({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-3 text-sm text-muted-foreground">{children}</p>;
}

function Stat({ label, value, sub, href, subHref, waarschuwing }: { label: string; value: number; sub?: string; href: string; subHref?: string; waarschuwing?: boolean }) {
  // Een eigen link voor de regel eronder (bv. "2 einde verstreken" naar dat filter): dan is de tegel geen link-in-link.
  if (sub && subHref) {
    return (
      <Card className="h-full transition-colors hover:bg-brand-soft/70">
        <CardContent>
          <Link href={href} className="block rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            <div className="text-sm text-muted-foreground">{label}</div>
            <div className="mt-1 font-heading text-3xl font-semibold">{value}</div>
          </Link>
          <Link href={subHref} className={cn("mt-1 inline-block text-xs underline-offset-4 hover:underline", waarschuwing ? "font-medium text-red-700" : "text-muted-foreground")}>
            {sub}
          </Link>
        </CardContent>
      </Card>
    );
  }
  return (
    <Link href={href} className="rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
      <Card className="h-full transition-colors hover:bg-brand-soft/70">
        <CardContent>
          <div className="text-sm text-muted-foreground">{label}</div>
          <div className="mt-1 font-heading text-3xl font-semibold">{value}</div>
          {sub ? <div className={cn("mt-1 text-xs", waarschuwing ? "font-medium text-red-700" : "text-muted-foreground")}>{sub}</div> : null}
        </CardContent>
      </Card>
    </Link>
  );
}
