// Azioni proposte: ciò che l'AI (o la banca, o un contenuto condiviso) suggerisce e tu confermi o scarti.
// Nel diario compaiono sotto la nota da cui nascono.
//
// Documento in `proposals`:
//   kind        "task" | "shopping_item" | "manual_entry" | "expense" | "event" | "draft" | "project_summary"
//               | "task_done" | "task_due" (14/11: un task aperto che la nota dice fatto o di cui sposta la scadenza;
//               payload { taskId, text, prima (scadenza di adesso), due (la nuova) })
//               ("note", l'appunto, non viene più proposto dall'agente; la conferma resta per quelle vecchie)
//               | "event_update" (14/11, da Chiedi: payload { eventId, calId, serie, calendario, prima: { titolo, giorno,
//               ora, luogo, tuttoIlGiorno }, nuovo: { titolo?, giorno?, ora?, luogo? } }: modifica o sposta un evento che c'è)
//               | "journal_entry" (22/11: una nota del diario da aggiungere: payload { projectId, titolo, text, giorno, analizza,
//               fonte? } — «Avanzamento da Drive», o una nota proposta dalla chat di claude.ai)
//               | "recipe" (29/11, dalla chat di claude.ai: una ricetta per la Cucina: payload { nome, descrizione, porzioni,
//               ingredienti [{ nome, quantita, unita }], passi [{ titolo, testo, minuti }], note, visibilita })
//               | "leave_plan" (1/12, dalla chat di claude.ai: i dati del piano dei congedi: payload { nascita, dipendente (uid),
//               integrazione, reddito, pianoId (il piano che c'è già, da correggere), visibilita })
//   source      "agent" | "bank" | "share" | "chiedi" (14/11: dalla risposta a una domanda, con domandaId e turno;
//               sempre private come la domanda; payload.visibilita = visibilità della cosa da creare, task e manuale)
//               | "drive" (22/11: un file della cartella del progetto cambiato, functions/src/google/novita.js; con
//               `projectId` e `driveFile`, visibilità del progetto) | "mcp" (dalla chat di claude.ai, col connettore)
//   projectId   (22/11) il progetto a cui si riferisce: la proposta compare nella sua pagina
//   status      "pending" | "accepted" | "rejected"
//   payload     i dati dell'azione (diversi per tipo, vedi APPLICA)
//   summary     una riga che descrive l'azione
//   sourceEntryId  la nota del diario da cui nasce (se viene dall'agente)
//   visibility  "shared" se riguarda la casa/coppia, "private" se è solo tua

import { el, icon, toast, toDate, testoRicco, colonnaGiorno, fmtMoney, fmtDate, isoGiorno } from "../core/ui.js";
import { create, update, watchVisible, readVisible, VIS, where } from "../core/db.js";
import { altraPersona } from "../core/household.js";
import { session } from "../core/auth.js";
import { aggiungiVoci } from "../modules/lista/index.js";
import { risolviProgetto } from "../modules/task/index.js";
import { categoria } from "../modules/spese/index.js";
import { separaNomi, risolviPersone, nomiDa, trovaPersona, numeroInternazionale, datiDaContatto, personaDaGoogle } from "../core/rubrica.js";
import { caricaContatti, contattoUnico } from "../core/contatti-google.js";
import { salvaSintesi } from "./sintesi.js";
import { creaEvento, leggiEvento, aggiornaEvento, oraDi } from "../core/calendario.js";
import { durataMesi } from "../core/congedo.js";
import { componi, rigaIngrediente, rigaPasso, tempoTotale, durataBreve } from "../core/ricette.js";

const COLL = "proposals";

