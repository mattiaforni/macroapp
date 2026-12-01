// Spese condivise, sul modello di Splitwise.
//
// expenses            { description, amount, paidBy, split: "equal"|"full", date, category,
//                       source: "manual"|"recurring"|"bank"|"agent", type?: "settlement", recurringId? }
// recurring_expenses  { description, amount, paidBy, split, every: "week"|"month"|"year", nextDate, active }
//
// split "equal" = metà a testa; "full" = tutta a carico di chi NON ha pagato.
// Il saldo è la somma, spesa per spesa, di quanto l'altro deve a te (positivo) o tu a lui (negativo).
// Le ricorrenti generano la spesa alla data dovuta, con un id fisso (rec_<id>_<giorno>):
// se entrambi i telefoni ci provano, la seconda volta non succede niente.
// Le uscite lette dalla banca (proposte `expense` con source "bank", solo di chi ha collegato la banca) si confermano
// da qui (7/11, richiesta di Mattia): «Dalla banca» accanto a «Ricorrenti», col numero di quelle da confermare
// accanto; il foglio le elenca come righe di spesa con «Dividi a metà» e «Solo mia», e una riga toccata apre il foglio
// della spesa già compilato, per cambiare importo, data o divisione prima di aggiungerla.
import {
  el, icon, iconaDa, toast, fascia, vuoto, toDate, fmtMoney, parseImporto, meseLungo,
  isoGiorno, stessoGiorno, fmtDate, fab, attesa, colonnaGiorno, contesto, quanti,
} from "../../core/ui.js";
import { create, createWithId, update, remove, watchVisible, readVisible, VIS } from "../../core/db.js";
import { session } from "../../core/auth.js";
import { getHousehold, nomeDi } from "../../core/household.js";
import { openSheet } from "../../components/sheet.js";
import { richiesto, vaiA } from "../../core/router.js";
import { watchPending, accept, reject, segnaAccettata } from "../../components/proposals.js";

export const id = "spese";
export const title = "Spese";
export const nav = true;
const navIcon = "spese";
export { navIcon as icon };

const COLL = "expenses";
const REC = "recurring_expenses";

const CATEGORIE = [
  [/luce|enel|elettric|energia/, "lampadina"],
  [/\bgas\b|metano|gpl|riscaldament|pellet|legna/, "fiamma"],
  [/internet|fibra|wi-?fi|adsl|\btim\b|fastweb|vodafone|iliad|windtre|telefon/, "wifi"],
  [/mutuo|affitto|condomin|\bimu\b|\btari\b|rifiuti/, "casa"],
  [/spes|esselunga|coop|conad|carrefour|lidl|eurospin|\bpam\b|supermerc|mercato|alimentari|forno/, "carrello"],
  [/benzin|carburant|diesel|gasolio|autostrad|pedagg|parchegg/, "carburante"],
  [/\bauto\b|macchina|meccanic|gomme|assicuraz|bollo|revision|tagliando/, "macchina"],
  [/now ?tv|netflix|spotify|disney|prime video|dazn|\bsky\b|abbonament|youtube/, "schermo"],
  [/multa|sanzion/, "avviso"],
  [/ristorant|pizz|cena|pranzo|aperitiv|\bbar\b|caff[eè]|sushi|trattoria|osteria|gelat/, "forchetta"],
  [/farmac|medic|dentist|visita|ticket|analisi|ottic/, "salute"],
  [/regal/, "regalo"],
  [/viagg|treno|volo|aereo|hotel|albergo|b&b|airbnb|vacanz|bigliett/, "valigia"],
  [/acqua|acquedott/, "goccia"],
  [/veterin|\bcane\b|gatto|crocchett/, "zampa"],
  [/giardin|piante|vivaio|\borto\b|terriccio/, "foglia"],
];
export const categoria = (desc) => iconaDa(desc, CATEGORIE, "scontrino");

const PERIODI = [["", "Non si ripete"], ["week", "Ogni settimana"], ["month", "Ogni mese"], ["year", "Ogni anno"]];
const nomePeriodo = (v) => (PERIODI.find(([k]) => k === v) || PERIODI[0])[1];

function avanza(d, every) {
  const n = new Date(d);
  if (every === "week") n.setDate(n.getDate() + 7);
  else if (every === "year") n.setFullYear(n.getFullYear() + 1);
  else n.setMonth(n.getMonth() + 1);
  return n;
}

