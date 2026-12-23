/* eslint-disable @typescript-eslint/no-require-imports */
// Eindcontrole stap 3: de uitgerekende statussen en Inzetten per medewerker (vereenvoudigingen deel 1).
// Draait op een verse testdatabase: BASE=http://localhost:3210 SHOTS=<map> node stap3.cjs
const { start, regels } = require("./lib.cjs");
(async () => {
  const { b, p, go, tekst, stil, fouten, base: B } = await start();
  const shots = process.env.SHOTS || __dirname + "/shots";
  require("fs").mkdirSync(shots, { recursive: true });
  const wacht = async (ms = 2000) => { await p.waitForTimeout(ms); await stil(); };
  // Het aantal staat als losse regel bij de filters ("8 inzetten"); de melding over oude statussen telt niet mee.
  const aantal = async (u) => { await go(u); return Number((await tekst()).split("\n").map((l) => l.trim().match(/^(\d+) inzet(ten)?$/)?.[1]).find(Boolean) ?? 0); };

  // 1. Contractstatus
  await go("/contracten");
  const rijen = await p.locator("main table tbody tr").evaluateAll((trs) => trs.map((tr) => tr.innerText.replace(/\s+/g, " ").trim()));
  console.log("[S1] contracten (nummer … status):");
  for (const r of rijen) console.log("     " + r.slice(0, 24) + " … " + r.split(" ").slice(-4).join(" "));
  console.log("[S1] 'Te beoordelen' in de lijst:", /Te beoordelen/.test(await tekst()) ? "JA (fout)" : "nee");
  await go(await p.locator("main a[href^='/contracten/']").first().getAttribute("href"));
  console.log("[S1] contractpagina:", regels(await tekst(), /^(Loopt|Verlopen|Concept|Beëindigd)( |$)|verlopen is rekent/i, 2).join(" | "));
  console.log("[S1] keuzes in het statusveld:", (await p.locator("select[name=status] option").allInnerTexts()).join(" / "));

  // 2. Inzetstatus: filters tellen op
  const n = {};
  for (const f of ["actueel", "loopt", "gepland", "einde_verstreken", "contract_ontbreekt", "beeindigd", "alle"]) n[f] = await aantal("/inzetten?status=" + f);
  console.log("[S2] filters:", JSON.stringify(n), "| Actueel = Loopt + Gepland + Einde verstreken:", n.actueel === n.loopt + n.gepland + n.einde_verstreken);
  await go("/");
  const dash = await tekst();
  const tegel = Number(dash.match(/Lopende inzetten\n(\d+)/)?.[1]);
  console.log("[S2] tegel 'Lopende inzetten':", tegel, "| gelijk aan filter Loopt:", tegel === n.loopt, "|", regels(dash, /einde verstreken/i, 1).join(""));
  await go("/inzetten?status=lopend&sort=einde&dir=asc");
  console.log("[S2] oude link ?status=lopend komt uit op:", p.url().replace(B, ""));
  // Is er (na de eerdere stappen) geen inzet met een verstreken einde meer, neem dan de eerste actuele inzet.
  await go(n.einde_verstreken > 0 ? "/inzetten?status=einde_verstreken" : "/inzetten");
  const ih = await p.locator("main a[href^='/inzetten/']:not([href*='nieuw'])").first().getAttribute("href");
  await go(ih);
  let t = await tekst();
  console.log("[S2] inzetpagina:", t.split("\n")[0], "|", regels(t, /Einde verstreken|is voorbij|Loopt|Gepland/, 3).join(" | ").slice(0, 260));
  console.log("[S2] statusveld in het formulier:", await p.locator("form select[name=status]").count() ? "staat er nog (fout)" : "weg");

  // 3. Oude statussen nalopen
  await go("/inzetten");
  console.log("[S3] melding:", regels(await tekst(), /stonden? op/, 1).join(""));
  await go("/inzetten?status=nalopen");
  const voor = await p.getByRole("button", { name: "Klopt zo" }).count();
  await p.getByRole("button", { name: "Klopt zo" }).first().click();
  await wacht();
  console.log("[S3] 'Klopt zo' geklikt: knoppen", voor, "→", await p.getByRole("button", { name: "Klopt zo" }).count(), "|", regels(await tekst("body"), /klopt zo|stond op|stonden op|Niets meer/i, 2).join(" | ").slice(0, 200));

  // 4. Per medewerker, geen inzet, doorverwijzing, menu
  await go("/inzetten?weergave=medewerker");
  t = await tekst();
  console.log("[S4] per medewerker:", regels(t, /\d+ medewerkers?/, 1).join(""), "| eerste regels:", (await p.locator("main table tbody tr").evaluateAll((trs) => trs.slice(0, 3).map((tr) => tr.innerText.replace(/\s+/g, " ").trim().slice(0, 90)))).join(" || "));
  await p.screenshot({ path: shots + "/s4-per-medewerker.png", fullPage: true });
  await go("/inzetten?status=geen_inzet");
  console.log("[S4] filter 'Geen inzet': url", p.url().replace(B, ""), "|", (await tekst()).split("\n").filter((l) => l.trim()).slice(-4).join(" | ").slice(0, 260));
  await go("/medewerkers?q=prins");
  console.log("[S4] /medewerkers?q=prins komt uit op:", p.url().replace(B, ""), "|", regels(await tekst(), /Boris Prins/, 1).join("").slice(0, 80));
  console.log("[S4] menu:", (await p.locator("a[href]").evaluateAll((as) => [...new Set(as.filter((a) => a.closest("aside, nav") && !a.closest("main")).map((a) => a.innerText.split("\n")[0].trim()))].filter(Boolean))).join(" · "));

  // 5. Instellingen: tenantregel
  await go("/instellingen");
  for (const d of await p.locator("main details").all()) await d.evaluate((el) => (el.open = true));
  console.log("[S5] instellingen:", regels(await tekst(), /eigen Microsoft-omgeving|AZURE_TENANT_ID/, 2).join(" | ").slice(0, 240));
  console.log("consolefouten:", fouten.length, fouten.slice(0, 5));
  await b.close();
})().catch((e) => {
  console.error("FOUT", e);
  process.exit(1);
});
