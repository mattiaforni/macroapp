// Scritture dirette dalla chat di claude.ai (15/12, scelta di Mattia: «strada 2»). Finora il connettore scriveva solo
// proposte da confermare nell'app; in chat però claude.ai chiede già il permesso a ogni strumento che scrive, quindi la
// conferma c'è, spostata lì. Qui il motore: crea, modifica ed elimina task, voci della lista, spese (anche pareggi e
// ricorrenti), note, progetti e voci del manuale, con le stesse regole dell'app. Chiedi e l'agente del Diario restano a
// proposte (CLAUDE.md, regola 5).
//
// Chi può cosa: si scrive con l'Admin SDK, che salta le regole di Firestore, quindi i controlli delle regole sono
// rifatti qui: si tocca solo ciò che la persona vede (suo, o condiviso della sua casa), la visibilità la cambia solo il
// proprietario, e ownerUid e householdId non cambiano mai. Gli id non li scrive il modello: arrivano dai codici degli
// strumenti di lettura (t:…, s:…, l:…) e il documento si rilegge e si ricontrolla a ogni chiamata.
//
// Registro e annulla: ogni chiamata che scrive lascia in mcp_registro/{id} cosa ha fatto, passo per passo, con i valori
// di prima (per una modifica) o la copia del documento (per un'eliminazione). `annulla` rifà i passi al contrario. Serve
// perché una chat che legge una pagina web o un documento può essere spinta a scrivere cose non volute.
//
// mcp_registro/{id} = { ownerUid, householdId, strumento, azione, riassunto, passi: [{ op: "crea" | "modifica" |
//   "elimina", coll, id, prima?, assenti?, copia? }], creato, annullata? } — la legge il proprietario, la scrive il server.
import { FieldValue } from "firebase-admin/firestore";
import { normalizza } from "./google/contatti.js";

const s = (x) => (typeof x === "string" ? x.trim() : "");
const TS = () => FieldValue.serverTimestamp();
const GIORNO = /^\d{4}-\d{2}-\d{2}$/;
const mezzogiorno = (g) => new Date(`${g}T11:00:00Z`); // mezzogiorno o l'una a Roma: il giorno non slitta col fuso
const MAX_IN_DIECI_MINUTI = 60;
const COLORI = ["giallo", "arancio", "azzurro", "rosa", "verde"];
const VERSIONI_SINTESI = 10;

// Categoria (icona) di una spesa dalla descrizione: le stesse regole della pagina Spese (public/js/modules/spese).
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
export const categoriaSpesa = (desc) => { const t = String(desc || "").toLowerCase(); return (CATEGORIE.find(([re]) => re.test(t)) || [null, "scontrino"])[1]; };

// Voci della lista come nella pagina Lista: «pesce: spada» o «pesce (spada)» → nome e dettaglio, iniziale maiuscola.
const normaLista = (x) => String(x || "").trim().toLowerCase().replace(/\s+/g, " ");
const maiuscola = (x) => x.charAt(0).toUpperCase() + x.slice(1);
export function voceDa(raw) {
  let text = String(raw || "").trim(), detail = "";
  const m = text.match(/^(.*?)\s*(?::\s*|\((.*)\)\s*$)(.*)$/);
  if (m && (m[2] || m[3])) { text = m[1]; detail = (m[2] || m[3]).trim(); }
  return { text: maiuscola(text.trim()), detail };
}

const AZIONE = (valori) => ({ type: "string", enum: valori });
const CODICE = (cosa) => ({ type: "string", description: `Il codice ${cosa}, come lo dà lo strumento di lettura. Serve per tutto tranne «crea».` });
const CHI_PAGA = { type: "string", enum: ["io", "altra"], description: "Chi ha pagato: «io» (chi scrive in chat) o «altra» (l'altra persona della casa). Predefinito: io." };
const DIVISA = { type: "string", enum: ["meta", "tutta_altro"], description: "«meta»: divisa a metà (predefinito); «tutta_altro»: tutta a carico di chi non ha pagato." };