/** Mezzogiorno del giorno scelto: evita che il fuso orario sposti la data al giorno prima. */
function aMezzogiorno(isoOrDate) {
  const d = typeof isoOrDate === "string" ? new Date(`${isoOrDate}T12:00:00`) : new Date(isoOrDate);
  d.setHours(12, 0, 0, 0);
  return d;
}

const quota = (e) => (e.split === "full" ? e.amount : e.amount / 2);

/** Quanto l'altra persona deve a me (positivo) o io a lei (negativo). */
export function saldo(spese, me) {
  return spese.reduce((s, e) => s + (e.paidBy === me ? quota(e) : -quota(e)), 0);
}

/** Genera le spese ricorrenti arrivate a scadenza. Chiamata all'avvio dell'app. */
export async function materializeRecurring() {
  const fine = new Date(); fine.setHours(23, 59, 59, 999);
  const modelli = await readVisible(REC, { order: ["createdAt", "desc"] });
  for (const t of modelli.filter((m) => m.active !== false)) {
    let next = toDate(t.nextDate);
    if (!next) continue;
    let giri = 0;
    while (next <= fine && giri < 36) {
      await createWithId(COLL, `rec_${t.id}_${isoGiorno(next)}`, {
        description: t.description, amount: t.amount, paidBy: t.paidBy, split: t.split,
        date: next, category: categoria(t.description), source: "recurring", recurringId: t.id,
      }).catch((e) => console.warn("ricorrente", e.code || e));
      next = avanza(next, t.every);
      giri++;
    }
    if (giri) update(REC, t.id, { nextDate: next });
  }
}

// ───────────── Modi di divisione ─────────────

// Il modo è «chi ha pagato»_«come si divide»: me_equal, me_full, other_equal, other_full.
function modoDi(e, me) {
  return `${e.paidBy === me ? "me" : "other"}_${e.split === "full" ? "full" : "equal"}`;
}

// ───────────── Fogli ─────────────

/**
 * Foglio della spesa, nuovo o in modifica. Esportato: lo usa anche il diario.
 * prefill: { description, amount, date, source, bankTxId, dopo } — `dopo()` dopo il salvataggio di una spesa nuova
 * (dalla banca: la proposta si segna confermata).
 */
