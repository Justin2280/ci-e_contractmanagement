/**
 * Wat "uit dienst melden" met de lopende inzetten van een medewerker gaat doen, voor de bevestiging vooraf (B-102).
 * Volgt dezelfde regel als `zetMedewerkerUitDienst` in `lib/review/approve.ts` (B-083):
 * - start de inzet pas na de uitdienstdatum, dan gaat hij niet door;
 * - loopt hij na die datum door (of heeft hij geen vaste einddatum), dan eindigt hij op die datum;
 * - eindigt hij al eerder, dan blijft hij zoals hij is.
 */

export interface LopendeInzet {
  id: string;
  label: string;
  startdatum: string | null;
  einddatum: string | null;
  einddatumType: string;
}

export interface UitDienstGevolgen {
  beeindigd: LopendeInzet[];
  gaatNietDoor: LopendeInzet[];
  ongewijzigd: LopendeInzet[];
}

export function uitDienstGevolgen(inzetten: LopendeInzet[], uitDienstOp: string): UitDienstGevolgen {
  const out: UitDienstGevolgen = { beeindigd: [], gaatNietDoor: [], ongewijzigd: [] };
  for (const i of inzetten) {
    if (i.startdatum && i.startdatum > uitDienstOp) out.gaatNietDoor.push(i);
    else if (i.einddatumType !== "vast" || !i.einddatum || i.einddatum > uitDienstOp) out.beeindigd.push(i);
    else out.ongewijzigd.push(i);
  }
  return out;
}
