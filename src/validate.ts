/**
 * Input checks for find_business_page, run before anything is sent upstream. They follow the upstream's own
 * refusals: a search key is either a Romanian tax id (CUI) or a business name in one town, and never a phone
 * number or an email address.
 */

export type Lookup = { by: "tax_id"; tax_id: string } | { by: "name"; name: string; town: string };

export type InputError = { code: string; message: string; next_action: string };

const NOT_PHONE_OR_EMAIL = "Phone numbers and email addresses are not accepted as search keys.";

/** The CUI control key (public algorithm of the Romanian tax administration). */
const CUI_KEY = [7, 5, 3, 2, 1, 7, 5, 3, 2];

/**
 * A Romanian tax id (CUI) as digits, or null: optional "RO" prefix, 2 to 10 digits, no leading zero, and a
 * correct control digit. Spaces are ignored.
 */
export function normalizeTaxId(raw: string): string | null {
  const s = raw.replace(/\s+/g, "").replace(/^ro/i, "");
  if (!/^[1-9]\d{1,9}$/.test(s)) return null;
  const body = s.slice(0, -1).padStart(9, "0");
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(body[i]) * CUI_KEY[i]!;
  const control = (sum * 10) % 11 % 10;
  return control === Number(s[s.length - 1]) ? s : null;
}

/**
 * True when the text holds a phone number or a tax id: 7 or more digits in a row, or a run of 7 or more digits with
 * separators that starts as a phone number does (0 or +). Years in a business name ("Exemplu 2005 2010 SRL") are not one.
 */
export function hasPhoneLikeRun(s: string): boolean {
  if (/\d{7,}/.test(s)) return true;
  const runs = s.match(/[\d+][\d\s().\-/]*\d/g) ?? [];
  return runs.some((r) => /^[0+]/.test(r) && r.replace(/\D/g, "").length >= 7);
}

/** Control characters (a newline, a tab) become spaces: a search key is one line of text. */
const oneLine = (s: string): string => s.replace(/\p{Cc}+/gu, " ").replace(/\s+/g, " ").trim();

const letters = (s: string): number => (s.match(/\p{L}/gu) ?? []).length;

/**
 * The tool's arguments as one lookup, or the reason they cannot be one. Pure: a refusal costs no upstream call.
 * Empty strings count as absent.
 */
export function parseInput(args: { tax_id?: string; name?: string; town?: string }): Lookup | InputError {
  const taxId = oneLine(args.tax_id ?? "");
  const name = oneLine(args.name ?? "");
  const town = oneLine(args.town ?? "");

  if (taxId && (name || town)) {
    return {
      code: "mixed_parameters",
      message: "Send either tax_id alone, or name together with town, not both.",
      next_action: "Call the tool again with only tax_id, or with only name and town.",
    };
  }
  if (taxId) {
    const cui = taxId.includes("@") ? null : normalizeTaxId(taxId);
    if (!cui) {
      return {
        code: "invalid_tax_id",
        message: `tax_id must be a Romanian tax id (CUI): 2 to 10 digits, with or without RO in front. ${NOT_PHONE_OR_EMAIL}`,
        next_action: "Ask the person for the tax id exactly as it appears on the business's registration documents, or search by name and town.",
      };
    }
    return { by: "tax_id", tax_id: cui };
  }
  if (!name && !town) {
    return {
      code: "missing_parameters",
      message: "Send either tax_id, or name together with town.",
      next_action: "Ask the person for the business's tax id (CUI), or for its name and the town it is registered in.",
    };
  }
  if (!name) {
    return {
      code: "missing_name",
      message: "town is used together with name.",
      next_action: "Call the tool again with the business name as well, or with tax_id alone.",
    };
  }
  if (name.includes("@") || hasPhoneLikeRun(name) || letters(name) < 3 || name.length > 120) {
    return {
      code: "invalid_name",
      message: `name takes only the business name, with at least three letters and at most 120 characters. ${NOT_PHONE_OR_EMAIL}`,
      next_action: "Call the tool again with the business name as registered, or search by tax_id.",
    };
  }
  if (!town) {
    return {
      code: "missing_town",
      message: "A search by name looks in one town: town is required with name.",
      next_action: "Ask the person for the town the business is registered in and call the tool again with name and town.",
    };
  }
  if (town.includes("@") || hasPhoneLikeRun(town) || letters(town) < 2 || town.length > 60) {
    return {
      code: "invalid_town",
      message: `town takes only the name of a Romanian town, at most 60 characters. ${NOT_PHONE_OR_EMAIL}`,
      next_action: "Call the tool again with the town's name, for example Iași, or search by tax_id.",
    };
  }
  return { by: "name", name, town };
}

export function isInputError(x: Lookup | InputError): x is InputError {
  return "code" in x;
}
