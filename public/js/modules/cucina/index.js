// Cucina (29/11, richiesta di Mattia): le ricette della casa, con le dosi che si adattano come nella ricetta nativa
// della chat di Claude. Le ricette arrivano soprattutto dalla chat (connettore, `proponi` di tipo «ricetta»: una
// proposta da confermare) e si scrivono o correggono anche qui.
//
// recipes { nome, descrizione, porzioni, ingredienti [{ id, nome, quantita, unita }], passi [{ titolo, testo, secondi }],
//           note, fonte? } — conti e formato in core/ricette.js.
//
// Foglio di lettura: le porzioni (− e +) moltiplicano tutte le dosi; toccando una dose la si scrive a mano («ho 300 g
// di farina») e il resto della ricetta la segue; le dosi adattate compaiono anche dentro i passi; un passo con un
// tempo ha il suo conto alla rovescia; «In lista» mette gli ingredienti nella lista della spesa con le dosi adattate.
// Finché il foglio è aperto lo schermo resta acceso. L'adattamento scelto resta sul telefono, ricetta per ricetta.
import { el, icon, toast, fascia, vuoto, fab, sceltaVisibilita } from "../../core/ui.js";
import { create, update, remove, watchVisible, readVisible, leggiUno, VIS } from "../../core/db.js";
import { session } from "../../core/auth.js";
import { richiestaPer } from "../../core/router.js";
import { openSheet, campo } from "../../components/sheet.js";
import { aggiungiVoce } from "../lista/index.js";
import {
  componi, dose, pezziPasso, ingredienteInFrase, rigaIngrediente, rigaPasso, leggiNumero, porzioniPer, tempoTotale,
  durataBreve, orologio, vociPerLista, ricettaTrovata,
} from "../../core/ricette.js";

export const id = "cucina";
export const title = "Cucina";
export const nav = false; // dal menu a sinistra; chi vuole la mette nella barra in basso
const navIcon = "forchetta";
export { navIcon as icon };

const COLL = "recipes";
const CHIAVE_FATTORI = "macroapp.cucina.fattori"; // { idRicetta: fattore } scelto su questo telefono

function fattori() { try { return JSON.parse(localStorage.getItem(CHIAVE_FATTORI) || "{}") || {}; } catch (e) { return {}; } }
function ricordaFattore(rid, f) {
  try {
    const tutti = fattori();
    if (Math.abs(f - 1) < 1e-6) delete tutti[rid]; else tutti[rid] = f;
    localStorage.setItem(CHIAVE_FATTORI, JSON.stringify(tutti));
  } catch (e) {}
}

// ───────────── Conti alla rovescia ─────────────
// Restano accesi anche chiudendo il foglio (si cucina facendo altro): alla fine un avviso, la vibrazione e, se le
// notifiche sono attive su questo telefono, una notifica.
const conti = new Map(); // «ricetta:passo» → { fine, cosa, timer }

function finito(chiave, cosa) {
  conti.delete(chiave);
  toast(`Tempo finito: ${cosa}`, { ms: 8000 });
  try { navigator.vibrate?.([300, 150, 300, 150, 300]); } catch (e) {}
  try {
    if (window.Notification?.permission === "granted") {
      navigator.serviceWorker?.ready.then((reg) => reg.showNotification("Tempo finito", { body: cosa, tag: `cucina-${chiave}` })).catch(() => {});
    }
  } catch (e) {}
}
function avviaConto(chiave, secondi, cosa) {
  fermaConto(chiave);
  conti.set(chiave, { fine: Date.now() + secondi * 1000, cosa, timer: setTimeout(() => finito(chiave, cosa), secondi * 1000) });
}
function fermaConto(chiave) {
  const c = conti.get(chiave);
  if (c) { clearTimeout(c.timer); conti.delete(chiave); }
}

// ───────────── Lettura ─────────────

/** Cosa dice la riga di una ricetta sotto il nome: «4 porzioni · 8 ingredienti · 35 min». */
export function sottoRicetta(r) {
  const tempo = tempoTotale(r);
  return [`${r.porzioni || 4} ${Number(r.porzioni) === 1 ? "porzione" : "porzioni"}`, `${(r.ingredienti || []).length} ingredienti`,
    tempo ? durataBreve(tempo) : null, r.visibility === VIS.PRIVATE ? "solo tu" : null].filter(Boolean).join(" · ");
}