export const TIPI = {
  task: { nome: "Task", icona: "task" },
  shopping_item: { nome: "Lista", icona: "lista" },
  manual_entry: { nome: "Manuale", icona: "negozio" },
  note: { nome: "Appunto", icona: "appunto" },
  expense: { nome: "Spesa", icona: "spese" },
  event: { nome: "Calendario", icona: "calendario" },
  draft: { nome: "Bozza", icona: "mail" },
  project_summary: { nome: "Sintesi del progetto", icona: "diario" },
  task_done: { nome: "Task fatto", icona: "spunta" },
  task_due: { nome: "Nuova scadenza", icona: "calendario" },
  event_update: { nome: "Evento modificato", icona: "calendario" },
  journal_entry: { nome: "Nota", icona: "diario" },
  recipe: { nome: "Ricetta", icona: "forchetta" },
  leave_plan: { nome: "Piano dei congedi", icona: "persone" },
};

/** Una proposta di Chiedi porta in `payload.visibilita` la visibilità della cosa da creare (la proposta è privata). */
const visibilitaDi = (p, predefinita) => (p.payload?.visibilita === VIS.SHARED || p.payload?.visibilita === VIS.PRIVATE ? p.payload.visibilita : p.visibility || predefinita);

/** Cosa succede quando confermi, tipo per tipo. Ritorna il messaggio di conferma. */
const APPLICA = {
  async shopping_item(p) {
    const voci = await readVisible("shopping_items", { order: ["createdAt", "asc"] });
    aggiungiVoci(p.payload.text, voci);
    return "Aggiunto alla lista";
  },
  async task(p) {
    const v = visibilitaDi(p, VIS.PRIVATE);
    const projectId = await risolviProgetto(p.payload.project, v);
    // Le persone nominate diventano voci della rubrica (o si collegano a quelle che ci sono già).
    // Un nome nuovo che corrisponde a un solo contatto Google entra in rubrica già collegato.
    await caricaContatti().catch(() => []);
    const nomi = separaNomi(p.payload.people);
    const peopleIds = risolviPersone(nomi, v);
    create("tasks", {
      text: p.payload.text, done: false, due: p.payload.due || null, projectId,
      peopleIds, people: nomiDa(peopleIds).join(", ") || nomi.join(", "), note: p.payload.note || "",
    }, v);
    return "Task aggiunto";
  },
  async manual_entry(p) {
    const x = p.payload;
    const tipo = ["shop", "person", "info"].includes(x.type) ? x.type : "shop";
    const name = x.name || x.text || "";
    // Una persona senza recapiti che corrisponde a un solo contatto Google si collega a quello.
    const google = tipo === "person" && !x.phone && !x.email && !trovaPersona(name)
      ? await caricaContatti().then(() => contattoUnico(name), () => null) : null;
    create("manual_entries", {
      type: tipo, name, category: x.category && x.category !== "Altro" ? x.category : "",
      notes: x.notes || "", address: x.address || "", phone: x.phone || "", email: x.email || "", url: x.url || "",
      ...(google && !personaDaGoogle(google.googleId) ? datiDaContatto(google) : {}),
    }, tipo === "person" ? VIS.PRIVATE : visibilitaDi(p, VIS.SHARED));
    return tipo === "person" ? "Aggiunto alla rubrica" : "Aggiunto al manuale";
  },
  async note(p) {
    create("notes", { text: p.payload.text || "" }, p.visibility || VIS.PRIVATE);
    return "Appunto salvato";
  },
  async expense(p) {
    const x = p.payload;
    // Dall'agente: pagata da te, divisa a metà. Dalla banca: data e pagatore del movimento.
    create("expenses", {
      description: x.description || x.text || "Spesa", amount: Number(x.amount) || 0, split: x.split || "equal",
      paidBy: x.paidBy || session.user.uid, date: x.date || new Date(), category: categoria(x.description),
      source: p.source === "bank" ? "bank" : "agent", ...(x.bankTxId ? { bankTxId: x.bankTxId } : {}),
    }, VIS.SHARED);
    return "Spesa aggiunta";
  },
  // L'evento va nel calendario della casa su Google Calendar (serve Google collegato e il calendario scelto).
  async event(p) {
    const x = p.payload || {};
    if (!x.due) throw new Error("giorno mancante");
    await creaEvento({ titolo: x.text || p.summary || "Evento", giorno: x.due, ora: x.time || "", luogo: x.place || "", note: "",
      ...(x.projectId ? { progetto: x.projectId } : {}) }); // da una nota di un progetto: l'evento è del progetto
    return "Evento nel calendario della casa";
  },
  async draft(p) {
    const x = p.payload;
    create("notes", { type: "draft", channel: x.channel || "", to: x.to || "", subject: x.subject || "", text: x.body || "" }, VIS.PRIVATE);
    return "Bozza salvata tra gli appunti";
  },
  // Un task che la nota dice fatto, o con una scadenza nuova (14/11): si cambia il task che c'è.
  async task_done(p) {
    const x = p.payload || {};
    if (!x.taskId) throw new Error("task mancante");
    await update("tasks", x.taskId, { done: true, doneAt: new Date() });
    return "Task segnato fatto";
  },
  async task_due(p) {
    const x = p.payload || {};
    if (!x.taskId || !/^\d{4}-\d{2}-\d{2}$/.test(x.due || "")) throw new Error("task o data mancante");
    await update("tasks", x.taskId, { due: x.due });
    return "Scadenza spostata";
  },
  // Un evento che c'è, modificato o spostato (14/11, da Chiedi): si rilegge da Google com'è adesso e si cambia solo ciò
  // che la proposta dice, tenendo la durata; solo nei calendari in cui l'app scrive (aggiornaEvento lo controlla).
  async event_update(p) {
    const x = p.payload || {};
    if (!x.eventId || !x.calId) throw new Error("evento mancante");
    const ev = await leggiEvento(x.calId, x.eventId);
    if (!ev.modificabile) throw Object.assign(new Error(`«${ev.titolo}» si modifica da Google Calendar`), { motivo: "sola-lettura" });
    const n = x.nuovo || {};
    const giorno = /^\d{4}-\d{2}-\d{2}$/.test(n.giorno || "") ? n.giorno : ev.giornoInizio;
    const base = { titolo: n.titolo || ev.titolo, luogo: n.luogo ?? ev.luogo, note: ev.note, giorno };
    let d;
    if (n.ora || !ev.tuttoIlGiorno) {
      // Con orario: stessa durata (un evento di tutto il giorno a cui si dà un'ora dura un'ora).
      const ora = /^\d{2}:\d{2}$/.test(n.ora || "") ? n.ora : oraDi(ev.inizio);
      const durata = ev.tuttoIlGiorno ? 3600e3 : Math.max(0, ev.fine - ev.inizio);
      const fine = new Date(new Date(`${giorno}T${ora}:00`).getTime() + durata);
      d = { ...base, ora, giornoFine: isoGiorno(fine), oraFine: oraDi(fine) };
    } else {
      // Di tutto il giorno: si sposta con i suoi giorni.
      const giorni = Math.round((new Date(`${ev.giornoFine}T12:00:00`) - new Date(`${ev.giornoInizio}T12:00:00`)) / 86400e3);
      const fine = new Date(`${giorno}T12:00:00`); fine.setDate(fine.getDate() + giorni);
      d = { ...base, giornoFine: isoGiorno(fine) };
    }
    await aggiornaEvento(ev, d);
    return n.giorno || n.ora ? "Evento spostato" : "Evento aggiornato";
  },
  // Una nota del diario (22/11): «Avanzamento da Drive», o una nota (una lezione passata) proposta dalla chat di claude.ai.
  // Entra con la visibilità del suo progetto e con il suo giorno; con `analizza` la legge poi l'agente come le altre.
  async journal_entry(p) {
    const x = p.payload || {};
    const progetti = await readVisible("projects");
    const pr = x.projectId ? progetti.find((q) => q.id === x.projectId) || null : null;
    const { visibilitaNota } = await import("../core/note.js");
    const vis = visibilitaNota(pr?.id || null, progetti);
    const quando = /^\d{4}-\d{2}-\d{2}$/.test(x.giorno || "") ? new Date(`${x.giorno}T12:00:00`) : new Date();
    const titolo = String(x.titolo || "").trim();
    const r = create("journal_entries", {
      text: x.text || "", ...(titolo ? { titolo, titoloAMano: true } : {}), projectId: pr?.id || null, createdAt: quando,
      analyzed: !x.analizza, ...(x.analizza ? {} : { analyzedAt: new Date() }), ...(x.fonte ? { fonte: x.fonte } : {}),
    }, vis);
    if (x.analizza) import("../modules/diario/index.js").then(({ analizzaNota }) => analizzaNota(r.id, r.saved));
    return pr ? `Nota aggiunta a ${pr.name}` : "Nota aggiunta al diario";
  },
  // Una ricetta per la Cucina (29/11, dalla chat): entra nella casa, salvo che la chat l'abbia chiesta solo per chi scrive.
  async recipe(p) {
    const dati = componi(p.payload || {});
    if (!dati.nome) throw new Error("ricetta senza nome");
    create("recipes", { ...dati, fonte: "chat" }, visibilitaDi(p, session.householdId ? VIS.SHARED : VIS.PRIVATE));
    return "Ricetta aggiunta alla Cucina";
  },
  // I dati del piano dei congedi (1/12, dalla chat): un piano per casa; se c'è già se ne correggono i dati, le spunte restano.
  async leave_plan(p) {
    const x = p.payload || {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(x.nascita || "")) throw new Error("piano senza data di nascita");
    const dati = { nascita: x.nascita, dipendente: x.dipendente || session.user.uid,
      integrazione: Number(x.integrazione) >= 0 ? Number(x.integrazione) : 0, reddito: Number(x.reddito) > 0 ? Number(x.reddito) : null };
    // 29/12: scritti solo se la proposta li porta, così correggere la data non cancella mesi e fascia ISEE.
    if (Number(x.parentaleMesi) > 0) dati.parentaleMesi = Number(x.parentaleMesi);
    if (/^\d{4}-\d{2}-\d{2}$/.test(x.parentaleDal || "")) dati.parentaleDal = x.parentaleDal;
    if (["sopra", "sotto"].includes(x.isee)) dati.isee = x.isee;
    const piani = await readVisible("leave_plans");
    const gia = piani.find((d) => d.id === x.pianoId) || piani[0];
    if (gia) { update("leave_plans", gia.id, dati); return "Piano dei congedi aggiornato"; }
    create("leave_plans", { ...dati, fatte: [] }, visibilitaDi(p, session.householdId ? VIS.SHARED : VIS.PRIVATE));
    return "Piano dei congedi creato";
  },
  // La sintesi proposta sostituisce quella del progetto (si legge e si corregge dal progetto).
  async project_summary(p) {
    const x = p.payload || {};
    if (!x.projectId) throw new Error("progetto mancante");
    await salvaSintesi(x.projectId, x.sintesi || "", "ai");
    return "Sintesi aggiornata";
  },
};

