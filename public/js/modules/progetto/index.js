// Pagina di un progetto con le istruzioni per il diario (es. Tennis): dal menu (gruppo Progetti),
// dal Diario e dai Task filtrati sul progetto. Quale progetto: `macroapp.progetto` (localStorage).
// Tre viste, come pillole:
// - Sintesi: le sezioni della sintesi (components/sintesi.js) come righe per tema, con lo stato e
//   le lezioni in cui il tema è emerso (le note che lo portano in `temi`); una riga si apre sul posto.
// - Note (29/10: «Lezioni» valeva solo per il tennis): le note del progetto con le righe del Diario (rigaNota: giorno grande, titolo scritto dall'AI,
//   anteprima, persone e temi); toccandole si legge il riepilogo intero, con la trascrizione ripiegata
//   (apriLettura, lo stesso foglio del Diario); da lì Modifica e Rianalizza.
// - Da fare: i task del progetto.
// Sopra le viste, «Da confermare» (22/11): le proposte del progetto che non nascono da una nota (da Drive: un file della
// cartella cambiato, functions/src/google/novita.js; dalla chat di claude.ai col connettore).
// In fondo alla Sintesi, i documenti di Drive collegati al progetto (si aprono in Drive; si scelgono
// dal foglio del progetto). In testata «Drive» (22/11) apre la cartella del progetto su Drive (`projects.cartella`,
// core/cartelle.js) o, se non c'è ancora, la crea.
// Il + scrive una nota nel progetto, come nel Diario. Le note restano note del diario: cambia solo
// dove le guardi. In un progetto condiviso le note sono della casa (7/11, core/note.js): ci sono anche quelle
// dell'altra persona, col suo nome, e le modificate tutti e due.
import { el, icon, toast, fascia, vuoto, attesa, toDate, meseLungo, fab, testoRicco, puntoToccato, titoloPagina, quanti } from "../../core/ui.js";
import { remove, watchVisible, VIS, where } from "../../core/db.js";
import { seguiNote, notaMia } from "../../core/note.js";
import { getHousehold, nomeDi } from "../../core/household.js";
import { watchPending, renderAzione } from "../../components/proposals.js";
import { sezioniSintesi, tonoStato, apriSintesi, apriVersioni } from "../../components/sintesi.js";
import { apriNota, analizzaNota, analisiAutomatica, rigaNota, apriLettura, elencoNote, salvaNotaNuova, salvaModificaNota, ultimaModifica, scadenzaAnalisi } from "../diario/index.js";
import { eliminaFotoDi } from "../../components/foto.js";
import { apriProgetto, rigaTask } from "../task/index.js";
import { elencoDocumenti } from "../../components/documenti.js";
import { vaiA } from "../../core/router.js";
import { bottoneDrive, bottoneDocumento } from "../../core/cartelle.js";

export const id = "progetto";
export const title = "Progetto";
let nomeCorrente = ""; // il titolo della pagina è il nome del progetto (lo legge app.js all'arrivo, poi render)
export const titoloCorrente = () => nomeCorrente;
export const nav = false;
const navIcon = "cartella";
export { navIcon as icon };

const NOTE = "journal_entries";
const CHIAVE_PAGINA = "macroapp.progetto";
const CHIAVE_VISTA = "macroapp.progetto.vista"; // "sintesi" | "lezioni" (la vista Note) | "dafare"
const CHIAVE_DIARIO = "macroapp.diario.progetto";

const leggi = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } };
const scrivi = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const norm = (s) => String(s || "").trim().toLowerCase();

