/* eslint-disable @typescript-eslint/no-require-imports */
// Eindcontrole stap 4: het aantal dagen bij acties (wordt bij het tonen uitgerekend) en de tijdlijn van de looptijd op de
// inzetpagina. Vooraf: oude-toelichting.ts zet (server uit). BASE=… SHOTS=<map> OUD=<bestand> node stap4.cjs
const { start } = require("./lib.cjs");
(async () => {
  const { b, p, go, tekst, stil, fouten } = await start();
  const shots = process.env.SHOTS || __dirname + "/shots";
  require("fs").mkdirSync(shots, { recursive: true });
  const oud = JSON.parse(require("fs").readFileSync(process.env.OUD, "utf8"));
  const wacht = async (ms = 2500) => { await p.waitForTimeout(ms); await stil(); };
  const plus = (iso, dagen) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + dagen); return d.toISOString().slice(0, 10); };
  const nl = (iso) => iso.split("-").reverse().join("-");
  const kaart = (naam) => p.locator("main li, main article, main section, main div.rounded-lg", { hasText: naam }).filter({ hasText: "Verlenging uitvragen" }).last();
  const zin = async (naam) => ((await kaart(naam).innerText()).split("\n").find((l) => /Inzet eindigt op/.test(l)) || "(geen zin gevonden)").trim();

  // T. Aantal dagen bij acties
  console.log(`[T1] in de database gezet (oude tekst): "Inzet eindigt op ${oud.einde} (over 60 dagen)." | vandaag ${nl(oud.today)}, einddatum ${nl(oud.einde)} = over 28 dagen`);
  await go("/acties");
  console.log(`[T1] pagina Acties, ${oud.namen[0]} (open):`, await zin(oud.namen[0]));
  console.log(`[T1] pagina Acties, ${oud.namen[1]} (verstuurd):`, await zin(oud.namen[1]));
  await p.screenshot({ path: shots + "/t1-acties-dagen.png", fullPage: false });
  const mailHref = await kaart(oud.namen[0]).locator("li", { hasText: "Verlenging uitvragen" }).locator("a[href$='/mail']").first().getAttribute("href");
  await go(mailHref);
  console.log("[T2] mailpagina, blok Context:", ((await tekst()).split("\n").find((l) => /Inzet eindigt op/.test(l)) || "(geen zin gevonden)").trim());
  await go("/acties");
  await p.getByRole("button", { name: /Acties bijwerken/ }).click();
  await wacht(6000);
  console.log("[T3] na 'Acties bijwerken':", await zin(oud.namen[0]), "||", await zin(oud.namen[1]));

  // L. Tijdlijn van de looptijd
  const blok = async () => (await p.locator("[data-testid=looptijd-tijdlijn] [data-testid=looptijd-regel]").evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " ").trim())));
  const uitleg = async () => (await p.locator("text=Verlengingen worden vanaf").count()) > 0;
  const toon = async (label) => { for (const r of await blok()) console.log(`     ${r}`); console.log(`[${label}] uitleg 'vanaf december 2026 bijgehouden' in beeld:`, await uitleg()); };
  const verleng = async (datum) => {
    await p.locator("input[name=besluit][value=verlengen]").check();
    await p.locator("input[name=datum]").fill(datum);
    await p.getByRole("button", { name: "Vastleggen" }).click();
    await wacht(4000);
  };

  await go(`/inzetten/${oud.inzetIds[0]}`);
  console.log(`[L1] inzet ${oud.namen[0]}, blok Looptijd vóór verlengen:`);
  await toon("L1");
  const v1 = plus(oud.einde, 181), v2 = plus(oud.einde, 365);
  await verleng(v1);
  console.log(`[L2] na verlengen tot ${nl(v1)}:`);
  await toon("L2");
  await verleng(v2);
  console.log(`[L3] na nog een keer verlengen tot ${nl(v2)}:`);
  await toon("L3");
  await p.locator("[data-testid=looptijd-tijdlijn]").scrollIntoViewIfNeeded();
  await p.screenshot({ path: shots + "/l3-looptijd.png", fullPage: true });

  await go(`/inzetten/${oud.inzetIds[1]}`);
  await p.locator("input[name=besluit][value=beeindigen_einddatum]").check();
  await p.getByRole("button", { name: "Vastleggen" }).click();
  await wacht(4000);
  console.log(`[L4] inzet ${oud.namen[1]} na 'Beëindigen per einddatum':`);
  await toon("L4");

  // Nieuwe inzet uit stap 2 ("Tessa Eindcontrole") en de inzet van de goedgekeurde werkopdracht (Andre Epker).
  for (const [label, zoek] of [["L5", "Tessa"], ["L6", "Epker"]]) {
    await go(`/inzetten?status=alle&q=${zoek}`);
    const href = await p.locator("main a[href^='/inzetten/']").filter({ hasNotText: "Nieuwe inzet" }).first().getAttribute("href").catch(() => null);
    if (!href || /nieuw/.test(href)) { console.log(`[${label}] inzet '${zoek}' niet gevonden`); continue; }
    await go(href);
    console.log(`[${label}] inzet '${zoek}' (${(await tekst()).split("\n")[0]}):`);
    await toon(label);
    const link = p.locator("[data-testid=looptijd-tijdlijn] a[href^='/inbox/']");
    if (await link.count()) console.log(`[${label}] link naar de mail:`, await link.first().innerText(), "→", (await link.first().getAttribute("href")).slice(0, 16) + "…");
  }

  // Smal scherm
  await p.setViewportSize({ width: 390, height: 844 });
  await go(`/inzetten/${oud.inzetIds[0]}`);
  console.log("[L7] 390 px: paginabreedte", await p.evaluate(() => document.documentElement.scrollWidth), "| regels in beeld:", (await blok()).length);
  await p.locator("[data-testid=looptijd-tijdlijn]").scrollIntoViewIfNeeded();
  await p.screenshot({ path: shots + "/l7-looptijd-390.png", fullPage: false });
  // Bekend en alleen in ontwikkelmodus: na "Vastleggen" neemt het inzetformulier de nieuwe einddatum over en meldt Base UI
  // dat de beginwaarde van een veld verandert. Het formulier toont daarna de juiste datum (nagelopen); geen fout.
  const bekend = fouten.filter((f) => /changing the default value state of an uncontrolled FieldControl/.test(f));
  const echt = fouten.filter((f) => !bekend.includes(f));
  console.log("consolefouten:", echt.length, JSON.stringify(echt.slice(0, 5)), `| bekende waarschuwing in ontwikkelmodus (beginwaarde van een formulierveld wijzigt na Vastleggen): ${bekend.length}×`);
  await b.close();
  process.exit(echt.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