export async function accept(p) {
  const fn = APPLICA[p.kind];
  if (!fn) { toast("Tipo di azione non gestito"); return; }
  update(COLL, p.id, { status: "accepted", decidedBy: session.user.uid });
  try { toast(await fn(p)); }
  catch (e) {
    if (!e.motivo) console.error(e); // con `motivo` è uno stato noto (Google non collegato, calendario non scelto), detto nel toast
    toast(/^(nessun-calendario|sola-lettura)$/.test(e.motivo || "") ? e.message : /scaduto|non-collegato/.test(e.motivo || "") ? "Google non è collegato: collegalo dal menu" : "Non sono riuscito ad applicarla", { ms: 5000 });
    update(COLL, p.id, { status: "pending" });
  }
}

/** La proposta è stata applicata altrove (es. la spesa della banca aggiunta dal suo foglio, già compilato): solo il segno. */
export function segnaAccettata(p) {
  update(COLL, p.id, { status: "accepted", decidedBy: session.user.uid });
}

export function reject(p) {
  update(COLL, p.id, { status: "rejected", decidedBy: session.user.uid });
}

/** Proposta creata dal telefono (es. testo condiviso da un'altra app). */
export function propose({ kind, source, payload, summary, visibility = VIS.PRIVATE, sourceEntryId = null }) {
  return create(COLL, { kind, source, payload, summary, status: "pending", sourceEntryId }, visibility);
}

