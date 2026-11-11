import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { db } from "@/lib/db";
import { bijlagen } from "@/lib/db/schema";
import { readFile } from "@/lib/storage/blob";
import { contentDisposition, isPdf, ONBEKEND_MIME, PDF_MIME } from "@/lib/storage/bestandstype";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Serveert een opgeslagen bijlage aan een ingelogde gebruiker (private Blob).
 * Het type komt uit de inhoud, niet van de afzender: alleen een echte PDF (`%PDF-`) wordt
 * inline getoond, al het andere is een download als `application/octet-stream`. De sandbox-CSP
 * en `nosniff` voorkomen dat een bijlage als pagina op het eigen domein draait.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/files/[id]">) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Niet gevonden" }, { status: 404 });
  const bijlage = await db.query.bijlagen.findFirst({ where: eq(bijlagen.id, id) });
  if (!bijlage?.blobPathname) return NextResponse.json({ error: "Niet gevonden" }, { status: 404 });
  const file = await readFile(bijlage.blobPathname);
  if (!file) return NextResponse.json({ error: "Bestand ontbreekt" }, { status: 404 });
  const buf = Buffer.from(await new Response(file.stream).arrayBuffer());
  const pdf = isPdf(buf);
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": pdf ? PDF_MIME : ONBEKEND_MIME,
      "Content-Disposition": contentDisposition(pdf ? "inline" : "attachment", bijlage.naam),
      "Content-Length": String(buf.length),
      "X-Content-Type-Options": "nosniff",
      // Getest met Chromium: de ingebouwde PDF-viewer werkt ook met `sandbox`.
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Cache-Control": "private, no-store",
    },
  });
}