/** Foglio di lettura di una ricetta, con le dosi adattate. */
export function apriLettura(r) {
  const base = Number(r.porzioni) || 4;
  let fattore = Number(fattori()[r.id]) > 0 ? Number(fattori()[r.id]) : 1;
  let inModifica = null; // id dell'ingrediente di cui si sta scrivendo la dose
  const corpo = el("div.ricetta");

  function scegli(f) {
    if (!(f > 0) || !Number.isFinite(f)) return;
    fattore = Math.min(Math.max(f, 0.05), 50);
    ricordaFattore(r.id, fattore);
    inModifica = null;
    disegna();
  }
  // − e +: alla porzione intera prima o dopo (da 2,4 porzioni: 2 e 3).
  const porzioni = () => base * fattore;
  const meno = () => scegli(Math.max(1, Math.ceil(porzioni() - 1 - 1e-6)) / base);
  const piu = () => scegli(Math.floor(porzioni() + 1 + 1e-6) / base);

  function rigaIngr(i) {
    const d = dose(i.quantita, i.unita, fattore);
    if (inModifica === i.id) {
      // La dose che hai, nell'unità in cui è scritta la ricetta: il resto la segue.
      const valore = String(Math.round(i.quantita * fattore * 100) / 100).replace(".", ",");
      const input = el("input.ingrediente__campo", { value: valore, inputmode: "decimal", enterkeyhint: "done", "aria-label": `Quanto ${i.nome} hai` });
      // Una volta sola (Invio toglie il campo, e togliendolo arriva anche il blur); una dose non toccata non cambia niente.
      let fatto = false;
      const conferma = () => {
        if (fatto) return;
        fatto = true;
        const n = leggiNumero(input.value);
        if (n && input.value.trim() !== valore) scegli(n / i.quantita); else { inModifica = null; disegna(); }
      };
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); conferma(); } });
      input.addEventListener("blur", conferma);
      setTimeout(() => { input.focus(); input.select(); }, 0);
      return el("div.ingrediente.ingrediente--scrive", {}, el("div.ingrediente__dose", {}, input, i.unita ? el("small", {}, i.unita) : null),
        el("div.ingrediente__nome", {}, i.nome, el("small", {}, "scrivi quanto ne hai: le altre dosi seguono")));
    }
    return el("div.ingrediente", {},
      d.testo
        ? el("button.ingrediente__dose", { type: "button", "aria-label": `${d.testo} di ${i.nome}: cambia la dose`, onclick: () => { inModifica = i.id; disegna(); } },
          el("b.display", {}, d.numero), d.unita ? el("small", {}, d.unita) : null)
        : el("div.ingrediente__dose"),
      el("div.ingrediente__nome", {}, i.nome));
  }

  function passo(p, n) {
    const chiave = `${r.id}:${n}`;
    const testo = el("p.passo__testo", {}, ...pezziPasso(p.testo, r.ingredienti).map((x) => {
      if (typeof x === "string") return x;
      const f = ingredienteInFrase(x.ingrediente, fattore);
      return f.dose ? [el("b", {}, f.dose), ` ${f.nome}`] : f.nome;
    }));
    let tempo = null;
    if (p.secondi) {
      tempo = el("button.pillola.passo__tempo", { type: "button", "data-conto": chiave, "data-secondi": p.secondi,
        onclick: () => { if (conti.has(chiave)) fermaConto(chiave); else avviaConto(chiave, p.secondi, `${r.nome}${p.titolo ? `, ${p.titolo.toLowerCase()}` : ` · passo ${n + 1}`}`); segna(); } },
      icon("orologio"), el("span"));
    }
    return el("div.passo", {},
      el("div.passo__numero", {}, el("b.display", {}, String(n + 1))),
      el("div.passo__corpo", {}, p.titolo ? el("div.passo__titolo", {}, p.titolo) : null, testo, tempo));
  }

  // I conti accesi: il tempo che resta sulla pillola, aggiornato finché il foglio è aperto.
  function segna() {
    corpo.querySelectorAll("[data-conto]").forEach((b) => {
      const c = conti.get(b.dataset.conto);
      b.classList.toggle("on", !!c);
      b.lastChild.textContent = c ? orologio((c.fine - Date.now()) / 1000) : durataBreve(Number(b.dataset.secondi));
      b.setAttribute("aria-label", c ? "Ferma il conto alla rovescia" : "Avvia il conto alla rovescia");
    });
  }

  function disegna() {
    const adattata = Math.abs(fattore - 1) > 1e-6;
    corpo.replaceChildren(...[
      r.descrizione ? el("p.ricetta__descrizione", {}, r.descrizione) : null,
      el("div.ricetta__porzioni", {},
        // «torna a 6» sta a sinistra, sotto l'etichetta: − e + non si spostano mai sotto il dito.
        el("div.ricetta__etichetta", {},
          el("span.etichetta-campo", {}, "Porzioni"),
          adattata ? el("button.ricetta__originali", { type: "button", onclick: () => scegli(1) }, `torna a ${base}`) : null),
        el("button.tondo", { type: "button", "aria-label": "Una porzione in meno", disabled: porzioni() <= 1 + 1e-6, onclick: meno }, icon("meno")),
        el("b.display.ricetta__quante", {}, porzioniPer(base, fattore)),
        el("button.tondo", { type: "button", "aria-label": "Una porzione in più", onclick: piu }, icon("piu")),
      ),
      (r.ingredienti || []).length ? fascia("Ingredienti") : null,
      (r.ingredienti || []).length ? el("div.ricetta__ingredienti", {}, ...r.ingredienti.map(rigaIngr)) : null,
      (r.passi || []).length ? fascia("Preparazione") : null,
      ...(r.passi || []).map(passo),
      r.note ? fascia("Note") : null,
      r.note ? el("p.ricetta__note", {}, r.note) : null,
      !(r.ingredienti || []).length && !(r.passi || []).length ? el("p.meta", { style: "margin-top:18px" }, "Ancora senza ingredienti né passi: tocca Modifica per scriverli.") : null,
    ].filter(Boolean));
    segna();
  }

  async function inLista() {
    const voci = vociPerLista(r, fattore);
    if (!voci.length) { toast("Nessun ingrediente da mettere in lista"); return; }
    const items = await readVisible("shopping_items", { order: ["createdAt", "asc"] });
    for (const v of voci) aggiungiVoce(v, items);
    toast(`${voci.length} ${voci.length === 1 ? "ingrediente" : "ingredienti"} in lista`);
  }

  disegna();
  const sheet = openSheet({
    title: r.nome || "Ricetta",
    body: [
      corpo,
      el("div.foglio__piede", {},
        el("button.btn", { type: "button", onclick: inLista }, icon("lista"), "In lista"),
        el("button.btn.btn--pericolo", { type: "button", "aria-label": "Elimina ricetta", onclick: () => { sheet.close(); elimina(r); } }, icon("cestino")),
      ),
    ],
    confirmLabel: "Modifica",
    onConfirm: () => { apriRicetta(r); }, // il foglio di modifica prende il posto di questo
  });

  // Schermo acceso mentre si cucina, e i conti aggiornati; tutto si ferma quando il foglio si chiude.
  let veglia = null;
  const prendi = async () => { try { veglia = await navigator.wakeLock?.request("screen"); } catch (e) { veglia = null; } };
  const suVisibile = () => { if (document.visibilityState === "visible" && (!veglia || veglia.released)) prendi(); };
  prendi();
  document.addEventListener("visibilitychange", suVisibile);
  const giro = setInterval(() => {
    if (sheet.aperto()) { segna(); return; }
    clearInterval(giro);
    document.removeEventListener("visibilitychange", suVisibile);
    try { veglia?.release?.(); } catch (e) {}
  }, 500);
  return sheet;
}

