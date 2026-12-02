/* eslint-disable @typescript-eslint/no-require-imports */
// Eindcontrole stap 2 (na simuleer-tevredenheid.ts): reactie zichtbaar, Excel-upload, mail goedkeuren, facturatie,
// inzet opslaan, nieuwe inzet, handmatige actie, instellingen, smal scherm.
// Gebruik: BASE=http://localhost:3210 SHOTS=<map> XLSX=<forms-export.xlsx> node stap2.cjs
const { start, regels } = require("./lib.cjs");
(async () => {
  const { b, p, go, tekst, stil, fouten, base: B } = await start();
  const shots = process.env.SHOTS || __dirname + "/shots";
  require("fs").mkdirSync(shots, { recursive: true });
  const NAAM = process.env.NAAM || "Boris Prins";
  await go("/tevredenheid");
  let t = await tekst();
  console.log("[5] Reacties:", regels(t, new RegExp(NAAM), 5).join(" || "));
  console.log("[5] kopjes:", regels(t, /^(Reacties|Openstaande uitnodigingen|Afgeronde|Koppeling)/, 8).join(" | "));
  await p.screenshot({ path: shots + "/5-tevredenheid.png", fullPage: true });
  // details openklappen en kijken wat er in zit
  for (const d of await p.locator("main details").all()) await d.evaluate((el) => (el.open = true));
  t = await tekst();
  console.log("[5] afgeronde uitnodiging Boris:", regels(t, new RegExp(NAAM + ".*|Ingevuld door"), 6).join(" || ").slice(0, 600));
  console.log("[5] upload aanwezig:", await p.locator('input[type=file]').count(), "| knoppen:", (await p.locator("main button").allInnerTexts()).map((x) => x.trim()).filter(Boolean).join(" | "));
  // klant- en medewerkerpagina
  await go("/klanten");
  const kh = await p.locator("a", { hasText: "Van Hattum en Blankevoort" }).first().getAttribute("href");
  await go(kh);
  console.log("[5] klantpagina VHB:", regels(await tekst(), /Sanne de Vries|tevredenheid|Gem\./i, 8).join(" || ").slice(0, 700));
  await go("/medewerkers");
  const medewerkerHref = await p.locator("a", { hasText: NAAM }).first().getAttribute("href");
  await go(medewerkerHref);
  console.log("[5] medewerkerpagina Boris:", regels(await tekst(), /Sanne de Vries|tevredenheid|Gem\./i, 8).join(" || ").slice(0, 700));
  await go("/inbox");
  console.log("[5] inbox:", regels(await tekst(), /Hoe bevalt|Forms-reactie/, 4).join(" || ").slice(0, 500));
  const wacht = async (ms = 2500) => { await p.waitForTimeout(ms); await stil(); };

  // 6. Excel-upload
  await go("/tevredenheid");
  for (const d of await p.locator("main details").all()) await d.evaluate((el) => (el.open = true));
  const voor = (await tekst()).match(/Reacties \((\d+)\)/)?.[1];
  await p.locator("input[type=file]").setInputFiles(process.env.XLSX);
  await p.getByRole("button", { name: "Excel inlezen" }).click();
  await wacht(5000);
  t = await tekst();
  console.log("[6] melding na Excel inlezen:", (await p.locator("form", { has: p.locator("input[type=file]") }).innerText()).replace(/\s+/g, " ").slice(-260));
  console.log("[6] Reacties vóór/na:", voor, "→", t.match(/Reacties \((\d+)\)/)?.[1]);

  // 7. Inbox: goedkeuren → inzet/contract → actie
  await go("/inbox");
  const rij = p.locator("main table tbody tr", { hasText: "Werkopdracht JOB161110" });
  const mh = await rij.locator("a").first().getAttribute("href");
  await go(mh);
  t = await tekst();
  console.log("[7] mail:", t.split("\n")[0], "| status:", regels(t, /^Te beoordelen$|^Verwerkt$/, 1).join(""));
  console.log("[7] waarschuwingen in het formulier:", regels(t, /kies medewerker|controleer of|komt overeen|wordt/i, 6).join(" || ").slice(0, 600));
  const knop = p.getByRole("button", { name: /^Goedkeuren/ });
  console.log("[7] knop:", await knop.innerText(), "| uitgeschakeld:", await knop.isDisabled());
  if (await knop.isDisabled()) {
    console.log("[7] reden:", regels(t, /Bevestig eerst|Let op: het tarief gaat omlaag/i, 2).join(" || "));
    await p.locator("label", { hasText: "Vink aan als dat klopt" }).locator("input[type=checkbox]").check();
    console.log("[7] tariefverlaging bevestigd; knop uitgeschakeld:", await knop.isDisabled());
  }
  await knop.click();
  await wacht(5000);
  t = await tekst();
  console.log("[7] melding na goedkeuren:", regels(t, /Goedgekeurd|mislukt|fout|kies/i, 3).join(" || ").slice(0, 500));
  await go(mh);
  t = await tekst();
  console.log("[7] na herladen:", regels(t, /Verwerkt op|door /, 2).join(" | "));
  const blok = await p.locator("main a[href^='/inzetten/'], main a[href^='/contracten/'], main a[href^='/medewerkers/'], main a[href^='/acties']").evaluateAll((as) => as.map((a) => `${a.innerText.trim()} → ${a.getAttribute("href").slice(0, 22)}…`).slice(0, 8));
  console.log("[7] links naar wat eruit voortkwam:", blok.join(" || "));
  console.log("[7] knop Goedkeuren nog aanwezig en actief?", (await p.getByRole("button", { name: /^Goedkeuren/ }).count()) ? "aanwezig, uitgeschakeld=" + (await p.getByRole("button", { name: /^Goedkeuren/ }).first().isDisabled()) : "nee (weg)");
  console.log("[7] knoppen op de verwerkte mail:", (await p.locator("main button").evaluateAll((els) => els.map((e) => `${e.innerText.trim()}${e.disabled ? " (uit)" : ""}`).filter(Boolean).join(" | "))));
  await p.screenshot({ path: shots + "/7-mail-verwerkt.png", fullPage: true });
  await go("/acties");
  console.log("[7] acties voor Andre Epker:", regels(await tekst(), /Andre Epker|JOB161110/, 3).join(" || ").slice(0, 300));

  // 8. Facturatie
  await go("/facturatie");
  t = await tekst();
  console.log("[8] kop:", regels(t, /Periode \d+|gefactureerd|staan nog/i, 3).join(" | "));
  const r1 = p.locator("main table tbody tr").first();
  const naam = (await r1.locator("td").first().innerText()).trim();
  const vinkjes = r1.locator("input[type=checkbox]");
  await vinkjes.nth(0).check(); await p.waitForTimeout(1200);
  await vinkjes.nth(1).check(); await p.waitForTimeout(1200);
  console.log("[8] terugkoppeling na vinkje:", regels(await tekst(), /opgeslagen/i, 2).join(" | ") || "(niets in beeld)");
  const opm = r1.locator("input[type=text], input:not([type])").first();
  await opm.fill("factuur 2026-118 verstuurd"); await opm.blur(); await wacht(1500);
  await go("/facturatie");
  const r1n = p.locator("main table tbody tr", { hasText: naam }).first();
  console.log(`[8] na herladen (${naam}): urenbon=${await r1n.locator("input[type=checkbox]").nth(0).isChecked()} gefactureerd=${await r1n.locator("input[type=checkbox]").nth(1).isChecked()} opmerking="${await r1n.locator("input[type=text], input:not([type])").first().inputValue()}"`);
  console.log("[8] kop na herladen:", regels(await tekst(), /van \d+ gefactureerd/i, 1).join(""));
  await p.getByRole("button", { name: "Iedereen gefactureerd" }).click(); await p.waitForTimeout(800);
  console.log("[8] bevestiging:", regels(await tekst("body"), /Weet je|zet .* op gefactureerd|alle .* gefactureerd/i, 2).join(" | "), "| knoppen:", (await p.locator("button").allInnerTexts()).map((x) => x.trim()).filter((x) => /Ja|Annuleren/.test(x)).join(" / "));
  await p.getByRole("button", { name: /^Ja/ }).click(); await wacht(2500);
  console.log("[8] na 'Iedereen gefactureerd':", regels(await tekst(), /op gefactureerd gezet|van \d+ gefactureerd/i, 2).join(" | "));
  await p.screenshot({ path: shots + "/8-facturatie.png", fullPage: true });
  await p.getByRole("link", { name: /vorige periode/ }).click(); await wacht(1500);
  console.log("[8] vorige periode:", regels(await tekst(), /Periode \d+/, 1).join(""), "| url", p.url().replace(B, ""));

  // 9. Inzet opslaan zonder vinkje (B-086) en fout met behoud van invoer
  await go("/inzetten");
  const ih = await p.locator("main table tbody tr a[href^='/inzetten/']").first().getAttribute("href");
  await go(ih);
  console.log("[9] inzet:", (await tekst()).split("\n")[0], "| 'startdatum nog niet definitief' aangevinkt:", await p.locator("input[name=startdatumVoorlopig]").isChecked());
  await p.getByRole("button", { name: "Opslaan", exact: true }).click(); await wacht();
  console.log("[9] melding na Opslaan:", regels(await tekst(), /^Opgeslagen|mislukt|Invalid|fout/i, 2).join(" | "));
  await p.locator("input[name=tarief]").fill("abc");
  await p.locator("input[name=functie]").fill("Constructeur QA");
  await p.getByRole("button", { name: "Opslaan", exact: true }).click(); await wacht();
  console.log("[9] melding bij tarief 'abc':", regels(await tekst(), /Uurtarief|Invalid|expected/i, 2).join(" | "), "| invoer blijft staan: tarief=", await p.locator("input[name=tarief]").inputValue(), "functie=", await p.locator("input[name=functie]").inputValue());

  // 10. Nieuwe inzet
  await go("/inzetten?nieuw=1");
  await p.locator("#ni-medewerker").fill("Tessa Eindcontrole");
  const form = p.locator("form", { has: p.locator("#ni-medewerker") });
  await form.locator("select[name=klantId]").selectOption({ label: "Boskalis Nederland B.V." });
  await form.locator("input[name=startdatum]").fill("2027-01-04");
  await form.locator("input[name=tarief]").fill("1.000,50");
  await form.locator("input[name=functie]").fill("Werkvoorbereider");
  await form.getByRole("button", { name: "Inzet aanmaken" }).click(); await wacht(5000);
  t = await tekst();
  console.log("[10] na aanmaken: url", p.url().replace(B, "").slice(0, 20) + "…", "| kop:", t.split("\n")[0]);
  console.log("[10] tariefhistorie:", regels(t.slice(t.indexOf("Tariefhistorie")), /\d{2}-\d{2}-\d{4}.*€|Begintarief/, 3).join(" | "));
  await p.screenshot({ path: shots + "/10-nieuwe-inzet.png", fullPage: true });
  await go("/inzetten?q=" + encodeURIComponent("job161110"));
  console.log("[10] zoeken op contractnummer 'job161110':", regels(await tekst(), /JOB161110/, 2).join(" || ").slice(0, 200) || "(niets gevonden)");

  // 11. Handmatige actie (B-111)
  await go("/acties");
  await p.locator("details", { hasText: "Handmatige actie toevoegen" }).evaluate((el) => (el.open = true));
  const hf = p.locator("form", { has: p.locator("input[name=titel]") });
  await hf.getByRole("button", { name: "Toevoegen" }).click(); await wacht(1500);
  console.log("[11] lege titel:", regels(await tekst(), /Vul een titel|Invalid/i, 1).join(""));
  await hf.locator("input[name=titel]").fill("Eindcontrole: bel Boskalis over de planning");
  await hf.getByRole("button", { name: "Toevoegen" }).click(); await wacht(2500);
  t = await tekst();
  console.log("[11] na toevoegen:", regels(t, /toegevoegd|Eindcontrole: bel Boskalis/i, 3).join(" || ").slice(0, 300));

  // 12. Instellingen: één blok opslaan laat de rest staan (B-120)
  await go("/instellingen");
  for (const d of await p.locator("main details").all()) await d.evaluate((el) => (el.open = true));
  const stijl = p.locator("form", { has: p.locator("input[name=standaardCc]") });
  await stijl.locator("input[name=standaardCc]").fill("administratie@ci-engineers.com");
  await stijl.locator("input[name=afzenderNaam]").fill("CI-Engineers QA");
  await stijl.getByRole("button", { name: "Opslaan" }).click(); await wacht();
  const regelsForm = p.locator("form", { has: p.locator("input[name=verlengingDagenVooraf]") });
  await regelsForm.locator("input[name=verlengingDagenVooraf]").fill("45");
  await regelsForm.getByRole("button", { name: "Opslaan" }).click(); await wacht();
  console.log("[12] melding:", regels(await tekst(), /^Opgeslagen|Invalid|fout/i, 2).join(" | "));
  await go("/instellingen");
  for (const d of await p.locator("main details").all()) await d.evaluate((el) => (el.open = true));
  const w = async (n) => p.locator(`[name=${n}]`).first().inputValue();
  console.log(`[12] na herladen: verlengingDagenVooraf=${await w("verlengingDagenVooraf")} standaardCc=${await w("standaardCc")} afzenderNaam=${await w("afzenderNaam")} tevredenheidInhaalDagen=${await w("tevredenheidInhaalDagen")} tevredenheidActief=${await p.locator("[name=tevredenheidActief]").isChecked()} formulierlink ingevuld=${(await w("tevredenheidFormMedewerker")).startsWith("https://")}`);
  console.log("consolefouten:", fouten.length, fouten.slice(0, 6));
  await b.close();

  // 13. smal scherm
  const s = await start({ width: 390, height: 844 });
  await s.go("/");
  await s.p.getByRole("button", { name: /menu/i }).first().click(); await s.p.waitForTimeout(600);
  const links = await s.p.locator("nav a").evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute("href")))]);
  const uit = [];
  for (const h of links) { await s.go(h); uit.push(`${h} breedte=${await s.p.evaluate(() => document.documentElement.scrollWidth)}`); }
  console.log("[13] menu op 390 px, pagina's via het menu:", uit.join(" | "));
  console.log("[13] consolefouten smal:", s.fouten.length, s.fouten.slice(0, 4));
  await s.b.close();
})().catch((e) => { console.error("FOUT", e); process.exit(1); });