export function watchPending(cb) {
  return watchVisible(COLL, { extra: [where("status", "==", "pending")] }, cb);
}

// ───────────── Disegno ─────────────

async function copia(testo) {
  try { await navigator.clipboard.writeText(testo); toast("Copiato"); }
  catch (e) { toast("Non riesco a copiare da qui"); }
}

function bozza(x) {
  const corpo = x.body || "";
  const mail = x.channel === "email";
  // Il destinatario può essere un nome: se è in rubrica, si usano la sua mail o il suo telefono.
  const persona = x.to && !x.to.includes("@") ? trovaPersona(x.to) : null;
  const a = x.to?.includes("@") ? x.to : persona?.email || "";
  const wa = numeroInternazionale(persona?.phone);
  const href = mail
    ? `mailto:${encodeURIComponent(a)}?subject=${encodeURIComponent(x.subject || "")}&body=${encodeURIComponent(corpo)}`
    : `https://wa.me/${wa}?text=${encodeURIComponent(corpo)}`;
  return el("div.bozza", {},
    x.subject ? el("div.bozza__oggetto", {}, x.subject) : null,
    el("div", {}, corpo),
    el("div.bozza__azioni", {},
      el("button.pillola", { type: "button", onclick: () => copia(x.subject ? `${x.subject}\n\n${corpo}` : corpo) }, icon("copia"), "Copia"),
      x.channel === "documento" ? null : el("a.pillola", { href, target: "_blank", rel: "noopener", style: "text-decoration:none" },
        icon(mail ? "mail" : "messaggio"), mail ? "Apri nella mail" : "Apri in WhatsApp"),
    ),
  );
}

