import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

// B-058: een bijlage mag nooit met het type van de afzender inline vanaf het eigen domein komen.

const opslag = new Map<string, { data: Buffer; contentType?: string }>();
vi.mock("@/lib/storage/blob", () => ({
  storeFile: async (pathname: string, data: Buffer, contentType?: string) => {
    opslag.set(pathname, { data, contentType });
    return { pathname, url: null };
  },
  readFile: async (pathname: string) => {
    const f = opslag.get(pathname);
    // Vercel Blob geeft het type terug dat bij het opslaan is meegegeven: hier dat van de afzender.
    return f ? { stream: new Blob([new Uint8Array(f.data)]).stream(), contentType: f.contentType } : null;
  },
  readFileBuffer: async (pathname: string) => opslag.get(pathname)?.data ?? null,
}));
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => ({ id: "u1", email: "test@ci-engineers.com", actief: true }) }));

const metas: Array<Record<string, unknown>> = [];
const inhoud = new Map<string, { buffer: Buffer; contentType: string | null }>();
vi.mock("@/lib/graph/mail", () => ({
  getMessage: async () => ({}),
  listAttachments: async () => metas,
  downloadAttachment: async (_m: string, id: string) => inhoud.get(id)!,
}));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { bijlagen, emailsIn } = await import("@/lib/db/schema");
const { GET } = await import("@/app/api/files/[id]/route");
const { ingestAttachments } = await import("@/lib/intake/ingest");

const HTML = Buffer.from("<html><script>fetch('/inzetten')</script></html>");
const PDF = Buffer.from("%PDF-1.4\n1 0 obj << >> endobj\n%%EOF\n");

async function haal(id: string) {
  return GET(new Request(`http://localhost/api/files/${id}`), { params: Promise.resolve({ id }) } as never);
}

describe("bijlagen: type bepaald door de inhoud", () => {
  let emailId: string;
  beforeAll(async () => {
    await runMigrations(db);
    const [mail] = await db.insert(emailsIn).values({ graphMessageId: "m-1", onderwerp: "Contract" }).returning();
    emailId = mail.id;
  });

  it("serveert een HTML-bestand dat contract.pdf heet als download, nooit inline", async () => {
    opslag.set("contracten/t/contract.pdf", { data: HTML, contentType: "text/html" });
    const [b] = await db.insert(bijlagen).values({ emailInId: emailId, naam: "contract.pdf", mime: "text/html", blobPathname: "contracten/t/contract.pdf" }).returning();
    const res = await haal(b.id);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(Buffer.from(await res.arrayBuffer()).equals(HTML)).toBe(true);
  });

  it("toont een echte PDF inline als application/pdf, ook als de afzender een ander type opgaf", async () => {
    opslag.set("contracten/t/werkopdracht.pdf", { data: PDF, contentType: "text/html" });
    const [b] = await db.insert(bijlagen).values({ emailInId: emailId, naam: "werkopdracht.pdf", mime: "text/html", blobPathname: "contracten/t/werkopdracht.pdf" }).returning();
    const res = await haal(b.id);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toMatch(/^inline;/);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(Buffer.from(await res.arrayBuffer()).equals(PDF)).toBe(true);
  });

  it("geeft een niet-ASCII-bestandsnaam veilig mee (RFC 5987) zonder header-injectie", async () => {
    opslag.set("contracten/t/x.docx", { data: Buffer.from("PK\u0003\u0004rest"), contentType: "application/x-evil" });
    const [b] = await db.insert(bijlagen).values({ emailInId: emailId, naam: 'Offerte "één"\r\nX-Evil: 1.docx', mime: null, blobPathname: "contracten/t/x.docx" }).returning();
    const res = await haal(b.id);
    const cd = res.headers.get("content-disposition") ?? "";
    expect(cd).toMatch(/^attachment; filename="[^"\\\r\n]*"; filename\*=UTF-8''/);
    expect(cd).toContain("filename*=UTF-8''Offerte%20%22%C3%A9%C3%A9n%22");
    expect(cd).not.toMatch(/[\r\n]/);
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
  });

  it("geeft geen databasefout terug bij een ongeldig id", async () => {
    const res = await haal("niet-een-uuid");
    expect(res.status).toBe(404);
    expect(await res.text()).not.toMatch(/select|query/i);
  });

  it("slaat het type op dat uit de inhoud blijkt en biedt een nep-PDF niet als contract aan", async () => {
    metas.push(
      { "@odata.type": "#microsoft.graph.fileAttachment", id: "a-html", name: "werkopdracht.pdf", contentType: "text/html", size: HTML.length },
      { "@odata.type": "#microsoft.graph.fileAttachment", id: "a-pdf", name: "contract.pdf", contentType: "application/octet-stream", size: PDF.length },
    );
    inhoud.set("a-html", { buffer: HTML, contentType: "text/html" });
    inhoud.set("a-pdf", { buffer: PDF, contentType: "application/octet-stream" });
    const [mail] = await db.insert(emailsIn).values({ graphMessageId: "m-2", onderwerp: "Bijlagen" }).returning();
    await ingestAttachments(mail.id, "m-2", null);
    const rijen = await db.query.bijlagen.findMany({ where: eq(bijlagen.emailInId, mail.id) });
    const nep = rijen.find((r) => r.graphAttachmentId === "a-html")!;
    const echt = rijen.find((r) => r.graphAttachmentId === "a-pdf")!;
    expect(nep).toMatchObject({ mime: "application/octet-stream", isContract: false });
    expect(echt).toMatchObject({ mime: "application/pdf", isContract: true });
    expect(opslag.get(nep.blobPathname!)?.contentType).toBe("application/octet-stream");
    expect(opslag.get(echt.blobPathname!)?.contentType).toBe("application/pdf");
  });
});