export async function apriSpesa(esistente = null, prefill = {}) {
  const me = session.user.uid;
  const h = await getHousehold();
  const altroUid = h?.members?.find((m) => m !== me) || "altro";
  const altro = { uid: altroUid, nome: nomeDi(altroUid, h) };
  let modo = esistente ? modoDi(esistente, me) : "me_equal";
  let quando = esistente ? toDate(esistente.date) || new Date() : toDate(prefill.date) || new Date();
  let ripeti = "";

  const desc = el("input.linea-input.grande", {
    id: "spesa-descrizione", value: esistente?.description || prefill.description || "",
    autofocus: true, enterkeyhint: "next", autocomplete: "off",
  });
  const imp = el("input.linea-input.enorme", {
    id: "spesa-importo", placeholder: "0,00", inputmode: "decimal", enterkeyhint: "done", autocomplete: "off",
    value: esistente ? String(esistente.amount).replace(".", ",") : (prefill.amount ? String(prefill.amount).replace(".", ",") : ""),
  });
  desc.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); imp.focus(); } });
  imp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sheet.confirm(); } });

  // «Pagato da te, diviso in parti uguali.»: chi ha pagato e come si divide sono due parole della frase, e si
  // toccano per cambiarle (1/12, scelta di Mattia; prima una pillola sola girava tra i quattro modi).
  const chiBtn = el("button", { type: "button", "aria-label": "Chi ha pagato" });
  const comeBtn = el("button", { type: "button", "aria-label": "Come si divide" });
  const frase = el("p.frase", {}, "Pagato da ", chiBtn, ", ", comeBtn, ".");
  const disegnaModo = () => {
    const [chi, come] = modo.split("_");
    chiBtn.textContent = chi === "me" ? "te" : altro.nome;
    comeBtn.textContent = come === "equal" ? "diviso in parti uguali" : chi === "me" ? `tutto a carico di ${altro.nome}` : "tutto a tuo carico";
  };
  chiBtn.addEventListener("click", () => { const [chi, come] = modo.split("_"); modo = `${chi === "me" ? "other" : "me"}_${come}`; disegnaModo(); });
  comeBtn.addEventListener("click", () => { const [chi, come] = modo.split("_"); modo = `${chi}_${come === "equal" ? "full" : "equal"}`; disegnaModo(); });
  disegnaModo();

  // Giorno e ripetizione: righe con l'etichetta a sinistra e il valore a destra; tutta la riga si tocca.
  const dataInput = el("input", { type: "date", value: isoGiorno(quando), style: "position:absolute;opacity:0;pointer-events:none;width:1px;height:1px" });
  const dataValore = el("span.voce-foglio__valore");
  const dataBtn = el("button.voce-foglio", { type: "button" }, el("span", {}, "Giorno"), dataValore);
  const disegnaData = () => { dataValore.textContent = stessoGiorno(quando, new Date()) ? "Oggi" : fmtDate(quando); };
  dataBtn.addEventListener("click", () => { try { dataInput.showPicker(); } catch (e) { dataInput.style.pointerEvents = "auto"; dataInput.focus(); } });
  dataInput.addEventListener("change", () => { if (dataInput.value) { quando = aMezzogiorno(dataInput.value); disegnaData(); } });
  disegnaData();

  const ripetiSel = el("select", { "aria-label": "Ripeti" },
    ...PERIODI.map(([v, l]) => el("option", { value: v }, l)));
  ripetiSel.addEventListener("change", () => { ripeti = ripetiSel.value; });
  const rigaRipeti = esistente?.recurringId
    ? el("div.voce-foglio", {}, el("span", {}, "Ripetizione"), el("span.voce-foglio__valore", {}, "Ricorrente"))
    : esistente ? null : el("label.voce-foglio", {}, el("span", {}, "Ripetizione"), ripetiSel);

  const sheet = openSheet({
    title: esistente ? "Modifica spesa" : "Aggiungi spesa",
    body: [
      el("p.intestazione__contesto", { style: "margin-top:14px" }, `con te e ${altro.nome}`),
      el("div.campo", { style: "margin-top:20px" }, el("label", { for: "spesa-descrizione" }, "Descrizione"), desc),
      el("div.campo", {}, el("label", { for: "spesa-importo" }, "Importo"), el("div.campo-importo", {}, imp, el("span", {}, "€"))),
      frase,
      el("div", { style: "position:relative" }, dataBtn, dataInput, rigaRipeti),
      esistente ? el("div.foglio__piede", {},
        el("button.btn.btn--pericolo", { onclick: () => { remove(COLL, esistente.id, { copia: esistente }); sheet.close(); toast("Spesa eliminata"); } }, icon("cestino"), "Elimina"),
      ) : null,
    ],
    onConfirm: () => {
      const amount = Math.round(parseImporto(imp.value) * 100) / 100;
      const description = desc.value.trim();
      if (!description) { desc.focus(); toast("Manca la descrizione"); return false; }
      if (!(amount > 0)) { imp.focus(); toast("Manca l'importo"); return false; }
      const [chi, come] = modo.split("_");
      const dati = {
        description, amount, split: come, paidBy: chi === "me" ? me : altro.uid,
        date: aMezzogiorno(quando), category: categoria(description),
      };
      if (esistente) {
        // I campi di prima vanno con la modifica: la notifica all'altra persona dice cosa è cambiato.
        const prima = { description: esistente.description || "", amount: esistente.amount, split: esistente.split, paidBy: esistente.paidBy,
          date: isoGiorno(toDate(esistente.date) || new Date()) };
        update(COLL, esistente.id, dati, { prima });
        return;
      }
      let recurringId = null;
      if (ripeti) {
        recurringId = create(REC, { ...dati, every: ripeti, nextDate: avanza(dati.date, ripeti), active: true }, VIS.SHARED).id;
      }
      create(COLL, { ...dati, source: prefill.source || "manual", ...(prefill.bankTxId ? { bankTxId: prefill.bankTxId } : {}),
        ...(recurringId ? { recurringId } : {}) }, VIS.SHARED);
      prefill.dopo?.();
      toast(ripeti ? `Spesa aggiunta · ${nomePeriodo(ripeti).toLowerCase()}` : "Spesa aggiunta");
    },
  });
}