function elimina(r) {
  remove(COLL, r.id);
  ricordaFattore(r.id, 1);
  const { id: _id, ownerUid, householdId, visibility, createdAt, updatedAt, ...dati } = r;
  toast("Ricetta eliminata", { ms: 5000, azione: { label: "Annulla", fn: () => create(COLL, dati, visibility || VIS.SHARED) } });
}

// ───────────── Scrittura ─────────────

/**
 * Foglio per scrivere o correggere una ricetta. Invio sul nome salva (è l'unico campo obbligatorio). Ingredienti uno
 * per riga («200 g farina», «2 uova», «sale»); passi uno per riga, con «Titolo: » davanti se serve, un ingrediente tra
 * graffe per vederne la dose adattata e il tempo letto dal testo («cuoci 10 minuti»).
 */
export function apriRicetta(esistente = null, prefill = {}) {
  const r = esistente || prefill;
  let visibility = esistente?.visibility || (session.householdId ? VIS.SHARED : VIS.PRIVATE);
  const nome = el("input.nota__titolo-campo", { value: r.nome || "", placeholder: "Nome della ricetta", autofocus: true, enterkeyhint: "done", autocomplete: "off" });
  const porzioni = el("input", { value: String(r.porzioni || 4), inputmode: "numeric", autocomplete: "off" });
  const descrizione = el("textarea", { rows: 1, placeholder: "Una riga per riconoscerla (facoltativa)" }, r.descrizione || "");
  const ingredienti = el("textarea", { rows: 4, placeholder: "Uno per riga:\n200 g farina\n2 uova\nsale" }, (r.ingredienti || []).map(rigaIngrediente).join("\n"));
  const passi = el("textarea", { rows: 4, placeholder: "Un passo per riga" }, (r.passi || []).map((p) => rigaPasso(p, r.ingredienti).replace(/\s*\n\s*/g, " ")).join("\n"));
  const note = el("textarea", { rows: 1, placeholder: "Consigli, varianti (facoltative)" }, r.note || "");
  descrizione.style.minHeight = note.style.minHeight = "0";

  const sheet = openSheet({
    title: esistente ? "Modifica ricetta" : "Nuova ricetta",
    body: [
      el("div.campo", { style: "margin-top:14px" }, nome),
      campo("Porzioni", porzioni),
      campo("Ingredienti", ingredienti),
      campo("Preparazione", passi),
      el("p.meta.ricetta__aiuto", {}, "Un passo per riga. Tra graffe il nome di un ingrediente, {farina}, mostra la sua dose adattata; un tempo scritto nel passo («cuoci 10 minuti») diventa il conto alla rovescia."),
      campo("Descrizione", descrizione),
      campo("Note", note),
      session.householdId ? el("div.campo", {}, el("label", {}, "Visibilità"), sceltaVisibilita(visibility, (v) => { visibility = v; })) : null,
      esistente ? el("div.foglio__piede", {},
        el("button.btn.btn--pericolo", { type: "button", onclick: () => { sheet.close(); elimina(esistente); } }, icon("cestino"), "Elimina"),
      ) : null,
    ].filter(Boolean),
    onConfirm: () => {
      const dati = componi({
        nome: nome.value, porzioni: porzioni.value, descrizione: descrizione.value, note: note.value,
        ingredienti: ingredienti.value.split("\n"), passi: passi.value.split("\n"),
      }, esistente);
      if (!dati.nome) { nome.focus(); return false; }
      if (esistente) {
        // Dosi di base cambiate: l'adattamento scelto prima non vale più.
        if (dati.porzioni !== esistente.porzioni) ricordaFattore(esistente.id, 1);
        update(COLL, esistente.id, { ...dati, visibility });
        toast("Ricetta aggiornata");
      } else {
        create(COLL, dati, visibility);
        toast("Ricetta aggiunta");
      }
    },
  });
  nome.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sheet.confirm(); } });
  return sheet;
}