/** La sintesi proposta, ripiegata: si apre per leggerla prima di confermare. */
function sintesiProposta(x) {
  const corpo = el("div.sintesi-proposta.sintesi-testo", { hidden: true }, ...testoRicco(x.sintesi));
  const apri = el("button.nota__apri", { type: "button", "aria-expanded": "false", onclick: () => {
    corpo.hidden = !corpo.hidden;
    apri.setAttribute("aria-expanded", corpo.hidden ? "false" : "true");
    apri.lastChild.textContent = corpo.hidden ? "Leggi" : "Nascondi";
  } }, icon("giu"), "Leggi");
  return el("div", {}, apri, corpo);
}

/** Il testo di una nota proposta, ripiegato come la sintesi. */
function testoProposto(testo) {
  const corpo = el("div.sintesi-proposta.nota__testo", { hidden: true }, testo || "");
  const apri = el("button.nota__apri", { type: "button", "aria-expanded": "false", onclick: () => {
    corpo.hidden = !corpo.hidden;
    apri.setAttribute("aria-expanded", corpo.hidden ? "false" : "true");
    apri.lastChild.textContent = corpo.hidden ? "Leggi" : "Nascondi";
  } }, icon("giu"), "Leggi");
  return el("div", {}, apri, corpo);
}

/** Una ricetta proposta, ripiegata: ingredienti e passi come si leggeranno, prima di confermare. */
function ricettaProposta(x) {
  const r = componi(x);
  return testoProposto([r.descrizione, r.ingredienti.map(rigaIngrediente).join("\n"),
    r.passi.map((p, n) => `${n + 1}. ${rigaPasso(p, r.ingredienti).replace(/[{}]/g, "")}`).join("\n"), r.note].filter(Boolean).join("\n\n"));
}

