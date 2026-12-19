/** Upstream answers shaped like GET /api/agent/firme, with placeholder businesses. */

export const OK_BY_TAX_ID = {
  ok: true,
  cautat: { dupa: "cui", cui: "9999999994" },
  rezultate: [
    {
      nume: "Exemplu SRL",
      unde: "Instalator, Iași",
      stare: "libera",
      pagina: "https://vreauestimare.ro/firma/exemplu-srl-iasi/",
      revendica: "https://cont.vreauestimare.ro/revendica/123?src=asistent",
    },
  ],
  urmatorul_pas: "Omul de la firmă deschide în browser linkul din câmpul revendica și arată acolo că pagina e a firmei.",
  ghid: "https://vreauestimare.ro/ghiduri/inscriere-firma/",
};

export const OK_BY_NAME_MIXED = {
  ok: true,
  cautat: { dupa: "nume", nume: "Exemplu", oras: "Iași" },
  rezultate: [
    { nume: "Exemplu Doi SRL", unde: "Electrician, Iași", stare: "are_cont", pagina: "https://vreauestimare.ro/firma/b/", revendica: null },
    { nume: "Exemplu Unu SRL", unde: "Zugrav, Iași", stare: "inactiva_in_registru", pagina: "https://vreauestimare.ro/firma/a/", revendica: null },
    { nume: "Exemplu Trei SRL", unde: "Zidar, Iași", stare: "nu_se_preia_online", pagina: "https://vreauestimare.ro/firma/c/", revendica: null },
  ],
  urmatorul_pas: "Pagina are deja un cont.",
  ghid: "https://vreauestimare.ro/ghiduri/inscriere-firma/",
};

export const OK_EMPTY = {
  ok: true,
  cautat: { dupa: "cui", cui: "9999999994" },
  rezultate: [],
  urmatorul_pas: "Nu am găsit firma după acest CUI.",
  ghid: "https://vreauestimare.ro/ghiduri/inscriere-firma/",
};

/** Answers shaped like the claim routes (POST /api/agent/revendicare and below), with placeholder values. */
export const TICKET = "eyJwdXJwb3NlIjoiYWdlbnRfY2xhaW0ifQ.c2lnbmF0dXJlLXBsYWNlaG9sZGVy";
export const PROOF = "eyJwdXJwb3NlIjoiYWdlbnRfZm91bmQifQ.c2lnbmF0dXJlLXBsYWNlaG9sZGVy";
export const SNIPPET =
  '<a href="https://vreauestimare.ro/firma/exemplu-srl-iasi/?c=VE-AB12CD"><img src="https://cont.vreauestimare.ro/badge/firma/abc.svg" alt="Listat pe VreauEstimare.ro" width="200" height="56"></a>';
const CLAIM_LINK = "https://cont.vreauestimare.ro/revendica/123?src=asistent";

export const START_OPEN = {
  ok: true,
  firma: { nume: "Exemplu SRL", unde: "Instalator, Iași", pagina: "https://vreauestimare.ro/firma/exemplu-srl-iasi/" },
  stare: "libera",
  bilet: TICKET,
  bilet_expira: "2026-12-26T10:00:00.000Z",
  cai: [
    { fel: "email_firma", ce_faci: "Trimite adresa de email a firmei.", cerere: { metoda: "POST", url: "https://cont.vreauestimare.ro/api/agent/revendicare/email" } },
    { fel: "email_domeniu", ce_faci: "Trimite o adresă pe domeniul site-ului firmei.", cerere: {} },
    { fel: "insigna", ce_faci: "Pune codul HTML pe site-ul firmei.", cod_html: SNIPPET, cerere: {} },
    { fel: "whatsapp", doar_omul: true, link: CLAIM_LINK, ce_faci: "Omul de la firmă deschide linkul." },
    { fel: "act_firma", doar_omul: true, link: CLAIM_LINK, ce_faci: "Omul de la firmă încarcă un act." },
  ],
  urmatorul_pas: "Alege unul dintre felurile din cai.",
  ghid: "https://vreauestimare.ro/ghiduri/inscriere-firma/",
};

