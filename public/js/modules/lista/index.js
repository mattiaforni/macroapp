// Lista della spesa condivisa, sul modello di Bring.
// Tessere rossine = da comprare; toccandole diventano verdoline e scendono in "Usati di recente".
// Niente si cancella quando lo compri: lo storico serve a rimettere in lista con un tocco
// e a suggerire mentre scrivi.
//
// Le tessere da comprare stanno divise per reparto, nell'ordine del giro al supermercato.
//
// Collezione: shopping_items { text, detail, done, addedAt, boughtAt, count, reparto?, ean?, prodotto? }
//   done = true  → comprato (sta tra i recenti)
//   done = false → da comprare
//   reparto      → scelto a mano nel foglio Modifica; assente = ricavato dal nome
//   ean, prodotto → voce nata da un codice a barre (components/prodotto.js): la tessera porta il pallino
//                   della fascia dell'indice, che apre la scheda (29/10: prima ci si arrivava solo dai tre
//                   puntini, troppo piccoli, e dal foglio Modifica)
//
// In testata, l'orologio apre la cronologia dei prodotti scansionati (modules/scansioni).
import { el, icon, iconaDa, toast, fascia, vuoto, toDate, fab, fabDoppio, contesto, quanti } from "../../core/ui.js";
import { vaiA } from "../../core/router.js";
import { create, update, remove, watchVisible, VIS } from "../../core/db.js";
import { session } from "../../core/auth.js";
import { openSheet, campo } from "../../components/sheet.js";
import { scansiona, apriProdotto, pallinoIndice, riassunto, aggiornaRiassunti, NOME_FASCIA } from "../../components/prodotto.js";

export const id = "lista";
export const title = "Lista";
export const nav = true;
const navIcon = "lista";
export { navIcon as icon };

/** In testata, a destra: la cronologia dei prodotti scansionati (29/10, richiesta di Mattia). */
export const azioni = () => [el("button.tondo.tondo--piatto", { type: "button", "aria-label": "Prodotti scansionati", title: "Prodotti scansionati",
  onclick: () => vaiA("scansioni") }, icon("orologio"))];

const COLL = "shopping_items";
const RECENTI_VISIBILI = 18;
const CHIAVE_APERTI = "macroapp.lista.recentiAperti";

// L'ordine conta: la prima regola che corrisponde vince. I surgelati vengono prima, e «gelat» solo a
// inizio parola: sennò «verdure surgelate» prendeva l'icona del gelato.
const ICONE = [
  [/surgelat|ghiaccio/, "fiocco"],
  [/pesce|tonno|salmone|merluzz|acciugh|alici|gamber|calamar|cozz|vongol|baccal/, "pesce"],
  [/carne|pollo|manzo|maiale|salsicc|prosciutt|salame|bresaola|tacchino|hamburger|w[uü]rstel|speck|pancetta|macinat|cotolett/, "carne"],
  [/formagg|parmigian|grana|mozzarell|ricott|pecorin|stracchin|gorgonzol|burrata|scamorz/, "formaggio"],
  [/\buov[ao]/, "uovo"],
  [/\bgelat|biscott|cioccolat|dolc|torta|merend|nutella|marmellat|miele|zucchero/, "gelato"],
  [/caff[eè]|\bt[eè]\b|tisan|camomill/, "tazza"],
  [/\bvino|prosecco|spumante/, "vino"],
  [/latte|acqua|succo|bibit|coca|aranciata|birra|olio|aceto|panna|yogurt/, "bottiglia"],
  [/\bpane|panin|focacc|pizza|cracker|grissin|fette biscott|brioche|cornett|piadin/, "pane"],
  [/pasta|riso|farina|spaghett|penne|fusill|cous|orzo|farro|cereal|lievito|pangrattato/, "spiga"],
  [/verdur|insalat|zucchin|carot|pomodor|patat|cipoll|aglio|melanzan|peperon|spinac|broccol|cavol|finocch|sedano|lattuga|rucola|funghi|legum|ceci|fagiol|lenticch|piselli|zucca/, "carota"],
  [/frutt|\bmel[ae]\b|\bper[ae]\b|banan|aranc|limon|kiwi|\buva\b|fragol|\bpesc[ah]e?\b|albicocc|mandarin|ananas|noci|nocciol|mandorl|castagn/, "mela"],
  [/detersiv|sgrassat|candeggin|spugn|sacchett|carta igienica|carta cucina|scottex|ammorbident|piatti|anticalcare/, "spray"],
  [/sapone|shampoo|bagnoschiuma|dentifric|deodorant|crema|assorbent|igien|rasoi/, "goccia"],
  [/basilico|prezzemol|rosmarin|salvia|origano|piant|terriccio|concime|\bsemi\b/, "foglia"],
  [/lampadin|\bpil[ae]\b|batteri/, "lampadina"],
];

