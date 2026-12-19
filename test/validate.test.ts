import { describe, expect, it } from "vitest";
import { hasPhoneLikeRun, isInputError, normalizeTaxId, parseInput } from "../src/validate";

describe("normalizeTaxId", () => {
  it("accepts a tax id with a correct control digit, with or without RO and spaces", () => {
    expect(normalizeTaxId("12345674")).toBe("12345674");
    expect(normalizeTaxId("RO12345674")).toBe("12345674");
    expect(normalizeTaxId("ro 1234 5674")).toBe("12345674");
    expect(normalizeTaxId("48151628")).toBe("48151628");
  });
  it("refuses a wrong control digit", () => {
    expect(normalizeTaxId("12345675")).toBeNull();
  });
  it("refuses phone numbers, leading zeros, letters, too short or too long", () => {
    expect(normalizeTaxId("0722123456")).toBeNull();
    expect(normalizeTaxId("+40722123456")).toBeNull();
    expect(normalizeTaxId("1")).toBeNull();
    expect(normalizeTaxId("12345678901")).toBeNull();
    expect(normalizeTaxId("12a45674")).toBeNull();
  });
});

describe("hasPhoneLikeRun", () => {
  it("finds phone numbers with separators", () => {
    expect(hasPhoneLikeRun("0722 123 456")).toBe(true);
    expect(hasPhoneLikeRun("+40 (722) 123-456")).toBe(true);
    expect(hasPhoneLikeRun("Exemplu 12345674 SRL")).toBe(true);
  });
  it("leaves ordinary business names alone", () => {
    expect(hasPhoneLikeRun("Exemplu 2000 SRL")).toBe(false);
    expect(hasPhoneLikeRun("Exemplu SRL")).toBe(false);
  });
});

describe("parseInput", () => {
  const code = (x: ReturnType<typeof parseInput>) => (isInputError(x) ? x.code : "ok");

  it("takes a tax id alone", () => {
    expect(parseInput({ tax_id: "RO12345674" })).toEqual({ by: "tax_id", tax_id: "12345674" });
  });
  it("takes a name with a town", () => {
    expect(parseInput({ name: " Exemplu SRL ", town: "Iași" })).toEqual({ by: "name", name: "Exemplu SRL", town: "Iași" });
  });
  it("treats empty strings as absent", () => {
    expect(parseInput({ tax_id: "", name: "Exemplu SRL", town: "Iași" })).toEqual({ by: "name", name: "Exemplu SRL", town: "Iași" });
  });
  it("refuses every malformed combination with a next action", () => {
    const cases: Array<[Parameters<typeof parseInput>[0], string]> = [
      [{}, "missing_parameters"],
      [{ tax_id: "12345674", name: "Exemplu SRL" }, "mixed_parameters"],
      [{ tax_id: "12345674", town: "Iași" }, "mixed_parameters"],
      [{ tax_id: "12345675" }, "invalid_tax_id"],
      [{ tax_id: "contact@exemplu.ro" }, "invalid_tax_id"],
      [{ tax_id: "0722123456" }, "invalid_tax_id"],
      [{ town: "Iași" }, "missing_name"],
      [{ name: "Exemplu SRL" }, "missing_town"],
      [{ name: "contact@exemplu.ro", town: "Iași" }, "invalid_name"],
      [{ name: "0722 123 456", town: "Iași" }, "invalid_name"],
      [{ name: "AB", town: "Iași" }, "invalid_name"],
      [{ name: "x".repeat(121), town: "Iași" }, "invalid_name"],
      [{ name: "Exemplu SRL", town: "0722123456" }, "invalid_town"],
      [{ name: "Exemplu SRL", town: "a@b.ro" }, "invalid_town"],
      [{ name: "Exemplu SRL", town: "1" }, "invalid_town"],
    ];
    for (const [args, expected] of cases) {
      const r = parseInput(args);
      expect(code(r), JSON.stringify(args)).toBe(expected);
      if (isInputError(r)) expect(r.next_action.length).toBeGreaterThan(10);
    }
  });
});