export const START_TAKEN = {
  ok: true,
  firma: START_OPEN.firma,
  stare: "are_cont",
  urmatorul_pas: "Pagina are deja un cont.",
};

export const SENT = { ok: true, trimis: true, catre: "o***@exemplu.test", tine: "24 de ore", urmatorul_pas: "Omul de la firmă deschide linkul din email." };

export const BADGE_FOUND = {
  ok: true,
  gasita: true,
  pagina_gasita: "https://exemplu.test/contact",
  dovada: PROOF,
  tine: "o oră",
  urmatorul_pas: "Trimite dovada și adresa de email.",
};

export const BADGE_MISSING = { ok: true, gasita: false, motiv: "negasita", urmatorul_pas: "Nu am găsit codul pe pagină." };

/** Answers shaped like the sign-up routes (GET and POST /api/agent/inscriere and below), with placeholder values. */
export const SIGNUP_TICKET = "eyJwdXJwb3NlIjoiYWdlbnRfc2lnbnVwIn0.c2lnbmF0dXJlLXBsYWNlaG9sZGVy";
export const STATUS_TICKET = "eyJwdXJwb3NlIjoiYWdlbnRfc2lnbnVwX3N0YXRlIn0.c2lnbmF0dXJlLXBsYWNlaG9sZGVy";

export const SIGNUP_LISTS = {
  ok: true,
  orase: [{ slug: "iasi", nume: "Iași" }, { slug: "cluj-napoca", nume: "Cluj-Napoca" }],
  domenii: [{ slug: "instalator", nume: "Instalator/Instalații sanitare" }, { slug: "zugrav", nume: "Zugrav/Zugrăveli" }],
};

export const SIGNUP_START = {
  ok: true,
  firma: { cui: "9999999994", nume_oficial: "EXEMPLU NOU SRL", oras: "Iași" },
  campuri: {
    company_name: "obligatoriu: denumirea firmei, cel mult 120 de caractere",
    phone: "obligatoriu: telefonul firmei, cel puțin 7 cifre, cel mult 40 de caractere",
    email: "în corpul cererii, lângă date: adresa de email a omului de la firmă, unde pleacă linkul de confirmare",
  },
  liste: "https://cont.vreauestimare.ro/api/agent/inscriere/liste",
  bilet: SIGNUP_TICKET,
  bilet_expira: "2026-12-20T10:00:00.000Z",
  urmatorul_pas: "Ia localitatea și domeniul din liste, verifică datele, apoi trimite înscrierea.",
  ghid: "https://vreauestimare.ro/ghiduri/inscriere-firma/",
};

export const SIGNUP_DETAILS = {
  company_name: "Exemplu Nou SRL",
  entity_type: "SRL",
  city_slug: "iasi",
  niche_slug: "instalator",
  address: "Strada Exemplu 1, Iași",
  phone: "0700 000 000",
  short_description: "Instalații sanitare și termice pentru case și apartamente.",
};

export const SIGNUP_CHECK_OK = { ok: true, erori: {}, urmatorul_pas: "Datele sunt bune." };

export const SIGNUP_CHECK_INVALID = {
  ok: false,
  cod: "date_invalide",
  eroare: "Unele câmpuri nu sunt bune: vezi erori, câmp cu câmp.",
  erori: { phone: "Telefonul trebuie să aibă cel puțin 7 cifre.", city_slug: "Alege localitatea din listă." },
};

export const SIGNUP_SENT = {
  ok: true,
  trimis: true,
  catre: "o***@exemplu.test",
  tine: "24 de ore",
  bilet_stare: STATUS_TICKET,
  bilet_stare_expira: "2027-01-18T10:00:00.000Z",
  urmatorul_pas: "Omul de la firmă deschide într-un browser linkul din emailul primit.",
};

export const SIGNUP_STATE = { ok: true, stare: "asteapta_confirmarea", urmatorul_pas: "Omul de la firmă deschide linkul din email." };

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}