// Reparti nell'ordine del giro al supermercato (ipotesi del 25/10, da adattare al negozio di Mattia).
const REPARTI = [
  ["frutta", "Frutta e verdura"],
  ["dispensa", "Pane e dispensa"],
  ["colazione", "Colazione e dolci"],
  ["carne", "Carne e pesce"],
  ["frigo", "Latticini e uova"],
  ["surgelati", "Surgelati"],
  ["bevande", "Bevande"],
  ["casa", "Casa e persona"],
  ["altro", "Altro"],
];
const NOME_REPARTO = Object.fromEntries(REPARTI);

// Dal nome al reparto. Anche qui vince la prima regola: i surgelati prima di tutto (verdure surgelate,
// gelato), la carne prima della dispensa (tonno), i latticini prima delle bevande (latte).
const REGOLE_REPARTO = [
  [/surgelat|\bgelat|ghiacci/, "surgelati"],
  [/pesce|tonno|salmone|merluzz|acciugh|alici|gamber|calamar|cozz|vongol|baccal|carne|pollo|manzo|maiale|salsicc|prosciutt|salame|bresaola|tacchino|hamburger|w[uü]rstel|speck|pancetta|macinat|cotolett/, "carne"],
  [/formagg|parmigian|grana|mozzarell|ricott|pecorin|stracchin|gorgonzol|burrata|scamorz|\buov[ao]|\blatte\b|yogurt|panna|burro/, "frigo"],
  [/verdur|insalat|zucchin|carot|pomodor|patat|cipoll|aglio|melanzan|peperon|spinac|broccol|cavol|finocch|sedano|lattuga|rucola|funghi|zucca|frutt|\bmel[ae]\b|\bper[ae]\b|banan|\baranc(?:e|ia)\b|limon|kiwi|\buva\b|fragol|\bpesc[ah]e?\b|albicocc|mandarin|ananas|basilico|prezzemol|rosmarin|salvia|origano/, "frutta"],
  [/biscott|cioccolat|dolc|torta|merend|nutella|marmellat|miele|zucchero|caff[eè]|\bt[eè]\b|tisan|camomill|brioche|cornett/, "colazione"],
  [/\bpane|panin|focacc|pizza|cracker|grissin|piadin|pasta|riso|farina|spaghett|penne|fusill|cous|orzo|farro|cereal|lievito|pangrattato|\bolio|aceto|\bsale\b|legum|ceci|fagiol|lenticch|piselli|noci|nocciol|mandorl/, "dispensa"],
  [/acqua|succo|bibit|coca|aranciata|birra|\bvino|prosecco|spumante/, "bevande"],
  [/detersiv|sgrassat|candeggin|spugn|sacchett|carta igienica|carta cucina|scottex|ammorbident|piatti|anticalcare|sapone|shampoo|bagnoschiuma|dentifric|deodorant|crema|assorbent|igien|rasoi|lampadin|\bpil[ae]\b|batteri/, "casa"],
];
const repartoDaNome = (text, detail) => iconaDa(`${text} ${detail || ""}`, REGOLE_REPARTO, "altro");
const repartoDi = (it) => (NOME_REPARTO[it.reparto] ? it.reparto : repartoDaNome(it.text, it.detail));