function apriPareggio(netto, altro) {
  const tuDevi = netto < 0;
  const imp = el("input.linea-input.enorme", { value: Math.abs(netto).toFixed(2).replace(".", ","), inputmode: "decimal", autofocus: true });
  openSheet({
    title: "Pareggia",
    body: [
      el("p", { style: "margin-top:14px" }, tuDevi ? `Registra che hai dato a ${altro.nome}:` : `Registra che ${altro.nome} ti ha dato:`),
      el("div.campo", { style: "margin-top:10px" }, el("div.campo-importo", {}, imp, el("span", {}, "€"))),
      el("p.meta", {}, "Il saldo torna a zero se l'importo è quello pieno. Puoi anche registrare una parte."),
    ],
    onConfirm: () => {
      const amount = Math.round(parseImporto(imp.value) * 100) / 100;
      if (!(amount > 0)) return false;
      // Chi paga il debito "anticipa" una spesa tutta a carico dell'altro: il saldo si compensa.
      create(COLL, {
        type: "settlement", description: "Pareggio", amount, split: "full",
        paidBy: tuDevi ? session.user.uid : altro.uid, date: new Date(), category: "scambio", source: "manual",
      }, VIS.SHARED);
      toast("Pareggio registrato");
    },
    confirmLabel: "Registra",
  });
}

function apriRicorrenti(modelli, h) {
  const me = session.user.uid;
  const righe = modelli.length
    ? modelli.map((t) => el("div.riga", { onclick: () => apriModello(t, h) },
        el("div.pallino", {}, icon(categoria(t.description))),
        el("div.testo", {},
          el("b", {}, t.description),
          el("span", {}, `${nomePeriodo(t.every)} · ${t.active === false ? "interrotta" : "prossima " + fmtDate(t.nextDate)} · ${t.paidBy === me ? "paghi tu" : "paga " + nomeDi(t.paidBy, h)}`),
        ),
        el("div.importo", {}, el("b", {}, fmtMoney(t.amount))),
      ))
    : [vuoto("Nessuna spesa ricorrente", "Quando aggiungi una spesa, scegli «Ogni mese» per farla ripetere da sola.")];
  openSheet({ title: "Ricorrenti", body: righe });
}

/**
 * Foglio «Dalla banca»: le uscite lette dalla banca da confermare (`elenco` lo ridisegna la pagina quando cambiano).
 * Ritorna il foglio.
 */
function apriBanca(corpo) {
  return openSheet({ title: "Dalla banca", body: [corpo] });
}

/** Le righe del foglio «Dalla banca»: una per uscita, con le due scelte sotto. */
function righeBanca(proposte, altro) {
  if (!proposte.length) {
    return [vuoto("Niente da confermare", "Le uscite del conto arrivano qui ogni mattina, dopo la lettura della banca."),
      el("div", { style: "text-align:center" }, el("button.btn", { type: "button", onclick: () => vaiA("banca") }, icon("banca"), "Pagina Banca"))];
  }
  return [
    el("p.meta", { style: "margin:12px 0 4px;line-height:1.45" },
      `Le uscite del tuo conto lette dalla banca. «Dividi a metà» la aggiunge alle spese con ${altro.nome}; «Solo mia» la toglie da qui. `
      + "Tocca una riga per cambiare importo, data o divisione prima di aggiungerla."),
    ...proposte.map((p) => {
      const x = p.payload || {};
      const d = toDate(x.date);
      return el("div.banca-voce", {},
        el("div.riga", { onclick: () => apriSpesa(null, {
          description: x.description || p.summary || "", amount: x.amount, date: x.date, source: "bank", bankTxId: x.bankTxId,
          dopo: () => segnaAccettata(p),
        }) },
          colonnaGiorno(d), // il giorno a sinistra come nelle altre sezioni (7/11)
          el("div.pallino", {}, icon(categoria(x.description))),
          el("div.testo", {}, el("b", {}, x.description || p.summary || "Uscita"), el("span", {}, x.account || "Dalla banca")),
          el("div.importo", {}, el("b", {}, fmtMoney(Number(x.amount) || 0))),
        ),
        el("div.segmenti.banca-voce__scelte", {},
          el("button.pillola.on", { type: "button", onclick: (e) => { e.currentTarget.disabled = true; accept(p); } }, icon("scambio"), "Dividi a metà"),
          el("button.pillola", { type: "button", onclick: (e) => { e.currentTarget.disabled = true; reject(p); toast("Tolta: resta solo tua"); } }, icon("persona"), "Solo mia"),
        ),
      );
    }),
  ];
}

