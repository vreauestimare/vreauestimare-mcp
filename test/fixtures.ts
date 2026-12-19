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

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}