const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const quando = (it, campo) => toDate(it[campo])?.getTime() || toDate(it.createdAt)?.getTime() || Date.now();

/** "pesce: spada" o "pesce (spada)" → { text: "Pesce", detail: "spada" } */
function parseVoce(raw) {
  let text = raw.trim(), detail = "";
  const m = text.match(/^(.*?)\s*(?::\s*|\((.*)\)\s*$)(.*)$/);
  if (m && (m[2] || m[3])) { text = m[1]; detail = (m[2] || m[3]).trim(); }
  return { text: cap(text.trim()), detail };
}

/** Aggiunge una o più voci ("latte, uova; pane"). Usata anche dal diario. */
export function aggiungiVoci(raw, items = []) {
  const parti = String(raw).split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
  let nuove = 0;
  for (const p of parti) {
    aggiungiVoce(parseVoce(p), items);
    nuove++;
  }
  return nuove;
}

/** Una voce già divisa in nome e dettaglio (dalla Cucina, 29/11: «Farina», «300 g»): rimessa in lista se c'è già. */
export function aggiungiVoce({ text, detail = "" }, items = []) {
  text = cap(String(text || "").trim());
  if (!text) return;
  const esistente = items.find((i) => norm(i.text) === norm(text));
  if (esistente) {
    update(COLL, esistente.id, { done: false, addedAt: new Date(), addedBy: session.user.uid, ...(detail ? { detail } : {}) });
  } else {
    create(COLL, { text, detail, done: false, addedAt: new Date(), addedBy: session.user.uid, count: 0 }, VIS.SHARED);
  }
}

/**
 * Voce dalla scheda di un prodotto (scansione): { ean, scheda, nome, preso }. Il nome è il tipo di
 * prodotto («Spaghetti»); la marca va nel dettaglio; ean e riassunto restano nella voce. Se una voce
 * con quel nome c'è già (o `voce` è data), si aggiorna quella; `preso` la mette tra i comprati.
 */
export function inserisciProdotto({ ean, scheda, nome, preso }, items, voce = null) {
  const esistente = voce || items.find((i) => norm(i.text) === norm(nome));
  const uid = session.user.uid;
  const dettaglio = scheda?.trovato ? (scheda.marca || (norm(scheda.nome) !== norm(nome) ? scheda.nome : "")) || "" : null;
  const campi = { text: nome, ean, prodotto: riassunto(scheda) };
  // Un cosmetico va in «Casa e persona» anche se il nome non lo dice («Gel doccia», «Balsamo»).
  if (scheda?.tipo === "beauty" && !esistente?.reparto) campi.reparto = "casa";
  if (dettaglio) campi.detail = dettaglio;
  const stato = preso
    ? { done: true, boughtAt: new Date(), doneBy: uid, count: (esistente?.count || 0) + 1 }
    : { done: false, addedAt: new Date(), addedBy: uid };
  if (esistente) update(COLL, esistente.id, { ...campi, ...stato });
  else create(COLL, { detail: "", count: 0, ...campi, ...stato }, VIS.SHARED);
  toast(preso ? `${nome} preso` : `${nome} in lista`);
}

/** Scansiona un codice e apre la scheda con le azioni della lista. `voce` = voce da collegare. */
export async function scansionaInLista(getItems, voce = null) {
  const ean = await scansiona();
  if (!ean) return;
  await apriProdotto(ean, { scansione: true, inLista: (r) => inserisciProdotto(r, getItems(), voce), voci: getItems(), nomeIniziale: voce?.text || "" });
}

/** La scheda del prodotto di una voce, con «Preso» / «Da comprare» per quella voce. */
export function apriProdottoDi(it, getItems) {
  return apriProdotto(it.ean, { inLista: (r) => inserisciProdotto(r, getItems(), it), voci: getItems(), nomeIniziale: it.text });
}

/** Tessera: toccarla compra o rimette in lista; il pallino in alto a sinistra apre la scheda del prodotto, i tre
 *  puntini in alto a destra il foglio Modifica. Pallino e puntini restano piccoli, ma si toccano in un angolo largo. */
