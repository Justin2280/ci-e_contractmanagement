/* eslint-disable @typescript-eslint/no-require-imports */
// Eindcontrole stap 5: ICT-toeslag. Standaard het tarief inclusief toeslag; alleen een inzet "zonder toeslag" heeft het
// kale tarief. Vooraf: ict-toeslag.ts (server uit). BASE=… SHOTS=<map> ICT=<bestand> node stap5.cjs
const { start } = require("./lib.cjs");
(async () => {
  const { b, p, go, tekst, stil, fouten } = await start();
  const shots = process.env.SHOTS || __dirname + "/shots";
  require("fs").mkdirSync(shots, { recursive: true });
  const d = JSON.parse(require("fs").readFileSync(process.env.ICT, "utf8"));
  const wacht = async (ms = 2500) => { await p.waitForTimeout(ms); await stil(); };
  const nl = (iso) => iso.split("-").reverse().join("-");
  const plat = (t) => t.replace(/ /g, " ").replace(/\s+/g, " ").trim();
  const rij = (naam) => p.locator("main div.rounded.border", { hasText: naam }).filter({ has: p.locator("input[aria-label='Nieuw tarief']") }).last();
  const regelVan = async (naam) => {
    const r = rij(naam);
    const keuze = await r.locator("select").evaluate((s) => s.options[s.selectedIndex].text);
    const toeslag = (await r.locator("[data-testid=toeslag-regel]").count()) ? plat(await r.locator("[data-testid=toeslag-regel]").innerText()) : "(geen toeslagregel)";
    return `${naam}: toepassen=${await r.locator("input[type=checkbox]").first().isChecked()} | keuze "${plat(keuze)}" | nieuw tarief ${await r.locator("input[aria-label='Nieuw tarief']").inputValue()} | zonder=${await r.locator("[data-testid=toeslag-regel] input[type=checkbox]").isChecked().catch(() => "n.v.t.")} | ${toeslag}`;
  };

  // I1. De tarieventabel uit de brief: per functie het tarief incl. ICT-toeslag en het kale tarief.
  await go(`/inbox/${d.mailId}`);
  const tabel = await p.locator("[data-testid=tabeltarief]").evaluateAll((els) =>
    els.map((e) => {
      const v = (sel) => e.querySelector(sel)?.value ?? "—";
      return `${e.querySelector("input")?.value}: incl. ${v("input[aria-label='Tarief inclusief toeslag']")} | zonder ${v("input[aria-label='Tarief zonder toeslag']")}`;
    }),
  );
  console.log("[I1] tarieventabel in het beoordelingsscherm:");
  for (const t of tabel) console.log("     " + t);

  // I2. Het voorstel per lopende inzet: inclusief toeslag.
  console.log("[I2] voorstel per inzet:");
  for (const naam of ["Tom Toeslag", "Kees Kaal"]) console.log("     " + (await regelVan(naam)));

  // I3. Kees werkt zonder apparatuur: vinkje aan, het kale tarief komt in de regel.
  await rij("Kees Kaal").locator("[data-testid=toeslag-regel] input[type=checkbox]").check();
  console.log("[I3] na 'zonder ICT-toeslag' bij Kees: " + (await regelVan("Kees Kaal")));
  await rij("Tom Toeslag").scrollIntoViewIfNeeded();
  await p.screenshot({ path: shots + "/i3-voorstel-toeslag.png", fullPage: false });

  // I4. Goedkeuren.
  const knop = p.getByRole("button", { name: /^Goedkeuren/ });
  if (await knop.isDisabled()) console.log("[I4] knop uitgeschakeld; redenen:", plat((await tekst()).split("\n").filter((l) => /Bevestig eerst|Let op|kies/i.test(l)).slice(0, 4).join(" || ")));
  await knop.click();
  await wacht(6000);
  console.log("[I4] melding na goedkeuren:", plat(((await tekst()).split("\n").find((l) => /Goedgekeurd|mislukt|gaat omlaag/i.test(l)) || "(geen melding)")).slice(0, 400));

  // I5. De inzetten: één tarief; het tarief 2027 staat gepland (inclusief toeslag, bij Kees het kale tarief).
  const inzetStand = async (id) => {
    await go(`/inzetten/${id}`);
    const t = (await tekst()).split("\n").map((l) => plat(l)).filter(Boolean);
    const keuze = p.locator("[data-testid=toeslag-keuze]");
    return [
      t[0],
      plat(await p.locator("[data-testid=tarief-tekst]").innerText()),
      (await p.locator("[data-testid=tarief-gepland]").allInnerTexts()).map(plat).join(" / ") || "(niets gepland)",
      (await keuze.count()) ? `vinkje zonder toeslag: ${await keuze.locator("input[type=checkbox]").isChecked()} | ${plat(await keuze.locator("p").first().innerText())}` : "(geen vinkje)",
    ].join(" | ");
  };
  console.log("[I5] Tom: " + (await inzetStand(d.tom)));
  console.log("[I5] Kees: " + (await inzetStand(d.kees)));

  // I6. De contractpagina van het raamcontract: per functie één tarief (incl. toeslag), het kale tarief klein erachter.
  await go(`/contracten/${d.raamId}`);
  const regels = (await p.locator("[data-testid=contracttarief]").allInnerTexts()).map(plat);
  console.log("[I6] contractpagina, tarieven 2027:", regels.join(" | ").slice(0, 700));

  // De melding verdwijnt na een paar seconden: direct na het klikken lezen.
  const melding = async () => {
    const t = p.locator("[data-sonner-toast]").last();
    await t.waitFor({ timeout: 10000 }).catch(() => {});
    return plat((await t.innerText().catch(() => "(geen melding)")));
  };

  // I7. Op de inzetpagina van Tom het vinkje "Zonder ICT-toeslag" aanzetten en weer uitzetten.
  await go(`/inzetten/${d.tom}`);
  const vink = p.locator("[data-testid=toeslag-keuze] input[type=checkbox]");
  await vink.check();
  console.log("[I7] bevestiging vóór vastleggen:", plat(await p.locator("[data-testid=toeslag-bevestigen] p").first().innerText()), "| per", await p.locator("#toeslag-per").inputValue());
  await p.locator("[data-testid=toeslag-bevestigen]").getByRole("button", { name: "Vastleggen" }).click();
  console.log("[I7] melding:", await melding());
  await wacht(5000);
  console.log("[I7] Tom zonder toeslag: " + (await inzetStand(d.tom)));
  const historie = async () => (await p.locator("[data-testid=tariefregel]").evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " ").trim().split(" Verbeteren")[0]))).join(" | ");
  console.log("[I7] tariefhistorie:", plat(await historie()));
  await p.screenshot({ path: shots + "/i7-zonder-toeslag.png", fullPage: true });
  await vink.uncheck();
  await p.locator("[data-testid=toeslag-bevestigen]").getByRole("button", { name: "Vastleggen" }).click();
  console.log("[I8] melding na terugzetten:", await melding());
  await wacht(5000);
  console.log("[I8] Tom weer met toeslag: " + (await inzetStand(d.tom)));

  // I9. De lijst Inzetten toont per inzet één tarief.
  await go("/inzetten?status=alle&q=Toeslag");
  console.log("[I9] lijst Inzetten:", plat((await p.locator("main table tbody tr").first().innerText())).slice(0, 220));

  // I10. Smal scherm.
  await p.setViewportSize({ width: 390, height: 844 });
  await go(`/inzetten/${d.tom}`);
  console.log("[I10] 390 px: paginabreedte inzetpagina", await p.evaluate(() => document.documentElement.scrollWidth));
  await p.locator("[data-testid=toeslag-keuze]").scrollIntoViewIfNeeded();
  await p.screenshot({ path: shots + "/i10-toeslag-390.png", fullPage: false });
  const bekend = fouten.filter((f) => /changing the default value state of an uncontrolled FieldControl/.test(f));
  const echt = fouten.filter((f) => !bekend.includes(f));
  console.log("consolefouten:", echt.length, JSON.stringify(echt.slice(0, 5)), bekend.length ? `| bekende waarschuwing in ontwikkelmodus: ${bekend.length}×` : "");
  await b.close();
  process.exit(echt.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
