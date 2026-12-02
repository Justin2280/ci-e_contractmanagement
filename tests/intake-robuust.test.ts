import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

/**
 * Testronde november 2026, blok 4: intake (B-067, B-074, B-075, B-076, B-085). Graph, opslag en het
 * taalmodel zijn nagebootst.
 */
process.env.DATABASE_URL = "pglite://memory";
process.env.GRAPH_SHARED_MAILBOX = "contracten@ci-engineers.com";

type Bijlage = { "@odata.type": string; id: string; name: string; size: number; contentType?: string; buf: Buffer };
const msgs: Record<string, unknown> = {};
const atts: Record<string, Bijlage[]> = {};
const failDownload = new Set<string>();
const deltaAanroepen: Array<{ deltaLink?: string | null; since?: Date }> = [];
let delta: unknown = { created: [], deltaLink: "D1" };
vi.mock("@/lib/graph/mail", () => ({
  getMessage: async (id: string) => msgs[id],
  listAttachments: async (id: string) => atts[id] ?? [],
  downloadAttachment: async (mid: string, aid: string) => {
    if (failDownload.has(aid)) throw new Error("Graph 503 tijdelijk");
    return { buffer: atts[mid].find((a) => a.id === aid)!.buf, contentType: null };
  },
  inboxDelta: async (opts: { deltaLink?: string | null; since?: Date }) => {
    deltaAanroepen.push(opts);
    return typeof delta === "function" ? (delta as (o: typeof opts) => unknown)(opts) : delta;
  },
}));
vi.mock("@/lib/storage/blob", () => ({ storeFile: async (pathname: string) => ({ pathname, url: null }) }));
vi.mock("@/lib/llm/pipeline", () => ({ classifyAndExtract: async () => ({ classificatie: "contract", toelichting: "t", extractie: { x: 1 } }) }));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const S = await import("@/lib/db/schema");
const { syncInbox } = await import("@/lib/intake/sync");
const { ingestAttachments } = await import("@/lib/intake/ingest");
const { markDuplicateMails } = await import("@/lib/intake/dedupe");
const { bijlageMeldingen } = await import("@/lib/intake/bijlage-melding");
const { GraphError } = await import("@/lib/graph/client");

function bericht(id: string) {
  return { id, internetMessageId: `<${id}@x>`, subject: id, receivedDateTime: "2026-11-10T08:00:00Z", hasAttachments: true, from: { emailAddress: { address: "a@b.nl" } }, body: { contentType: "text", content: `body ${id}` } };
}
const pdf = Buffer.from("%PDF-1.4\n%%EOF\n");
function eml(subject: string, body: string) {
  return Buffer.from(
    [
      "From: X <x@y.nl>",
      `Subject: ${subject}`,
      'Content-Type: multipart/mixed; boundary="b"',
      "",
      "--b",
      "Content-Type: text/plain",
      "",
      body,
      "--b",
      'Content-Type: application/pdf; name="c.pdf"',
      'Content-Disposition: attachment; filename="c.pdf"',
      "Content-Transfer-Encoding: base64",
      "",
      pdf.toString("base64"),
      "--b--",
      "",
    ].join("\r\n"),
  );
}
const status = async (graphId: string) => (await db.query.emailsIn.findFirst({ where: eq(S.emailsIn.graphMessageId, graphId), with: { bijlagen: true } }))!;