// ───────────── Pagina ─────────────

export function mount(container) {
  let ricette = [];
  let arrivate = false; // prima dei dati la pagina tace (mai «vuoto» di passaggio)
  let filtro = "";
  const chiesta = richiestaPer(id); // «ricetta:<id>» da Chiedi
  if (chiesta?.startsWith("ricetta:")) {
    const rid = chiesta.slice("ricetta:".length);
    setTimeout(async () => { const r = await leggiUno(COLL, rid); if (r) apriLettura(r); else toast("La ricetta non c'è più"); }, 0);
  }

  const cerca = el("input.linea-input", { type: "search", placeholder: "Cerca: nome o ingrediente", style: "margin-top:14px", hidden: true,
    oninput: (e) => { filtro = e.target.value; render(); } });
  const elenco = el("div");
  const piu = fab("Nuova ricetta", () => apriRicetta());

  const riga = (r) => el("div.riga", { "data-id": r.id, onclick: () => apriLettura(r) },
    el("div.pallino", {}, icon("forchetta")),
    el("div.testo", {}, el("b", {}, r.nome || "Ricetta senza nome"), el("span", {}, sottoRicetta(r)),
      r.descrizione ? el("span", {}, r.descrizione) : null),
    icon("freccia", "riga__freccia"));

  function render() {
    if (!arrivate) { elenco.replaceChildren(); return; }
    cerca.hidden = ricette.length < 6 && !filtro; // con poche ricette la ricerca non serve
    const viste = ricette.filter((r) => ricettaTrovata(r, filtro)).sort((a, b) => (a.nome || "").localeCompare(b.nome || ""));
    if (!viste.length) {
      elenco.replaceChildren(filtro
        ? vuoto("Nessuna ricetta", `Niente per «${filtro}».`)
        : vuoto("Ancora nessuna ricetta", "Tocca + per scriverne una, o chiedi a Claude in chat di mandarla qui: arriva tra le azioni da confermare."));
      return;
    }
    elenco.replaceChildren(...viste.map(riga));
  }

  container.append(cerca, elenco, piu);
  const stop = watchVisible(COLL, {}, (docs) => { ricette = docs; arrivate = true; render(); });
  return () => { stop(); piu.remove(); };
}
