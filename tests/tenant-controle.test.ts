import { describe, expect, it } from "vitest";
import { tenantControle } from "@/lib/auth/allowlist";

/** A1: Instellingen laat zien of inloggen alleen vanuit de eigen Microsoft-omgeving kan, zonder de tenant-id prijs te geven. */
describe("tenantcontrole bij inloggen: aan of uit, en waarom", () => {
  const T = "11111111-2222-3333-4444-555555555555";

  it("aan als AZURE_TENANT_ID is gezet (alleen de laatste 4 tekens in beeld)", () => {
    const r = tenantControle({ AZURE_TENANT_ID: ` ${T} ` });
    expect(r).toEqual({ aan: true, bron: "AZURE_TENANT_ID", laatste4: "5555" });
    expect(JSON.stringify(r)).not.toContain(T);
  });

  it("aan als de issuer een tenant-specifieke URL is", () => {
    expect(tenantControle({ AUTH_MICROSOFT_ENTRA_ID_ISSUER: `https://login.microsoftonline.com/${T}/v2.0` })).toEqual({ aan: true, bron: "issuer", laatste4: "5555" });
  });

  it("AZURE_TENANT_ID gaat voor de issuer", () => {
    expect(tenantControle({ AZURE_TENANT_ID: "aaaaaaaa-2222-3333-4444-00000000abcd", AUTH_MICROSOFT_ENTRA_ID_ISSUER: `https://login.microsoftonline.com/${T}/v2.0` })).toMatchObject({ bron: "AZURE_TENANT_ID", laatste4: "abcd" });
  });

  it("uit zonder AZURE_TENANT_ID en zonder tenant-specifieke issuer (ook bij issuer common)", () => {
    expect(tenantControle({})).toEqual({ aan: false, bron: null, laatste4: null });
    expect(tenantControle({ AUTH_MICROSOFT_ENTRA_ID_ISSUER: "https://login.microsoftonline.com/common/v2.0" })).toEqual({ aan: false, bron: null, laatste4: null });
    expect(tenantControle({ AZURE_TENANT_ID: "   " })).toEqual({ aan: false, bron: null, laatste4: null });
  });
});