/** Il giorno di una proposta, se ne ha uno: la spesa (giorno del movimento), l'evento, la scadenza del task. */
export function giornoDi(p) {
  const x = p.payload || {};
  if (p.kind === "expense") return toDate(x.date);
  if ((p.kind === "event" || p.kind === "task" || p.kind === "task_due") && /^\d{4}-\d{2}-\d{2}$/.test(x.due || "")) return new Date(`${x.due}T12:00:00`);
  if (p.kind === "journal_entry" && /^\d{4}-\d{2}-\d{2}$/.test(x.giorno || "")) return new Date(`${x.giorno}T12:00:00`);
  if (p.kind === "leave_plan" && /^\d{4}-\d{2}-\d{2}$/.test(x.nascita || "")) return new Date(`${x.nascita}T12:00:00`);
  const g = p.kind === "event_update" ? x.nuovo?.giorno || x.prima?.giorno : "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(g || "")) return new Date(`${g}T12:00:00`);
  return null;
}

/** Il titolo di una proposta: quello che entrerà nell'app, senza l'importo (a destra) né la data (a sinistra). */
export function titoloDi(p) {
  const x = p.payload || {};
  if (p.kind === "expense") return x.description || x.text || String(p.summary || "").replace(/\s*·\s*[\d.,]+\s*€\s*$/, "") || "Spesa";
  if (p.kind === "event" || p.kind === "task" || p.kind === "task_done" || p.kind === "task_due") return x.text || p.summary || "";
  if (p.kind === "event_update") return x.nuovo?.titolo || x.prima?.titolo || p.summary || "";
  if (p.kind === "journal_entry") return x.titolo || p.summary || "Nota";
  if (p.kind === "recipe") return x.nome || p.summary || "Ricetta";
  if (p.kind === "leave_plan") return x.pianoId ? "Dati del piano dei congedi" : "Piano dei congedi";
  return p.summary || x.text || x.name || "";
}

/**
 * Una riga d'azione (7/11, richiesta di Mattia: «più chiare»), come le righe delle altre sezioni: a sinistra il giorno
 * (numero in serif e sotto oggi, ieri, il giorno della settimana o il mese) o, senza giorno, l'icona del tipo; in mezzo
 * il tipo in piccolo, il titolo e i dettagli (conto, ora e luogo, progetto e persone); a destra l'importo di una spesa,
 * poi conferma e scarta.
 */
