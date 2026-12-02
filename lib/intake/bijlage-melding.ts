/**
 * Meldingen over bijlagen die het taalmodel niet heeft kunnen lezen (B-076). Alleen PDF's gaan als
 * document mee naar het taalmodel; een Word-bestand wordt wel opgeslagen maar niet uitgelezen, en een
 * heel grote PDF past niet in één aanvraag. De beoordelaar moet dat zien, anders lijkt het voorstel
 * compleet terwijl het alleen uit de begeleidende mailtekst komt.
 */

/** Boven deze grootte is een PDF (base64 ruim 4/3 zo groot) niet betrouwbaar in één aanvraag mee te sturen. */
export const MAX_PDF_VOOR_TAALMODEL = 20 * 1024 * 1024;

export const WORD_MELDING = "Word-bestand: niet automatisch uitgelezen; vraag een PDF of vul de gegevens zelf in.";

export function bijlageMeldingen(bijlagen: Array<{ naam: string; mime: string | null; grootte: number | null }>): string[] {
  const meldingen: string[] = [];
  let pdfTotaal = 0;
  for (const b of bijlagen) {
    const isWord = /\.docx?$/i.test(b.naam) || b.mime === "application/msword" || b.mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    const isPdf = b.mime === "application/pdf" || /\.pdf$/i.test(b.naam);
    if (isWord) meldingen.push(`${b.naam}: ${WORD_MELDING}`);
    else if (isPdf && (b.grootte ?? 0) > MAX_PDF_VOOR_TAALMODEL) {
      meldingen.push(`${b.naam}: PDF te groot om automatisch uit te lezen (${Math.round((b.grootte ?? 0) / 1024 / 1024)} MB); vraag een kleinere PDF of vul de gegevens zelf in.`);
    } else if (isPdf) pdfTotaal += b.grootte ?? 0;
  }
  if (pdfTotaal > MAX_PDF_VOOR_TAALMODEL) {
    meldingen.push(`De PDF's zijn samen ${Math.round(pdfTotaal / 1024 / 1024)} MB; mogelijk zijn ze niet allemaal uitgelezen. Controleer de gegevens of vul ze zelf in.`);
  }
  return meldingen;
}