function apriModello(t, h) {
  const imp = el("input.linea-input.enorme", { value: String(t.amount).replace(".", ","), inputmode: "decimal" });
  const desc = el("input.linea-input.grande", { id: "ricorrente-descrizione", value: t.description });
  const sheet = openSheet({
    title: "Spesa ricorrente",
    body: [
      el("div.campo", { style: "margin-top:16px" }, el("label", { for: "ricorrente-descrizione" }, "Descrizione"), desc),
      el("div.campo", {}, el("label", {}, "Importo"), el("div.campo-importo", {}, imp, el("span", {}, "€"))),
      el("p.meta", {}, `${nomePeriodo(t.every)} · prossima ${fmtDate(t.nextDate)}. Le modifiche valgono dalle prossime.`),
      el("div.foglio__piede", {},
        el("button.btn.btn--pericolo", { onclick: () => { remove(REC, t.id); sheet.close(); toast("Ricorrente interrotta"); } }, icon("cestino"), "Interrompi"),
      ),
    ],
    onConfirm: () => {
      const amount = Math.round(parseImporto(imp.value) * 100) / 100;
      if (!(amount > 0) || !desc.value.trim()) return false;
      update(REC, t.id, { amount, description: desc.value.trim() });
    },
  });
}

// ───────────── Vista ─────────────