describe("blok 4: intake", () => {
  beforeAll(async () => {
    await runMigrations(db);
  });

  it("B-067: een mislukte bijlage-download breekt de sync niet af; die mail staat op fout, de rest wordt verwerkt", async () => {
    msgs.M0 = bericht("M0");
    atts.M0 = [{ "@odata.type": "#microsoft.graph.fileAttachment", id: "A0", name: "contract0.pdf", size: 10, buf: pdf }];
    msgs.M1 = bericht("M1");
    atts.M1 = [{ "@odata.type": "#microsoft.graph.fileAttachment", id: "A1", name: "contract1.pdf", size: 10, buf: pdf }];
    msgs.M2 = bericht("M2");
    atts.M2 = [];
    failDownload.add("A1");
    delta = { created: [{ id: "M0" }, { id: "M1" }, { id: "M2" }], deltaLink: "D1" };
    const r = await syncInbox();
    failDownload.clear();
    expect(r.nieuw).toBe(3);
    expect((await status("M0")).verwerkstatus).toBe("te_beoordelen");
    expect((await status("M2")).verwerkstatus).toBe("te_beoordelen");
    const m1 = await status("M1");
    expect(m1.verwerkstatus).toBe("fout");
    expect(m1.fout).toMatch(/Bijlage\(n\) konden niet worden opgehaald.*Opnieuw verwerken/);
    expect((await db.query.deltaLinks.findMany()).map((d) => d.deltaLink)).toEqual(["D1"]);
  });

  it("B-074: opnieuw ophalen behoudt de tekst van eerder uitgepakte ingesloten berichten", async () => {
    atts.N = [
      { "@odata.type": "#microsoft.graph.fileAttachment", id: "E1", name: "eerste.eml", contentType: "message/rfc822", size: 100, buf: eml("Opdracht Jansen", "TEKST-EERSTE: tarief 95 euro") },
      { "@odata.type": "#microsoft.graph.fileAttachment", id: "E2", name: "tweede.eml", contentType: "message/rfc822", size: 100, buf: eml("Verlenging Jansen", "TEKST-TWEEDE: tot 2027") },
    ];
    failDownload.add("E2");
    const [row] = await db.insert(S.emailsIn).values({ graphMessageId: "N", bodyText: "Zie bijlagen." }).returning();
    await ingestAttachments(row.id, "N", row.bodyText);
    let r = (await db.query.emailsIn.findFirst({ where: eq(S.emailsIn.id, row.id) }))!;
    expect(r.bodyText).toContain("TEKST-EERSTE");
    failDownload.clear();
    await ingestAttachments(row.id, "N", r.bodyText); // = "Opnieuw verwerken"
    r = (await db.query.emailsIn.findFirst({ where: eq(S.emailsIn.id, row.id) }))!;
    expect(r.bodyText).toContain("TEKST-EERSTE");
    expect(r.bodyText).toContain("TEKST-TWEEDE");
    expect(r.bodyText!.startsWith("Zie bijlagen.")).toBe(true);
    // Lukt het uitpakken van één bericht nu niet, dan blijft zijn eerder uitgepakte tekst staan (en niets dubbel).
    failDownload.add("E1");
    await ingestAttachments(row.id, "N", r.bodyText);
    failDownload.clear();
    const r2 = (await db.query.emailsIn.findFirst({ where: eq(S.emailsIn.id, row.id) }))!;
    expect(r2.bodyText!.match(/TEKST-EERSTE/g)).toHaveLength(1);
    expect(r2.bodyText!.match(/TEKST-TWEEDE/g)).toHaveLength(1);
  });

  it("B-075: een ongeldig geworden delta-link wordt gewist en de sync begint opnieuw vanaf 30 dagen terug", async () => {
    let eerste = true;
    delta = (opts: { deltaLink?: string | null }) => {
      if (opts.deltaLink && eerste) {
        eerste = false;
        throw new GraphError(410, "SyncStateNotFound", "Graph 410 SyncStateNotFound: resync required", "https://graph/delta");
      }
      return { created: [], deltaLink: "D2" };
    };
    deltaAanroepen.length = 0;
    await syncInbox();
    expect(deltaAanroepen).toHaveLength(2);
    expect(deltaAanroepen[1].deltaLink).toBeNull();
    const dagenTerug = (Date.now() - deltaAanroepen[1].since!.getTime()) / 86400000;
    expect(Math.round(dagenTerug)).toBe(30);
    expect((await db.query.deltaLinks.findMany()).map((d) => d.deltaLink)).toEqual(["D2"]);
    // De volgende run werkt gewoon met de nieuwe link.
    await syncInbox();
    expect(deltaAanroepen[2].deltaLink).toBe("D2");
  });

  it("B-076: Word-bestanden en te grote PDF's worden gemeld als niet uitgelezen", () => {
    expect(bijlageMeldingen([{ naam: "NOVK.docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", grootte: 20000 }])[0]).toMatch(
      /Word-bestand: niet automatisch uitgelezen; vraag een PDF of vul de gegevens zelf in/,
    );
    expect(bijlageMeldingen([{ naam: "scan.pdf", mime: "application/pdf", grootte: 24 * 1024 * 1024 }])[0]).toMatch(/te groot/);
    expect(bijlageMeldingen([{ naam: "contract.pdf", mime: "application/pdf", grootte: 200_000 }])).toEqual([]);
  });

  it("B-085: twee al goedgekeurde dubbele mails worden gemeld, niets wordt teruggedraaid", async () => {
    await db.insert(S.emailsIn).values([
      { graphMessageId: "dub-1", internetMessageId: "<dubbel@x>", onderwerp: "Contract X", verwerkstatus: "verwerkt" },
      { graphMessageId: "dub-2", internetMessageId: "<dubbel@x>", onderwerp: "Contract X", verwerkstatus: "verwerkt" },
    ]);
    const r = await markDuplicateMails();
    expect(r.dubbelVerwerkt).toBe(1);
    for (const id of ["dub-1", "dub-2"]) {
      const m = await status(id);
      expect(m.verwerkstatus).toBe("verwerkt");
      expect(m.classificatieToelichting).toMatch(/twee keer goedgekeurd/);
    }
  });
});