export function mount(container) {
  const progettoId = leggi(CHIAVE_PAGINA, "");
  let progetto = null;
  let note = [];
  let tasks = [];
  let proposte = [];
  let progetti = [];
  let vista = leggi(CHIAVE_VISTA, "sintesi");
  const inCorso = new Set();    // note in analisi
  const temiAperti = new Set(); // righe della sintesi aperte
  const dati = attesa(["progetto", "note", "task"], () => render());

  const testa = el("div");
  const daConfermare = el("div"); // proposte del progetto che non nascono da una nota (22/11: da Drive, dalla chat)
  const pillole = el("div.segmenti.segmenti--schede");
  const corpo = el("div");
  const piu = fab("Nuova nota", () => nuova());

  async function analizza(entryId, attesa) {
    inCorso.add(entryId);
    render();
    await analizzaNota(entryId, attesa);
    inCorso.delete(entryId);
    render();
  }

  function nuova() {
    apriNota({
      progetti, projectId: progetto.id,
      onSalva: (dati, foto) => {
        const { id: entryId, pronta } = salvaNotaNuova(dati, foto, progetti);
        if (analisiAutomatica()) analizza(entryId, pronta);
        if (vista !== "lezioni") scegli("lezioni");
      },
    });
  }

  function modifica(n, fuoco = null) {
    apriNota({ esistente: n, progetti, fuoco, onSalva: (dati, foto) => salvaModificaNota(n, dati, foto, progetti) });
  }

  // Il nome di chi ha scritto una nota condivisa, se non sei tu.
  let casa = null;
  getHousehold().then((h) => { casa = h; if (note.some((n) => !notaMia(n))) render(); }).catch(() => {});
  const autoreDi = (n) => (notaMia(n) ? null : nomeDi(n.ownerUid, casa));
  const proposteDi = (n) => proposte.filter((p) => p.sourceEntryId === n.id);

  /** Foglio di lettura di una lezione: lo stesso del Diario. */
  function apriLezione(n) {
    apriLettura(n, {
      perDocumento: progetto, // «Apri come documento» nella cartella del progetto (22/11)
      autore: autoreDi(n),
      modificata: ultimaModifica(n, casa),
      proposte: proposteDi(n),
      inAnalisi: inCorso.has(n.id),
      onModifica: (fuoco) => modifica(n, fuoco),
      onAnalizza: () => analizza(n.id),
      onElimina: () => { remove(NOTE, n.id, { copia: n }); eliminaFotoDi(n); toast("Nota eliminata"); },
    });
  }

  // ───────────── Viste ─────────────

  function notePerTema(nome) {
    const n = norm(nome);
    return note.filter((x) => Array.isArray(x.temi) && x.temi.some((t) => norm(t) === n));
  }

  const documenti = () => (progetto.documenti?.length ? [fascia("Documenti"), elencoDocumenti(progetto.documenti)] : []);

  function vistaSintesi() {
    if (!progetto.sintesi) {
      return [vuoto("Nessuna sintesi ancora", "L'AI la propone dopo la prossima nota analizzata: la trovi sotto la nota, da confermare."),
        el("div", { style: "text-align:center" }, el("button.btn", { onclick: () => apriSintesi(progetto) }, icon("matita"), "Scrivila tu")),
        ...documenti()];
    }
    const sezioni = sezioniSintesi(progetto.sintesi);
    const nodi = [];
    for (const [i, sez] of sezioni.entries()) {
      const chiave = sez.nome || `#${i}`;
      const lezioni = sez.nome ? notePerTema(sez.nome) : [];
      const aperta = temiAperti.has(chiave) || !sez.nome;
      const tono = tonoStato(sez.stato);
      nodi.push(el("div.tema", { class: aperta ? "tema--aperto" : "" },
        sez.nome ? el("button.tema__testa", { type: "button", "aria-expanded": aperta ? "true" : "false",
          onclick: () => { aperta ? temiAperti.delete(chiave) : temiAperti.add(chiave); render(); } },
          el("span.tema__nome", {}, sez.nome),
          lezioni.length ? el("span.meta", {}, `${lezioni.length} ${lezioni.length === 1 ? "nota" : "note"}`) : null,
          el("span.spazio"),
          sez.stato ? el("span.tema__stato", { class: tono ? `tema__stato--${tono}` : "" }, sez.stato) : null,
          icon("giu"),
        ) : null,
        // Toccando il testo si scrive lì: il foglio della sintesi con il cursore dove hai toccato (31/10).
        aperta ? el("div.sintesi-testo.tema__corpo.scrivibile", { onclick: (e) => {
          if (e.target.closest("a, button")) return;
          apriSintesi(progetto, { pos: puntoToccato(e, progetto.sintesi, sez.inizio) });
        } }, ...testoRicco(sez.corpo)) : null,
        aperta && lezioni.length ? el("div.tema__lezioni", {},
          ...lezioni.slice(0, 8).map((n) => {
            const d = toDate(n.createdAt) || new Date();
            return el("button.pillola", { type: "button", onclick: () => apriLezione(n) }, `${d.getDate()} ${meseLungo(d).split(" ")[0].slice(0, 3)}`);
          }),
          lezioni.length > 8 ? el("span.meta", { style: "align-self:center" }, `+${lezioni.length - 8}`) : null,
        ) : null,
      ));
    }
    const quando = toDate(progetto.sintesiAt);
    nodi.push(el("div.segmenti", { style: "padding-top:12px;align-items:center" },
      el("button.btn.btn--piatto", { onclick: () => apriSintesi(progetto) }, icon("matita"), "Modifica la sintesi"),
      progetto.sintesiStorico?.length ? el("button.btn.btn--piatto", { onclick: () => apriVersioni(progetto) }, icon("orologio"), "Versioni") : null,
      quando ? el("span.meta", {}, `aggiornata il ${quando.toLocaleDateString("it-IT", { day: "numeric", month: "long" })}`) : null));
    // La sintesi come Documento Google nella cartella del progetto (22/11), su una riga sua (accanto non ci sta).
    const comeDocumento = bottoneDocumento(progetto);
    if (comeDocumento) nodi.push(el("div.segmenti", { style: "padding-top:0" }, comeDocumento));
    nodi.push(...documenti());
    return nodi;
  }

  function vistaLezioni() {
    if (!note.length) return [!dati.ha("note") ? null : vuoto("Nessuna nota ancora", "Tocca + e scrivi o detta: la nota finisce in questo progetto.")];
    return elencoNote(note, (n, conGiorno) => rigaNota(n, {
      conGiorno,
      autore: autoreDi(n),
      proposte: proposteDi(n),
      inAnalisi: inCorso.has(n.id),
      onApri: () => apriLezione(n),
    }));
  }

  function vistaDaFare() {
    const aperti = tasks.filter((t) => !t.done).sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));
    const fatti = tasks.filter((t) => t.done).sort((a, b) => (toDate(b.doneAt)?.getTime() || 0) - (toDate(a.doneAt)?.getTime() || 0));
    const nodi = [];
    if (!aperti.length) { if (dati.ha("task")) nodi.push(vuoto("Niente da fare qui", "I task proposti dalle note finiscono in questo progetto.")); }
    else nodi.push(el("div", {}, ...aperti.map((t, i) => rigaTask(t, { progetti, conProgetto: false, conGiorno: !i || t.due !== aperti[i - 1].due }))));
    if (fatti.length) nodi.push(fascia("Fatti"), el("div", {}, ...fatti.slice(0, 20).map((t) => rigaTask(t, { progetti, conProgetto: false }))));
    return nodi;
  }

  function scegli(v) {
    vista = v; scrivi(CHIAVE_VISTA, v);
    render();
  }

  let timerAnalisi = null; // come nel Diario: un'analisi «in corso» scaduta si ridisegna come non analizzata
  function render() {
    if (!progetto || !dati.pronta()) return;
    clearTimeout(timerAnalisi);
    const tra = scadenzaAnalisi(note);
    if (tra != null) timerAnalisi = setTimeout(render, tra);
    nomeCorrente = progetto.name;
    titoloPagina(container, progetto.name);
    // Il colore del progetto: sulla pagina e, per il titolo e il +, su <html>.
    if (progetto.colore) document.documentElement.dataset.colore = progetto.colore; else delete document.documentElement.dataset.colore;
    container.classList.add("pagina-progetto");
    const aperti = tasks.filter((t) => !t.done).length;
    // La riga di contesto del progetto, a parole come sotto gli altri titoli (1/12).
    const riga = [
      note.length ? quanti(note.length, "una nota", "note") : "nessuna nota",
      aperti ? `${quanti(aperti, "una cosa", "cose")} da fare` : null,
      progetto.visibility === VIS.SHARED ? "condiviso" : null,
    ].filter(Boolean).join(" · ");
    testa.replaceChildren(el("div.progetto__riga", {},
      el("span.meta", {}, riga),
      el("span.spazio"),
      el("button.btn.btn--piatto", { onclick: () => { scrivi(CHIAVE_DIARIO, progetto.id); vaiA("diario"); } }, icon("diario"), "Diario"),
      bottoneDrive(progetto, render),
      el("button.tondo.tondo--piatto", { "aria-label": "Modifica progetto", onclick: () => apriProgetto(progetto) }, icon("matita")),
    ));
    const pillola = (v, testo) => el("button.pillola", { type: "button", class: vista === v ? "on" : "", onclick: () => scegli(v) }, testo);
    const delProgetto = proposte.filter((x) => x.projectId === progetto.id && !x.sourceEntryId && !x.domandaId);
    daConfermare.replaceChildren(...(delProgetto.length ? [fascia("Da confermare"), el("div.azioni-ai", {}, ...delProgetto.map(renderAzione))] : []));
    pillole.replaceChildren(pillola("sintesi", "Sintesi"), pillola("lezioni", "Note"), pillola("dafare", "Da fare"));
    corpo.replaceChildren(...(vista === "sintesi" ? vistaSintesi() : vista === "lezioni" ? vistaLezioni() : vistaDaFare()).filter(Boolean));
  }

  container.append(testa, daConfermare, pillole, corpo, piu);

  // Al posto della pagina, un avviso: resta solo il titolo grande, che è del guscio.
  const solo = (nodo) => { for (const n of [...container.children]) if (!n.classList.contains("intestazione")) n.remove(); container.append(nodo); };
  if (!progettoId) {
    solo(vuoto("Nessun progetto scelto", "Apri un progetto dal menu, dal Diario o dai Task."));
    return () => {};
  }
  const stop1 = watchVisible("projects", {}, (docs) => {
    progetti = docs;
    const p = docs.find((x) => x.id === progettoId);
    if (!p) {
      if (progetto) { vaiA("task"); return; }
      solo(vuoto("Progetto non trovato", "Forse è stato eliminato."));
      return;
    }
    progetto = p;
    dati.arriva("progetto");
    render();
  });
  const stop2 = seguiNote({ extra: [where("projectId", "==", progettoId)], max: 300 }, (docs) => { note = docs; dati.arriva("note"); render(); });
  const stop3 = watchVisible("tasks", {}, (docs) => { tasks = docs.filter((t) => t.projectId === progettoId); dati.arriva("task"); render(); });
  const stop4 = watchPending((docs) => { proposte = docs; render(); });
  return () => { clearTimeout(timerAnalisi); dati.ferma(); stop1(); stop2(); stop3(); stop4(); piu.remove(); delete document.documentElement.dataset.colore; container.classList.remove("pagina-progetto"); };
}