export const STRUMENTI_SCRITTURA = [
  { name: "scrivi_task", description: "Crea, modifica, segna fatto, riapre o elimina un task nell'app, subito. Nelle modifiche scrivi solo i campi che cambiano.",
    input_schema: { type: "object", properties: {
      azione: AZIONE(["crea", "modifica", "fatto", "riapri", "elimina"]), codice: CODICE("del task (t:…), dallo strumento task"),
      testo: { type: "string", description: "Cosa fare." },
      giorno: { type: "string", description: "La scadenza AAAA-MM-GG; «nessuna» la toglie." },
      progetto: { type: "string", description: "Il nome di un progetto che c'è; «nessuno» lo toglie. Il task prende la visibilità del progetto." },
      persone: { type: "string", description: "Le persone coinvolte, separate da virgola." },
      note: { type: "string" },
      condivisa: { type: "boolean", description: "Solo creando, senza progetto: il task riguarda la casa e lo vede anche l'altra persona (predefinito: solo tuo)." },
    }, required: ["azione"] } },
  { name: "scrivi_lista", description: "La lista della spesa della casa, subito: aggiunge voci (una che c'è già torna in lista), segna comprata, corregge o elimina una voce.",
    input_schema: { type: "object", properties: {
      azione: AZIONE(["aggiungi", "comprata", "modifica", "elimina"]),
      voci: { type: "string", description: "aggiungi: le cose da comprare separate da virgola; il dettaglio dopo i due punti («latte: scremato, uova: 6»)." },
      codice: CODICE("della voce (l:…), dallo strumento lista"),
      testo: { type: "string", description: "modifica: il nome nuovo." }, dettaglio: { type: "string", description: "modifica: il dettaglio nuovo (marca, quantità)." },
    }, required: ["azione"] } },
  { name: "scrivi_spesa", description: "Le spese condivise della casa, subito: crea, modifica o elimina una spesa, o registra un pareggio (un rimborso tra i due che riduce il saldo).",
    input_schema: { type: "object", properties: {
      azione: AZIONE(["crea", "modifica", "elimina", "pareggio"]), codice: CODICE("della spesa (s:…), dallo strumento spese"),
      descrizione: { type: "string" }, importo: { type: "number", description: "In euro. pareggio: quanto viene restituito." },
      pagata_da: { ...CHI_PAGA, description: `${CHI_PAGA.description} pareggio: chi restituisce i soldi.` }, divisa: DIVISA,
      giorno: { type: "string", description: "Il giorno della spesa AAAA-MM-GG (predefinito oggi)." },
    }, required: ["azione"] } },
  { name: "scrivi_ricorrente", description: "Le spese ricorrenti della casa (affitto, bollette, abbonamenti), subito: crea, modifica, sospende o elimina. L'app genera da sola le spese alla loro data.",
    input_schema: { type: "object", properties: {
      azione: AZIONE(["crea", "modifica", "elimina"]), codice: CODICE("della ricorrente (k:…), dallo strumento ricorrenti"),
      descrizione: { type: "string" }, importo: { type: "number", description: "In euro." }, pagata_da: CHI_PAGA, divisa: DIVISA,
      ogni: { type: "string", enum: ["settimana", "mese", "anno"] }, prossima: { type: "string", description: "La prossima data AAAA-MM-GG." },
      attiva: { type: "boolean", description: "false la sospende senza eliminarla." },
    }, required: ["azione"] } },
  { name: "scrivi_nota", description: "Una nota del diario che c'è già, subito: corregge testo, titolo, giorno o progetto, o la elimina. Per una nota nuova usa «proponi» con tipo nota (confermata nell'app, la legge l'agente).",
    input_schema: { type: "object", properties: {
      azione: AZIONE(["modifica", "elimina"]), codice: { type: "string", description: "Il codice della nota (n:…), da cerca_note." },
      testo: { type: "string", description: "Il testo nuovo, intero (sostituisce quello che c'è)." }, titolo: { type: "string" },
      giorno: { type: "string", description: "Il giorno in cui è successo, AAAA-MM-GG." },
      progetto: { type: "string", description: "Il nome di un progetto che c'è; «nessuno» la toglie dal progetto. Solo per le note di chi scrive." },
    }, required: ["azione", "codice"] } },
  { name: "scrivi_progetto", description: "Un progetto, subito: lo crea, ne cambia nome, colore, istruzioni per l'agente o sintesi, lo archivia o lo riattiva. La sintesi di prima resta nello storico.",
    input_schema: { type: "object", properties: {
      azione: AZIONE(["crea", "modifica", "archivia", "riattiva"]),
      progetto: { type: "string", description: "Il nome del progetto che c'è (per tutto tranne «crea»)." },
      nome: { type: "string", description: "crea: il nome; modifica: il nome nuovo." },
      istruzioni: { type: "string", description: "Le istruzioni per l'agente del diario: con queste ogni nota del progetto riceve un riepilogo e la sintesi si aggiorna." },
      sintesi: { type: "string", description: "La sintesi intera: una sezione «## Tema» per tema, prima riga facoltativa «Stato: …»." },
      colore: { type: "string", enum: COLORI },
      condiviso: { type: "boolean", description: "Solo creando: lo vede anche l'altra persona (predefinito: solo tuo). Dopo, la condivisione si cambia dall'app." },
    }, required: ["azione"] } },
  { name: "scrivi_manuale", description: "Il manuale di casa e la rubrica, subito: crea, modifica o elimina un negozio o artigiano, una persona, un'informazione di casa.",
    input_schema: { type: "object", properties: {
      azione: AZIONE(["crea", "modifica", "elimina"]), codice: CODICE("della voce (v:…), dallo strumento manuale"),
      voce: { type: "string", enum: ["negozio", "persona", "informazione"], description: "crea: il tipo di voce." },
      nome: { type: "string" }, categoria: { type: "string" }, indirizzo: { type: "string" }, telefono: { type: "string" }, email: { type: "string" }, sito: { type: "string" }, note: { type: "string" },
      condivisa: { type: "boolean", description: "Solo creando: della casa (predefinito per negozi e informazioni). Una persona è sempre solo di chi la scrive." },
    }, required: ["azione"] } },
  { name: "registro_chat", description: "Le ultime cose scritte nell'app da questa chat (e dalle altre chat col connettore), con il codice per annullarle.",
    input_schema: { type: "object", properties: {}, required: [] } },
  { name: "annulla", description: "Annulla una scrittura fatta dalla chat, dal suo codice (a:…, dato dallo strumento che ha scritto o da registro_chat): ciò che era stato creato sparisce, ciò che era stato modificato o eliminato torna com'era.",
    input_schema: { type: "object", properties: { azione: { type: "string", description: "Il codice dell'azione (a:…)." } }, required: ["azione"] } },
];

/** Gli strumenti che non scrivono, tra quelli di questo file. */
export const SOLO_LETTURA = new Set(["registro_chat"]);