function tessera(it, { verde, onTap, onAltro, onProdotto }) {
  const nomeIcona = iconaDa(`${it.text} ${it.detail || ""}`, ICONE, null);
  const pallino = pallinoIndice(it.prodotto?.fascia);
  return el("div.tessera", { class: verde ? "tessera--verde" : "", role: "button", tabindex: "0", onclick: onTap,
      onkeydown: (e) => { if (e.key === "Enter") onTap(); } },
    pallino && onProdotto && it.ean
      ? el("button.tessera__indice", { type: "button", "aria-label": `Scheda del prodotto: ${pallino.getAttribute("aria-label")}`,
          onclick: (e) => { e.stopPropagation(); onProdotto(); } }, pallino)
      : pallino ? el("span.tessera__indice", {}, pallino) : null,
    nomeIcona ? icon(nomeIcona) : el("span.iniziale", {}, (it.text || "?").charAt(0).toUpperCase()),
    el("b", {}, it.text),
    it.detail ? el("small", {}, it.detail) : null,
    onAltro ? el("button.altro", { type: "button", "aria-label": "Modifica", onclick: (e) => { e.stopPropagation(); onAltro(); } }, icon("punti")) : null,
  );
}

function apriModifica(it, getItems) {
  const nome = el("input", { value: it.text, autofocus: true, enterkeyhint: "next" });
  const dett = el("input", { value: it.detail || "", placeholder: "es. surgelate, 1 kg, della marca…", enterkeyhint: "done" });
  nome.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); dett.focus(); } });
  dett.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sheet.confirm(); } });

  // Reparto: preselezionato quello attuale. Si salva solo se lo tocchi, e solo se diverso da quello
  // che si ricava dal nome: così una voce corretta a mano resta lì anche quando torna in lista.
  let reparto = repartoDi(it);
  let toccato = false;
  const reparti = el("div.segmenti", { style: "flex-wrap:wrap;padding-top:6px" });
  const disegnaReparti = () => reparti.replaceChildren(...REPARTI.map(([k, n]) => el("button.pillola", {
    type: "button", class: k === reparto ? "on" : "", onclick: () => { reparto = k; toccato = true; disegnaReparti(); },
  }, n)));
  disegnaReparti();

  // Voce nata da un codice a barre: la riga apre la scheda del prodotto (indice, additivi…). In cima al foglio.
  const p = it.prodotto;
  const prodotto = it.ean ? el("div.riga", { role: "button", tabindex: "0", onclick: () => apriProdottoDi(it, getItems) },
    pallinoIndice(p?.fascia) || el("span.indice-pallino"),
    el("div.testo", {}, el("b", {}, p?.nome || "Prodotto scansionato"),
      el("span", {}, [p?.marca, p?.indice != null ? `${p.indice} · ${NOME_FASCIA[p.fascia]}` : "senza indice"].filter(Boolean).join(" · "))),
    icon("freccia", "freccia-riga")) : null;

  const sheet = openSheet({
    title: "Modifica",
    body: [
      prodotto ? el("div", { style: "margin-top:10px" }, el("label.etichetta-campo", {}, "Prodotto"), prodotto) : null,
      campo("Nome", nome),
      campo("Dettaglio", dett),
      campo("Reparto", reparti),
      el("div.foglio__piede", {},
        el("button.btn.btn--pericolo", { onclick: () => { remove(COLL, it.id); sheet.close(); toast(`${it.text} eliminato`); } },
          icon("cestino"), "Elimina"),
        el("button.btn", { type: "button", onclick: () => scansionaInLista(getItems, it) }, icon("codice"), it.ean ? "Riscansiona" : "Scansiona"),
      ),
    ],
    onConfirm: () => {
      if (!nome.value.trim()) return false;
      const text = cap(nome.value.trim()), detail = dett.value.trim();
      const campi = { text, detail };
      if (toccato) campi.reparto = reparto === repartoDaNome(text, detail) ? null : reparto;
      update(COLL, it.id, campi);
    },
  });
}