function riga(e, me, h) {
  const d = toDate(e.date) || toDate(e.createdAt) || new Date();
  const mio = e.paidBy === me;
  const altro = nomeDi(mio ? null : e.paidBy, h);
  if (e.type === "settlement") {
    return el("div.riga", { onclick: () => apriSpesa(e) },
      colonnaGiorno(d),
      el("div.pallino.pallino--accento", {}, icon("scambio")),
      el("div.testo", {}, el("b", {}, "Pareggio"),
        el("span", {}, mio ? `Hai dato ${fmtMoney(e.amount)}` : `${cap(altro)} ti ha dato ${fmtMoney(e.amount)}`)),
      el("div.importo.neutro", {}, el("small", {}, "pareggio"), el("b", {}, fmtMoney(e.amount))),
    );
  }
  return el("div.riga", { onclick: () => apriSpesa(e) },
    colonnaGiorno(d), // il giorno a sinistra come nelle altre sezioni (1/12: prima mese sopra e giorno sotto)
    el("div.pallino", {}, icon(e.category || categoria(e.description))),
    el("div.testo", {},
      el("b", {}, e.description, e.recurringId ? " " : null, e.recurringId ? icon("ripeti", "mini") : null),
      el("span", {}, mio ? `Hai pagato ${fmtMoney(e.amount)}` : `${cap(altro)} ha pagato ${fmtMoney(e.amount)}`),
    ),
    el(`div.importo.${mio ? "credito" : "debito"}`, {},
      el("small", {}, mio ? "hai prestato" : "devi restituire"),
      el("b", {}, fmtMoney(quota(e))),
    ),
  );
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function mount(container) {
  const me = session.user.uid;
  let spese = [];
  let modelli = [];
  let banca = null; // uscite della banca da confermare (null = non ancora arrivate)
  let h = null;
  let fogliobanca = null;
  const corpoBanca = el("div");
  // Saldo, ricorrenti e nomi compaiono insieme; senza le spese non si dice nulla (né «in pari» né «Nessuna spesa»).
  const dati = attesa(["spese", "modelli", "casa"], () => render());

  const testa = el("div");
  const elenco = el("div");
  const piu = fab("Aggiungi spesa", () => apriSpesa());
  contesto(container, ""); // il posto della riga di contesto c'è da subito

  function render() {
    if (!dati.pronta() || !dati.ha("spese")) return;
    const netto = Math.round(saldo(spese, me) * 100) / 100;
    const altroUid = h?.members?.find((m) => m !== me);
    const altro = { uid: altroUid || "altro", nome: nomeDi(altroUid, h) };
    const Nome = cap(altro.nome);

    // Riga di contesto (1/12): il mese e quante uscite della banca aspettano una risposta.
    contesto(container, [new Date().toLocaleDateString("it-IT", { month: "long" }),
      banca?.length ? `${quanti(banca.length, "un'uscita", "uscite")} della banca da guardare` : null].filter(Boolean).join(" · "));
    testa.replaceChildren(
      el("div.saldo", {},
        netto === 0
          ? el("p", {}, `Tu e ${altro.nome} siete in pari`)
          : el("p", {}, netto > 0 ? `${Nome} ti deve` : `Devi a ${altro.nome}`),
        netto === 0 ? null : el(`div.cifra.${netto > 0 ? "credito" : "debito"}`, {}, fmtMoney(Math.abs(netto))),
      ),
      el("div.segmenti", {},
        netto !== 0 ? el("button.pillola.on", { onclick: () => apriPareggio(netto, altro) }, icon("scambio"), "Pareggia") : null,
        el("button.pillola", { onclick: () => apriRicorrenti(modelli, h) }, icon("ripeti"), `Ricorrenti${modelli.length ? " · " + modelli.length : ""}`),
        // Le uscite della banca da confermare, col numero accanto (7/11; dal 1/12 senza pallino)
        el("button.pillola", { onclick: () => mostraBanca(), "aria-label": banca?.length ? `Dalla banca, ${banca.length} da confermare` : "Dalla banca" },
          icon("banca"), "Dalla banca", banca?.length ? el("span.contatore", {}, String(banca.length)) : null),
      ),
    );
    disegnaBanca();

    if (!spese.length) { elenco.replaceChildren(vuoto("Nessuna spesa", "Tocca + per aggiungerne una.")); return; }
    const gruppi = new Map();
    for (const e of spese) {
      const d = toDate(e.date) || toDate(e.createdAt) || new Date();
      const k = meseLungo(d);
      if (!gruppi.has(k)) gruppi.set(k, []);
      gruppi.get(k).push(e);
    }
    const nodi = [];
    for (const [mese, lista] of gruppi) {
      nodi.push(fascia(mese));
      nodi.push(el("div", {}, ...lista.map((e) => riga(e, me, h))));
    }
    elenco.replaceChildren(...nodi);
  }

  function disegnaBanca() {
    if (!fogliobanca?.aperto() || !banca || !h) return; // mai «niente da confermare» prima dei dati
    const altroUid = h?.members?.find((m) => m !== me);
    corpoBanca.replaceChildren(...righeBanca(banca, { uid: altroUid, nome: nomeDi(altroUid, h) }));
  }
  function mostraBanca() {
    corpoBanca.replaceChildren();
    fogliobanca = apriBanca(corpoBanca);
    disegnaBanca();
  }

  container.append(testa, elenco, piu);
  getHousehold().then((x) => { h = x; dati.arriva("casa"); render(); });
  // Dal menu: «Spese ricorrenti» apre subito il foglio.
  if (richiesto("spese", "ricorrenti")) {
    Promise.all([readVisible(REC, { order: ["createdAt", "desc"] }), getHousehold()]).then(([m, x]) => apriRicorrenti(m, x));
  }
  // Dalla pagina Banca o dalla notifica delle spese lette (#/spese/banca): il foglio «Dalla banca».
  // Dopo il montaggio (il router chiude i fogli aperti quando ha finito di cambiare pagina).
  const daLink = /^#\/spese\/banca/.test(location.hash);
  if (daLink) history.replaceState(history.state, "", "#/spese");
  if (richiesto("spese", "banca") || daLink) setTimeout(mostraBanca, 0);
  const stop1 = watchVisible(COLL, { order: ["date", "desc"], max: 400 }, (docs) => { spese = docs; dati.arriva("spese"); render(); });
  const stop2 = watchVisible(REC, { order: ["createdAt", "desc"] }, (docs) => { modelli = docs; dati.arriva("modelli"); render(); });
  const stop3 = watchPending((docs) => {
    banca = docs.filter((p) => p.source === "bank" && p.kind === "expense" && p.ownerUid === me)
      .sort((a, b) => (toDate(b.payload?.date)?.getTime() || 0) - (toDate(a.payload?.date)?.getTime() || 0));
    render();
    disegnaBanca();
  });
  return () => { stop1(); stop2(); stop3(); dati.ferma(); piu.remove(); };
}