export function renderAzione(p) {
  const x = p.payload || {};
  const sposta = p.kind === "event_update" && !!(x.nuovo?.giorno || x.nuovo?.ora);
  const tipo = sposta ? { ...TIPI.event_update, nome: "Evento spostato" } : TIPI[p.kind] || { nome: p.kind, icona: "scintilla" };
  const giorno = giornoDi(p);
  let dettagli = [];
  if (p.kind === "task") dettagli = [x.project && `progetto ${x.project}`, x.people];
  if (p.kind === "event") dettagli = [x.time || "tutto il giorno", x.place];
  if (p.kind === "task_due") dettagli = [x.prima ? `era per il ${fmtDate(x.prima)}` : "era senza scadenza"];
  if (p.kind === "task_done") dettagli = [p.source === "chiedi" || p.source === "mcp" ? "da segnare fatto" : p.source === "drive" ? "il documento dice che è fatto" : "la nota dice che è fatto"];
  if (p.kind === "journal_entry") dettagli = [x.fonte?.nome ? `da «${x.fonte.nome}»` : "", x.analizza ? "l'agente la legge dopo" : ""];
  if (p.kind === "recipe") {
    const r = componi(x), tempo = tempoTotale(r);
    dettagli = [`${r.porzioni} ${r.porzioni === 1 ? "porzione" : "porzioni"}`, `${r.ingredienti.length} ingredienti`, tempo ? durataBreve(tempo) : "",
      x.visibilita === VIS.PRIVATE ? "solo per te" : ""];
  }
  // Il piano dei congedi (1/12): il giorno a sinistra è la nascita; qui chi è dipendente, l'integrazione e il reddito.
  if (p.kind === "leave_plan") {
    const dip = x.dipendente === session.user.uid ? "tu sei dipendente" : "l'altra persona è dipendente"; // il nome arriva sotto
    dettagli = ["nascita", dip, `integrazione ${String(Number(x.integrazione) || 0).replace(".", ",")}%`,
      Number(x.reddito) > 0 ? `reddito ${fmtMoney(Number(x.reddito))}` : "",
      Number(x.parentaleMesi) > 0 ? `parentale ${durataMesi(Number(x.parentaleMesi))}${x.parentaleDal ? ` dal ${fmtDate(x.parentaleDal)}` : ""}` : "", x.isee ? `ISEE ${x.isee} 40.000 €` : "", x.pianoId ? "corregge il piano che c'è" : ""];
  }
  // Da Drive (22/11): il file da cui nasce la proposta.
  if (p.source === "drive" && p.driveFile?.nome && p.kind !== "journal_entry") dettagli.push(`da «${p.driveFile.nome}»`);
  if (p.kind === "event_update") {
    // L'orario nuovo (o quello che resta), il luogo, poi com'era: «era il 20 novembre alle 20:00», «era «Cena»».
    const pr = x.prima || {}, n = x.nuovo || {};
    const ora = n.ora || pr.ora;
    const era = [n.giorno && n.giorno !== pr.giorno ? `il ${fmtDate(pr.giorno)}` : "", (n.giorno || n.ora) && pr.ora ? `alle ${pr.ora}` : "",
      n.titolo ? `«${pr.titolo}»` : "", n.luogo && pr.luogo ? `a ${pr.luogo}` : ""].filter(Boolean).join(" ");
    dettagli = [ora || "tutto il giorno", n.luogo || pr.luogo, x.calendario && x.calendario !== "casa" ? x.calendario : "", era ? `era ${era}` : ""];
  }
  // Una spesa confermata è pagata da te e divisa a metà (si cambia poi dal suo foglio): lo dice la riga.
  if (p.kind === "expense") dettagli = [x.account, "da dividere a metà"];
  dettagli = dettagli.filter(Boolean);
  const importo = p.kind === "expense" && Number(x.amount) > 0 ? el("div.azione__importo", {}, fmtMoney(Number(x.amount))) : null;
  const riga = el("div.azione", { class: giorno ? "azione--giorno" : "" },
    giorno ? colonnaGiorno(giorno) : el("div.azione__icona", {}, icon(tipo.icona)),
    el("div.testo", {},
      el("small", {}, tipo.nome, p.source === "bank" ? " · dalla banca" : p.source === "drive" ? " · da Drive" : p.source === "mcp" ? " · dalla chat" : "", p.visibility === VIS.SHARED ? " · condiviso" : ""),
      el("b.azione__titolo", {}, titoloDi(p)),
      dettagli.length ? el("span.meta.azione__dettagli", {}, dettagli.join(" · ")) : null,
      p.kind === "draft" ? bozza(x) : null,
      p.kind === "project_summary" ? sintesiProposta(x) : null,
      p.kind === "journal_entry" ? testoProposto(x.text) : null,
      p.kind === "recipe" ? ricettaProposta(x) : null,
    ),
    importo,
    el("div.azione__scelte", {},
      // A parole (1/12, scelta di Mattia), non più due tondi con la spunta e la croce.
      el("button.sì", { type: "button", onclick: (e) => { e.currentTarget.disabled = true; accept(p); } }, "Accetta"),
      el("button.no", { type: "button", onclick: () => reject(p) }, "Scarta"),
    ),
  );
  // Piano dei congedi con l'altra persona dipendente: il suo nome al posto di «l'altra persona», appena la casa è letta.
  if (p.kind === "leave_plan" && x.dipendente !== session.user.uid) altraPersona().then((a) => {
    const d = riga.querySelector(".azione__dettagli");
    if (d && a.uid === x.dipendente) d.textContent = d.textContent.replace("l'altra persona è", `${a.nome} è`);
  }).catch(() => {});
  return riga;
}