/**
 * Foglio "Mi serve": scrivi e premi Invio per aggiungere (il foglio resta aperto per la voce
 * dopo); sotto, le cose comprate di solito, da toccare per rimetterle in lista.
 */
function apriMiServe(getItems) {
  const input = el("input.linea-input", { placeholder: "Cosa ti serve?", autofocus: true, enterkeyhint: "enter",
    autocomplete: "off", "aria-label": "Aggiungi alla lista", style: "font-size:20px" });
  const aggiunte = el("div.segmenti", { style: "flex-wrap:wrap;padding-top:6px" });
  const sugg = el("div");

  function aggiungi() {
    const testo = input.value.trim();
    if (!testo) return;
    aggiungiVoci(testo, getItems());
    testo.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean)
      .forEach((x) => aggiunte.append(el("span.pillola.on", {}, icon("spunta"), parseVoce(x).text)));
    input.value = "";
    setTimeout(disegna, 60);
  }

  function disegna() {
    const items = getItems();
    const q = norm(input.value);
    const inLista = new Set(items.filter((i) => !i.done).map((i) => norm(i.text)));
    const candidati = items.filter((i) => i.done && !inLista.has(norm(i.text)));
    const scelti = q
      ? candidati.filter((i) => norm(i.text).includes(q))
          .sort((a, b) => (norm(b.text).startsWith(q) - norm(a.text).startsWith(q)) || ((b.count || 0) - (a.count || 0)))
      : candidati.sort((a, b) => (b.count || 0) - (a.count || 0) || quando(b, "boughtAt") - quando(a, "boughtAt"));
    const mostra = scelti.slice(0, 12);
    sugg.replaceChildren(...[
      mostra.length ? fascia(q ? "Già comprati" : "Compri spesso") : null,
      mostra.length ? el("div.tessere", {}, ...mostra.map((it) => tessera(it, {
        verde: true,
        onTap: () => {
          update(COLL, it.id, { done: false, addedAt: new Date(), addedBy: session.user.uid });
          aggiunte.append(el("span.pillola.on", {}, icon("spunta"), it.text));
          input.value = ""; input.focus();
          setTimeout(disegna, 60);
        },
      }))) : null,
    ].filter(Boolean));
  }

  input.addEventListener("input", disegna);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); aggiungi(); } });
  disegna();

  openSheet({
    title: "Mi serve",
    body: [
      el("div.campo", { style: "margin-top:14px" }, input),
      el("p.meta", {}, "Invio aggiunge e resta qui per la prossima. Più voci insieme con la virgola; il dettaglio dopo i due punti (pesce: spada)."),
      aggiunte,
      sugg,
    ],
    onConfirm: () => { aggiungi(); },
    confirmLabel: "Fatto",
    // Codice a barre: la scheda del prodotto (Open Food Facts) e da lì «Preso» o «Da comprare».
    azioni: [el("button.btn", { type: "button", onclick: () => scansionaInLista(getItems) }, icon("codice"), "Scansiona")],
  });
}