/**
 * Le scritture di una persona. `c` è il contesto di strumentiDi (src/chiedi.js) con in più `avvisa(coll, id, evento,
 * extra)` (la notifica all'altra persona: di base src/avvisi.js → avvisaDaApp).
 */
export function azioniDi(c) {
  const { db, uid, hid, casa, visibili, codice, fonteDi, chi, giorno, euro, progetti, trovaProgetto } = c;
  const altra = (casa.members || []).find((m) => m !== uid) || null;
  const vede = (d) => d && (d.ownerUid === uid || (!!hid && d.householdId === hid && d.visibility === "shared"));
  const avvisa = async (coll, id, evento, extra = {}) => {
    try {
      if (c.avvisa) return await c.avvisa(coll, id, evento, extra);
      const { avvisaDaApp } = await import("./avvisi.js");
      await avvisaDaApp(db, uid, { coll, id, evento, ...extra });
    } catch (e) { console.warn("azioni: avviso", String(e.message).slice(0, 120)); }
  };

  /** Il documento di un codice, riletto adesso, solo se è del tipo giusto e la persona lo vede. */
  async function trova(coll, tipo, cod) {
    const f = fonteDi(cod);
    if (!f || f.tipo !== tipo || !s(f.id) || f.id.includes("/")) return null;
    const snap = await db.collection(coll).doc(f.id).get();
    const d = snap.exists ? { id: snap.id, ...snap.data() } : null;
    return vede(d) ? d : null;
  }
  const manca = (cosa, strumento) => ({ errore: `Codice ${cosa} sconosciuto: cercalo prima con lo strumento ${strumento} e usa il suo codice.` });

  /** Un giro di scritture: ogni passo si fa e si annota; alla fine il registro, col codice per annullare. */
  async function giro(strumento, azione) {
    const recenti = (await db.collection("mcp_registro").where("ownerUid", "==", uid).orderBy("creato", "desc").limit(MAX_IN_DIECI_MINUTI).get()).docs;
    const vecchia = recenti[MAX_IN_DIECI_MINUTI - 1]?.data().creato;
    if (vecchia && Date.now() - (vecchia.toMillis ? vecchia.toMillis() : new Date(vecchia).getTime()) < 10 * 60e3) {
      return { troppe: { errore: `Troppe scritture in pochi minuti (${MAX_IN_DIECI_MINUTI} in dieci): fermati e chiedi alla persona se è ciò che vuole.` } };
    }
    const passi = [];
    return {
      async crea(coll, dati, visibility) {
        const ref = db.collection(coll).doc();
        await ref.set({ ownerUid: uid, householdId: hid || null, visibility, createdAt: TS(), updatedAt: TS(), ...dati });
        passi.push({ op: "crea", coll, id: ref.id });
        return ref.id;
      },
      async modifica(coll, d, dati) {
        const prima = {}, assenti = [];
        for (const k of Object.keys(dati)) { if (d[k] === undefined) assenti.push(k); else prima[k] = d[k]; }
        await db.collection(coll).doc(d.id).update({ ...dati, updatedAt: TS() });
        passi.push({ op: "modifica", coll, id: d.id, prima, assenti });
      },
      async elimina(coll, d) {
        const { id, ...copia } = d;
        await db.collection(coll).doc(id).delete();
        passi.push({ op: "elimina", coll, id, copia });
      },
      /** Chiude il giro: { ok, fatto, annulla: "a:<id>" } più ciò che lo strumento aggiunge. */
      async chiudi(riassunto, extra = {}) {
        if (!passi.length) return { ok: true, fatto: riassunto, ...extra };
        const ref = db.collection("mcp_registro").doc();
        await ref.set({ ownerUid: uid, householdId: hid || null, strumento, azione, riassunto: riassunto.slice(0, 200), passi, creato: TS() });
        return { ok: true, fatto: riassunto, annulla: `a:${ref.id}`, ...extra };
      },
    };
  }

  /** La copia leggibile del progetto su Drive va rifatta (come core/cartelle.js nell'app); non entra nel registro. */
  async function toccaProgetto(pid) {
    if (!pid) return;
    const p = (await progetti()).find((x) => x.id === pid);
    if (p?.cartella?.id && !p.cartella.persa) await db.collection("projects").doc(pid).update({ copiaRichiesta: TS() }).catch(() => {});
  }
  /** Le persone nominate → voci della rubrica che ci sono già (nessuna voce nuova). */
  async function personeDa(testo) {
    const nomi = s(testo).split(/[,;]+/).map((x) => x.trim()).filter(Boolean).slice(0, 12);
    if (!nomi.length) return { peopleIds: [], people: "" };
    const rubrica = (await visibili("manual_entries", "name", 800)).filter((v) => v.type === "person");
    const peopleIds = nomi.map((n) => rubrica.find((v) => normalizza(v.name) === normalizza(n))?.id).filter(Boolean);
    return { peopleIds: [...new Set(peopleIds)], people: nomi.join(", ").slice(0, 200) };
  }
  const pagatore = (x) => (s(x) === "altra" ? altra : uid);
  const importoDi = (x) => { const n = Math.round(Number(x) * 100) / 100; return n > 0 && n < 100000 ? n : null; };
  const senzaCasa = (cosa) => ({ errore: `${cosa}: la persona non è in una casa.` });
  const giornoNo = { errore: "giorno: AAAA-MM-GG." };
  const giornoVero = (g) => GIORNO.test(g) && !Number.isNaN(mezzogiorno(g).getTime()) && mezzogiorno(g).toISOString().slice(0, 10) === g;

  return {
    async scrivi_task(x = {}) {
      const azione = s(x.azione);
      const g = s(x.giorno);
      if (g && g !== "nessuna" && !giornoVero(g)) return giornoNo;
      if (azione === "crea") {
        const testo = s(x.testo).slice(0, 200);
        if (!testo) return { errore: "crea: manca il testo." };
        const prog = s(x.progetto) && s(x.progetto) !== "nessuno" ? await trovaProgetto(x.progetto) : null;
        if (s(x.progetto) && s(x.progetto) !== "nessuno" && !prog) return { errore: `Nessun progetto si chiama «${s(x.progetto)}»: lascialo vuoto o usa uno di quelli che ci sono.` };
        const vis = prog ? (prog.visibility === "shared" ? "shared" : "private") : x.condivisa && hid ? "shared" : "private";
        const w = await giro("scrivi_task", azione); if (w.troppe) return w.troppe;
        const id = await w.crea("tasks", { text: testo, done: false, due: g && g !== "nessuna" ? g : null, projectId: prog?.id || null, ...(await personeDa(x.persone)), note: s(x.note).slice(0, 1000) }, vis);
        if (vis === "shared") await avvisa("tasks", id, "nuovo");
        await toccaProgetto(prog?.id);
        return w.chiudi(`Task aggiunto: ${testo}`, { codice: codice("t", { tipo: "task", id, titolo: testo, sotto: "" }), visibile_a: vis === "shared" ? "tutti e due" : "solo tu" });
      }
      const t = await trova("tasks", "task", x.codice);
      if (!t) return manca("del task", "task");
      const w = await giro("scrivi_task", azione); if (w.troppe) return w.troppe;
      if (azione === "fatto") {
        if (t.done) return { errore: "Il task è già fatto." };
        await w.modifica("tasks", t, { done: true, doneAt: new Date() });
        if (t.visibility === "shared") await avvisa("tasks", t.id, "fatto");
        await toccaProgetto(t.projectId);
        return w.chiudi(`Task segnato fatto: ${s(t.text)}`);
      }
      if (azione === "riapri") {
        if (!t.done) return { errore: "Il task è già aperto." };
        await w.modifica("tasks", t, { done: false, doneAt: null });
        await toccaProgetto(t.projectId);
        return w.chiudi(`Task riaperto: ${s(t.text)}`);
      }
      if (azione === "elimina") {
        await w.elimina("tasks", t);
        await toccaProgetto(t.projectId);
        return w.chiudi(`Task eliminato: ${s(t.text)}`);
      }
      if (azione !== "modifica") return { errore: `Azione sconosciuta: ${azione}.` };
      const dati = {};
      if (s(x.testo) && s(x.testo) !== s(t.text)) dati.text = s(x.testo).slice(0, 200);
      if (g && (g === "nessuna" ? null : g) !== (t.due || null)) dati.due = g === "nessuna" ? null : g;
      if (s(x.note) && s(x.note) !== s(t.note)) dati.note = s(x.note).slice(0, 1000);
      if (s(x.persone)) Object.assign(dati, await personeDa(x.persone));
      if (s(x.progetto)) {
        const prog = s(x.progetto) === "nessuno" ? null : await trovaProgetto(x.progetto);
        if (s(x.progetto) !== "nessuno" && !prog) return { errore: `Nessun progetto si chiama «${s(x.progetto)}».` };
        if ((prog?.id || null) !== (t.projectId || null)) {
          const vis = prog ? (prog.visibility === "shared" ? "shared" : "private") : t.visibility;
          // La visibilità segue il progetto, e la cambia solo chi ha scritto il task (come nelle regole).
          if (vis !== t.visibility && t.ownerUid !== uid) return { errore: `Il task è di ${chi(t.ownerUid)}: in un progetto con un'altra visibilità lo sposta solo chi l'ha scritto.` };
          dati.projectId = prog?.id || null;
          if (vis !== t.visibility) dati.visibility = vis;
        }
      }
      if (!Object.keys(dati).length) return { errore: "Niente da cambiare: scrivi il campo nuovo (testo, giorno, progetto, persone, note)." };
      await w.modifica("tasks", t, dati);
      await toccaProgetto(t.projectId);
      if (dati.projectId) await toccaProgetto(dati.projectId);
      return w.chiudi(`Task modificato: ${dati.text || s(t.text)}`, { cambiato: Object.keys(dati).filter((k) => !["peopleIds", "visibility"].includes(k)).map((k) => ({ text: "testo", due: "scadenza", note: "note", people: "persone", projectId: "progetto" }[k] || k)) });
    },

    async scrivi_lista(x = {}) {
      if (!hid) return senzaCasa("lista");
      const azione = s(x.azione);
      if (azione === "aggiungi") {
        const parti = s(x.voci).split(/[,;\n]+/).map((p) => p.trim()).filter(Boolean).slice(0, 40).map(voceDa).filter((v) => v.text);
        if (!parti.length) return { errore: "aggiungi: manca cosa comprare (voci)." };
        const lista = (await db.collection("shopping_items").where("householdId", "==", hid).where("visibility", "==", "shared").orderBy("createdAt", "desc").limit(800).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
        const w = await giro("scrivi_lista", azione); if (w.troppe) return w.troppe;
        const gia = [];
        for (const v of parti) {
          const c0 = lista.find((i) => normaLista(i.text) === normaLista(v.text));
          if (c0 && !c0.done) { gia.push(s(c0.text)); continue; }
          if (c0) { await w.modifica("shopping_items", c0, { done: false, addedAt: new Date(), addedBy: uid, ...(v.detail ? { detail: v.detail.slice(0, 120) } : {}) }); await avvisa("shopping_items", c0.id, "aggiunto"); }
          else { const id = await w.crea("shopping_items", { text: v.text.slice(0, 120), detail: v.detail.slice(0, 120), done: false, addedAt: new Date(), addedBy: uid, count: 0 }, "shared"); await avvisa("shopping_items", id, "nuovo"); lista.push({ id, text: v.text, done: false }); }
        }
        const messe = parti.map((v) => v.text).filter((n) => !gia.some((y) => normaLista(y) === normaLista(n)));
        return w.chiudi(messe.length ? `In lista: ${messe.join(", ")}` : "Niente da aggiungere", gia.length ? { gia_in_lista: gia } : {});
      }
      const v = await trova("shopping_items", "lista", x.codice);
      if (!v) return manca("della voce", "lista");
      const w = await giro("scrivi_lista", azione); if (w.troppe) return w.troppe;
      if (azione === "comprata") {
        if (v.done) return { errore: "È già tra le cose comprate." };
        await w.modifica("shopping_items", v, { done: true, boughtAt: new Date(), doneBy: uid, count: (Number(v.count) || 0) + 1 });
        return w.chiudi(`Segnato comprato: ${s(v.text)}`);
      }
      if (azione === "elimina") { await w.elimina("shopping_items", v); return w.chiudi(`Tolto dalla lista e dai comprati: ${s(v.text)}`); }
      if (azione !== "modifica") return { errore: `Azione sconosciuta: ${azione}.` };
      const dati = {};
      if (s(x.testo) && s(x.testo) !== s(v.text)) dati.text = maiuscola(s(x.testo)).slice(0, 120);
      if (s(x.dettaglio) && s(x.dettaglio) !== s(v.detail)) dati.detail = s(x.dettaglio).slice(0, 120);
      if (!Object.keys(dati).length) return { errore: "Niente da cambiare: scrivi il nome o il dettaglio nuovo." };
      await w.modifica("shopping_items", v, dati);
      return w.chiudi(`Voce corretta: ${dati.text || s(v.text)}`);
    },

    async scrivi_spesa(x = {}) {
      if (!hid) return senzaCasa("spese");
      const azione = s(x.azione);
      const g = s(x.giorno);
      if (g && !giornoVero(g)) return giornoNo;
      if (s(x.pagata_da) === "altra" && !altra) return { errore: "Nella casa non c'è un'altra persona." };
      if (azione === "crea" || azione === "pareggio") {
        const importo = importoDi(x.importo);
        const descrizione = azione === "pareggio" ? "Pareggio" : s(x.descrizione).slice(0, 120);
        if (!descrizione || !importo) return { errore: `${azione}: ${azione === "crea" ? "servono la descrizione e " : "serve "}l'importo in euro.` };
        if (azione === "pareggio" && !altra) return { errore: "Nella casa non c'è un'altra persona con cui pareggiare." };
        const w = await giro("scrivi_spesa", azione); if (w.troppe) return w.troppe;
        const dati = azione === "pareggio"
          // Chi restituisce «anticipa» una spesa tutta a carico dell'altro: il saldo si compensa (come nella pagina Spese).
          ? { type: "settlement", description: "Pareggio", amount: importo, split: "full", paidBy: pagatore(x.pagata_da), date: g ? mezzogiorno(g) : new Date(), category: "scambio", source: "manual" }
          : { description: descrizione, amount: importo, split: s(x.divisa) === "tutta_altro" ? "full" : "equal", paidBy: pagatore(x.pagata_da), date: g ? mezzogiorno(g) : new Date(), category: categoriaSpesa(descrizione), source: "agent" };
        const id = await w.crea("expenses", dati, "shared");
        await avvisa("expenses", id, "nuovo");
        return w.chiudi(azione === "pareggio" ? `Pareggio registrato: ${euro(importo)} da ${chi(dati.paidBy)}` : `Spesa aggiunta: ${descrizione}, ${euro(importo)}, pagata da ${chi(dati.paidBy)}, ${dati.split === "full" ? "tutta a carico dell'altro" : "a metà"}`,
          { codice: codice("s", { tipo: "spesa", id, titolo: descrizione, sotto: euro(importo) }) });
      }
      const e = await trova("expenses", "spesa", x.codice);
      if (!e) return manca("della spesa", "spese");
      const w = await giro("scrivi_spesa", azione); if (w.troppe) return w.troppe;
      if (azione === "elimina") {
        await w.elimina("expenses", e);
        if (e.visibility === "shared") await avvisa("expenses", e.id, "eliminata", { copia: { description: s(e.description), amount: Number(e.amount) || 0, type: e.type || "", visibility: e.visibility } });
        return w.chiudi(`Spesa eliminata: ${s(e.description)}, ${euro(e.amount)}`);
      }
      if (azione !== "modifica") return { errore: `Azione sconosciuta: ${azione}.` };
      const dati = {};
      const pareggio = e.type === "settlement";
      if (!pareggio && s(x.descrizione) && s(x.descrizione) !== s(e.description)) { dati.description = s(x.descrizione).slice(0, 120); dati.category = categoriaSpesa(dati.description); }
      if (x.importo != null && x.importo !== "") { const n = importoDi(x.importo); if (!n) return { errore: "importo: in euro, maggiore di zero." }; if (n !== Number(e.amount)) dati.amount = n; }
      if (s(x.pagata_da) && pagatore(x.pagata_da) !== e.paidBy) dati.paidBy = pagatore(x.pagata_da);
      if (!pareggio && s(x.divisa) && (s(x.divisa) === "tutta_altro" ? "full" : "equal") !== (e.split || "equal")) dati.split = s(x.divisa) === "tutta_altro" ? "full" : "equal";
      if (g && g !== giorno(e.date)) dati.date = mezzogiorno(g);
      if (!Object.keys(dati).length) return { errore: "Niente da cambiare: scrivi il campo nuovo (descrizione, importo, pagata_da, divisa, giorno)." };
      await w.modifica("expenses", e, dati);
      if (e.visibility === "shared") await avvisa("expenses", e.id, "modificata", { prima: { description: s(e.description), amount: Number(e.amount) || 0, split: e.split || "", paidBy: e.paidBy || "", date: giorno(e.date) } });
      return w.chiudi(`Spesa modificata: ${dati.description || s(e.description)}, ${euro(dati.amount ?? e.amount)}`);
    },

    async scrivi_ricorrente(x = {}) {
      if (!hid) return senzaCasa("spese ricorrenti");
      const azione = s(x.azione);
      const g = s(x.prossima);
      if (g && !giornoVero(g)) return { errore: "prossima: AAAA-MM-GG." };
      if (s(x.pagata_da) === "altra" && !altra) return { errore: "Nella casa non c'è un'altra persona." };
      const OGNI = { settimana: "week", mese: "month", anno: "year" };
      if (azione === "crea") {
        const descrizione = s(x.descrizione).slice(0, 120), importo = importoDi(x.importo);
        if (!descrizione || !importo || !g) return { errore: "crea: servono la descrizione, l'importo in euro e la prossima data." };
        const w = await giro("scrivi_ricorrente", azione); if (w.troppe) return w.troppe;
        const id = await w.crea("recurring_expenses", { description: descrizione, amount: importo, paidBy: pagatore(x.pagata_da), split: s(x.divisa) === "tutta_altro" ? "full" : "equal",
          every: OGNI[s(x.ogni)] || "month", nextDate: mezzogiorno(g), active: x.attiva !== false }, "shared");
        return w.chiudi(`Ricorrente aggiunta: ${descrizione}, ${euro(importo)} ogni ${OGNI[s(x.ogni)] ? s(x.ogni) : "mese"} dal ${g}`,
          { codice: codice("k", { tipo: "ricorrente", id, titolo: descrizione, sotto: euro(importo) }), nota: "La prima spesa compare alla sua data, quando uno dei due apre l'app." });
      }
      const r = await trova("recurring_expenses", "ricorrente", x.codice);
      if (!r) return manca("della ricorrente", "ricorrenti");
      const w = await giro("scrivi_ricorrente", azione); if (w.troppe) return w.troppe;
      if (azione === "elimina") { await w.elimina("recurring_expenses", r); return w.chiudi(`Ricorrente interrotta: ${s(r.description)} (le spese già generate restano)`); }
      if (azione !== "modifica") return { errore: `Azione sconosciuta: ${azione}.` };
      const dati = {};
      if (s(x.descrizione) && s(x.descrizione) !== s(r.description)) dati.description = s(x.descrizione).slice(0, 120);
      if (x.importo != null && x.importo !== "") { const n = importoDi(x.importo); if (!n) return { errore: "importo: in euro, maggiore di zero." }; if (n !== Number(r.amount)) dati.amount = n; }
      if (s(x.pagata_da) && pagatore(x.pagata_da) !== r.paidBy) dati.paidBy = pagatore(x.pagata_da);
      if (s(x.divisa) && (s(x.divisa) === "tutta_altro" ? "full" : "equal") !== (r.split || "equal")) dati.split = s(x.divisa) === "tutta_altro" ? "full" : "equal";
      if (OGNI[s(x.ogni)] && OGNI[s(x.ogni)] !== r.every) dati.every = OGNI[s(x.ogni)];
      if (g && g !== giorno(r.nextDate)) dati.nextDate = mezzogiorno(g);
      if (typeof x.attiva === "boolean" && x.attiva !== (r.active !== false)) dati.active = x.attiva;
      if (!Object.keys(dati).length) return { errore: "Niente da cambiare: scrivi il campo nuovo." };
      await w.modifica("recurring_expenses", r, dati);
      return w.chiudi(`Ricorrente modificata: ${dati.description || s(r.description)}${dati.active === false ? " (sospesa)" : ""}`);
    },

    async scrivi_nota(x = {}) {
      const azione = s(x.azione);
      const g = s(x.giorno);
      if (g && !giornoVero(g)) return giornoNo;
      const n = await trova("journal_entries", "nota", x.codice);
      if (!n) return manca("della nota", "cerca_note");
      const titolo = s(n.titolo) || s(n.text).split("\n")[0].slice(0, 70) || "Nota";
      if (azione === "elimina") {
        // Le foto stanno in documenti a parte, troppo grandi per il registro: una nota con foto si elimina dall'app.
        if (Array.isArray(n.foto) && n.foto.length) return { errore: "La nota ha delle foto: si elimina dall'app (dalla chat non si potrebbe annullare)." };
        const w = await giro("scrivi_nota", azione); if (w.troppe) return w.troppe;
        await w.elimina("journal_entries", n);
        await toccaProgetto(n.projectId);
        return w.chiudi(`Nota eliminata: ${titolo} (${giorno(n.createdAt)})`);
      }
      if (azione !== "modifica") return { errore: `Azione sconosciuta: ${azione}.` };
      const dati = {};
      let foto = [];
      if (s(x.testo) && s(x.testo) !== s(n.text)) dati.text = s(x.testo).slice(0, 20000);
      if (s(x.titolo) && s(x.titolo) !== s(n.titolo)) { dati.titolo = s(x.titolo).slice(0, 80); dati.titoloAMano = true; }
      if (g && g !== giorno(n.createdAt)) dati.createdAt = mezzogiorno(g);
      if (s(x.progetto)) {
        const prog = s(x.progetto) === "nessuno" ? null : await trovaProgetto(x.progetto);
        if (s(x.progetto) !== "nessuno" && !prog) return { errore: `Nessun progetto si chiama «${s(x.progetto)}».` };
        if ((prog?.id || null) !== (n.projectId || null)) {
          // Una nota ha la visibilità del suo progetto (core/note.js), e la cambia solo chi l'ha scritta; le foto la seguono.
          if (n.ownerUid !== uid) return { errore: `La nota è di ${chi(n.ownerUid)}: di progetto la sposta solo chi l'ha scritta.` };
          const vis = prog?.visibility === "shared" ? "shared" : "private";
          dati.projectId = prog?.id || null;
          if (vis !== n.visibility) {
            dati.visibility = vis;
            foto = (await db.collection("journal_photos").where("entryId", "==", n.id).get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((f) => f.ownerUid === uid);
          }
        }
      }
      if (!Object.keys(dati).length) return { errore: "Niente da cambiare: scrivi il campo nuovo (testo, titolo, giorno, progetto)." };
      const w = await giro("scrivi_nota", azione); if (w.troppe) return w.troppe;
      await w.modifica("journal_entries", n, { ...dati, ...(dati.text || dati.titolo ? { modificataDa: uid, modificataAt: new Date() } : {}) });
      // Nel registro solo la visibilità di prima: la foto intera non ci starebbe.
      for (const f of foto) await w.modifica("journal_photos", { id: f.id, visibility: f.visibility }, { visibility: dati.visibility });
      await toccaProgetto(n.projectId);
      if (dati.projectId) await toccaProgetto(dati.projectId);
      return w.chiudi(`Nota modificata: ${dati.titolo || titolo}`, { cambiato: Object.keys(dati).filter((k) => !["titoloAMano", "visibility"].includes(k)).map((k) => ({ text: "testo", createdAt: "giorno", projectId: "progetto" }[k] || k)),
        ...(dati.text ? { nota: "Il riepilogo e le proposte nate dalla nota restano quelli di prima: si rifanno con «Rianalizza» nell'app." } : {}) });
    },

    async scrivi_progetto(x = {}) {
      const azione = s(x.azione);
      if (s(x.colore) && !COLORI.includes(s(x.colore))) return { errore: `colore: uno tra ${COLORI.join(", ")}.` };
      if (azione === "crea") {
        const nome = s(x.nome).slice(0, 80);
        if (!nome) return { errore: "crea: manca il nome." };
        if ((await progetti()).some((p) => normalizza(p.name) === normalizza(nome))) return { errore: `Un progetto «${nome}» c'è già.` };
        const vis = x.condiviso && hid ? "shared" : "private";
        const w = await giro("scrivi_progetto", azione); if (w.troppe) return w.troppe;
        const id = await w.crea("projects", { name: nome, archived: false, ...(s(x.istruzioni) ? { istruzioni: s(x.istruzioni).slice(0, 8000) } : {}), ...(s(x.colore) ? { colore: s(x.colore) } : {}),
          ...(s(x.sintesi) ? { sintesi: s(x.sintesi).slice(0, 30000), sintesiAt: new Date(), sintesiOrigine: "chat" } : {}) }, vis);
        return w.chiudi(`Progetto creato: ${nome}`, { codice: codice("p", { tipo: "progetto", id, titolo: nome, sotto: "" }), visibile_a: vis === "shared" ? "tutti e due" : "solo tu" });
      }
      const p = s(x.progetto) ? await trovaProgetto(x.progetto) : null;
      if (!p) return { errore: `Nessun progetto si chiama «${s(x.progetto)}»: guarda i nomi con lo strumento progetti.` };
      const w = await giro("scrivi_progetto", azione); if (w.troppe) return w.troppe;
      if (azione === "archivia" || azione === "riattiva") {
        if (!!p.archived === (azione === "archivia")) return { errore: azione === "archivia" ? "Il progetto è già archiviato." : "Il progetto è già attivo." };
        await w.modifica("projects", p, { archived: azione === "archivia" });
        return w.chiudi(`Progetto ${azione === "archivia" ? "archiviato" : "riattivato"}: ${s(p.name)}`);
      }
      if (azione !== "modifica") return { errore: `Azione sconosciuta: ${azione}.` };
      const dati = {};
      if (s(x.nome) && s(x.nome) !== s(p.name)) {
        if ((await progetti()).some((q) => q.id !== p.id && normalizza(q.name) === normalizza(x.nome))) return { errore: `Un progetto «${s(x.nome)}» c'è già.` };
        dati.name = s(x.nome).slice(0, 80);
      }
      if (s(x.istruzioni) && s(x.istruzioni) !== s(p.istruzioni)) dati.istruzioni = s(x.istruzioni).slice(0, 8000);
      if (s(x.colore) && s(x.colore) !== s(p.colore)) dati.colore = s(x.colore);
      if (s(x.sintesi) && s(x.sintesi) !== s(p.sintesi)) {
        // Come salvaSintesi nell'app: quella di prima va in testa allo storico, che tiene le ultime dieci.
        const storico = Array.isArray(p.sintesiStorico) ? p.sintesiStorico : [];
        const precedente = s(p.sintesi) ? [{ testo: p.sintesi, at: p.sintesiAt || new Date(), origine: p.sintesiOrigine || "" }] : [];
        Object.assign(dati, { sintesi: s(x.sintesi).slice(0, 30000), sintesiAt: new Date(), sintesiOrigine: "chat", sintesiStorico: [...precedente, ...storico].slice(0, VERSIONI_SINTESI) });
      }
      if (!Object.keys(dati).length) return { errore: "Niente da cambiare: scrivi il campo nuovo (nome, istruzioni, sintesi, colore)." };
      await w.modifica("projects", p, dati);
      await toccaProgetto(p.id);
      return w.chiudi(`Progetto modificato: ${dati.name || s(p.name)}`, { cambiato: Object.keys(dati).filter((k) => !/^sintesi(At|Origine|Storico)$/.test(k)).map((k) => (k === "name" ? "nome" : k)) });
    },

    async scrivi_manuale(x = {}) {
      const azione = s(x.azione);
      const campi = () => {
        const d = {};
        for (const [da, a, max] of [["nome", "name", 120], ["categoria", "category", 60], ["indirizzo", "address", 200], ["telefono", "phone", 40], ["email", "email", 120], ["sito", "url", 300], ["note", "notes", 4000]]) {
          if (s(x[da])) d[a] = s(x[da]).slice(0, max);
        }
        return d;
      };
      if (azione === "crea") {
        const type = { persona: "person", informazione: "info" }[s(x.voce)] || "shop";
        const d = campi();
        if (!d.name) return { errore: "crea: manca il nome." };
        // Una persona sta in rubrica solo per chi la scrive; il resto del manuale è della casa, salvo che si dica di no.
        const vis = type === "person" || x.condivisa === false || !hid ? "private" : "shared";
        const w = await giro("scrivi_manuale", azione); if (w.troppe) return w.troppe;
        const id = await w.crea("manual_entries", { type, name: d.name, category: d.category || "", address: d.address || "", phone: d.phone || "", email: d.email || "", url: d.url || "", notes: d.notes || "" }, vis);
        return w.chiudi(`${type === "person" ? "Aggiunto alla rubrica" : "Aggiunto al manuale"}: ${d.name}`, { codice: codice("v", { tipo: "voce", id, titolo: d.name, sotto: "" }), visibile_a: vis === "shared" ? "tutti e due" : "solo tu" });
      }
      const v = await trova("manual_entries", "voce", x.codice);
      if (!v) return manca("della voce", "manuale");
      const w = await giro("scrivi_manuale", azione); if (w.troppe) return w.troppe;
      if (azione === "elimina") { await w.elimina("manual_entries", v); return w.chiudi(`Voce eliminata: ${s(v.name)}`); }
      if (azione !== "modifica") return { errore: `Azione sconosciuta: ${azione}.` };
      const dati = Object.fromEntries(Object.entries(campi()).filter(([k, val]) => val !== s(v[k])));
      if (!Object.keys(dati).length) return { errore: "Niente da cambiare: scrivi il campo nuovo." };
      await w.modifica("manual_entries", v, dati);
      return w.chiudi(`Voce modificata: ${dati.name || s(v.name)}`, v.googleId && (dati.phone || dati.email || dati.address) ? { nota: "La voce è collegata a un contatto Google: telefono, mail e indirizzo si riallineano da lì." } : {});
    },

    async registro_chat() {
      const docs = (await db.collection("mcp_registro").where("ownerUid", "==", uid).orderBy("creato", "desc").limit(25).get()).docs;
      return { scritture: docs.map((d) => { const r = d.data(); return { azione: `a:${d.id}`, quando: `${giorno(r.creato)}`, cosa: s(r.riassunto), ...(r.annullata ? { annullata: true } : {}) }; }) };
    },

    async annulla({ azione: cod } = {}) {
      const id = /^a:([A-Za-z0-9_-]+)$/.exec(s(cod).replace(/[[\]\s]/g, ""))?.[1];
      const ref = id ? db.collection("mcp_registro").doc(id) : null;
      const snap = ref ? await ref.get() : null;
      const r = snap?.exists ? snap.data() : null;
      if (!r || r.ownerUid !== uid) return { errore: "Codice dell'azione sconosciuto: guarda le ultime con registro_chat." };
      if (r.annullata) return { errore: "Già annullata." };
      const saltati = [];
      for (const p of [...(r.passi || [])].reverse()) {
        const doc = db.collection(p.coll).doc(p.id);
        const ora = await doc.get();
        if (p.op === "crea") { if (ora.exists) await doc.delete(); }
        else if (p.op === "modifica") {
          if (!ora.exists) { saltati.push("una cosa modificata nel frattempo è stata eliminata"); continue; }
          await doc.update({ ...(p.prima || {}), ...Object.fromEntries((p.assenti || []).map((k) => [k, FieldValue.delete()])), updatedAt: TS() });
        } else if (p.op === "elimina") { if (!ora.exists) await doc.set(p.copia); }
      }
      await ref.update({ annullata: TS() });
      return { ok: true, fatto: `Annullato: ${s(r.riassunto)}`, ...(saltati.length ? { nota: saltati.join("; ") } : {}) };
    },
  };
}
