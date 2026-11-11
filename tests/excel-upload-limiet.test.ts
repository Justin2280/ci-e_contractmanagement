import { describe, expect, it, vi } from "vitest";

process.env.DATABASE_URL = "pglite://memory";

// B-001: next.config.ts begrenst server actions op 4 MB; de upload-action moet dezelfde grens noemen.

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => ({ id: null, email: "test@ci-engineers.com" }) }));
const importeer = vi.fn();
vi.mock("@/lib/tevredenheid/service", () => ({ importeerExcel: importeer, formDefinitie: vi.fn() }));

const { uploadExcel } = await import("@/app/(app)/tevredenheid/actions");

describe("Excel-upload: grens gelijk aan die van Next", () => {
  it("weigert een bestand boven 4 MB met een nette melding", async () => {
    const fd = new FormData();
    fd.set("bestand", new File([new Uint8Array(4 * 1024 * 1024 + 1)], "antwoorden.xlsx"));
    const r = await uploadExcel(null, fd);
    expect(r).toEqual({ ok: false, message: expect.stringContaining("4 MB") });
    expect(importeer).not.toHaveBeenCalled();
  });
});