export function mount(container) {
  let items = [];
  let recentiAperti = true;
  let mostraTutti = false;
  try { recentiAperti = localStorage.getItem(CHIAVE_APERTI) !== "0"; } catch (e) {}

  const daComprare = el("div");
  const recenti = el("div");
  const piu = fab("Aggiungi alla lista", () => apriMiServe(() => items));
  // Scansiona subito, senza passare da «Mi serve» (29/10, richiesta di Mattia): sopra il +.
  const scansionaFab = el("button.fab.fab--sopra", { type: "button", "aria-label": "Scansiona un prodotto", title: "Scansiona un prodotto",
    onclick: () => scansionaInLista(() => items) }, icon("codice"));
  const lasciaDoppio = fabDoppio();
  contesto(container, ""); // il posto della riga di contesto c'è da subito

  function compra(it) {
    update(COLL, it.id, { done: true, boughtAt: new Date(), doneBy: session.user.uid, count: (it.count || 0) + 1 });
    toast(`${it.text} preso`, { azione: { label: "Annulla", fn: () => update(COLL, it.id, { done: false }) } });
  }

  function rimetti(it) {
    update(COLL, it.id, { done: false, addedAt: new Date(), addedBy: session.user.uid });
  }

  function render() {
    const da = items.filter((i) => !i.done).sort((a, b) => quando(a, "addedAt") - quando(b, "addedAt"));
    const fatti = items.filter((i) => i.done).sort((a, b) => quando(b, "boughtAt") - quando(a, "boughtAt"));
    contesto(container, da.length ? `${quanti(da.length, "una cosa", "cose")} da comprare` : "niente da comprare"); // riga di contesto (1/12)

    // Un gruppo per reparto, nell'ordine del giro; dentro, nell'ordine in cui le voci sono state aggiunte.
    const perReparto = new Map(REPARTI.map(([k]) => [k, []]));
    for (const it of da) perReparto.get(repartoDi(it)).push(it);
    daComprare.replaceChildren(...(da.length
      ? [...perReparto].filter(([, voci]) => voci.length).map(([k, voci]) => el("section.reparto", { "aria-label": NOME_REPARTO[k] },
          el("div.reparto__nome", {}, el("span", {}, NOME_REPARTO[k])),
          el("div.tessere", {}, ...voci.map((it) => tessera(it, { onTap: () => compra(it), onAltro: () => apriModifica(it, () => items), onProdotto: () => apriProdottoDi(it, () => items) }))),
        ))
      : [vuoto("Niente da comprare", "Tocca + per aggiungere, oppure una voce tra quelle usate di recente.")]));

    if (!fatti.length) { recenti.replaceChildren(); return; }
    const visibili = mostraTutti ? fatti : fatti.slice(0, RECENTI_VISIBILI);
    recenti.replaceChildren(...[
      fascia("Usati di recente", el("button", {
        onclick: () => {
          recentiAperti = !recentiAperti;
          try { localStorage.setItem(CHIAVE_APERTI, recentiAperti ? "1" : "0"); } catch (e) {}
          render();
        },
      }, recentiAperti ? "Nascondi" : `Mostra (${fatti.length})`)),
      recentiAperti ? el("div.tessere", {}, ...visibili.map((it) => tessera(it, { verde: true, onTap: () => rimetti(it), onAltro: () => apriModifica(it, () => items), onProdotto: () => apriProdottoDi(it, () => items) }))) : null,
      recentiAperti && fatti.length > RECENTI_VISIBILI
        ? el("p", { style: "text-align:center;margin-top:10px" },
            el("button.btn.btn--piatto", { onclick: () => { mostraTutti = !mostraTutti; render(); } }, mostraTutti ? "Mostra meno" : `Tutti i ${fatti.length}`))
        : null,
    ].filter(Boolean));
  }

  container.append(daComprare, recenti, piu, scansionaFab);
  // Pallini calcolati con un modello dell'indice più vecchio: si aggiornano poco dopo l'apertura.
  let rilettura = null;
  const stop = watchVisible(COLL, { order: ["createdAt", "asc"] }, (docs) => {
    items = docs;
    render();
    if (!rilettura) rilettura = setTimeout(() => aggiornaRiassunti(items, (it, r) => update(COLL, it.id, { prodotto: r })), 1200);
  });
  // Scorciatoie dell'icona dell'app (14/11, manifest.json): #/lista/nuova apre «Mi serve», #/lista/scansiona la fotocamera.
  const scorciatoia = location.hash.match(/^#\/lista\/(nuova|scansiona)/)?.[1];
  if (scorciatoia) {
    history.replaceState(history.state, "", "#/lista");
    setTimeout(() => (scorciatoia === "nuova" ? apriMiServe(() => items) : scansionaInLista(() => items)), 0);
  }
  return () => { stop(); clearTimeout(rilettura); piu.remove(); scansionaFab.remove(); lasciaDoppio(); };
}
