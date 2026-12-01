// Congedi (1/12, richiesta di Mattia): il piano dei congedi per una nascita, per tutti e due. Nasce da una pagina fatta
// in chat con Claude; qui prende la grammatica dell'app. Regole e conti in core/congedo.js (niente di personale nel
// codice: il repository è pubblico); i dati della casa in `leave_plans`, un documento per casa:
//
// leave_plans { nascita «AAAA-MM-GG» (prevista, poi quella vera), dipendente (uid del genitore dipendente),
//               integrazione (punti % che l'azienda aggiunge all'indennità INPS), reddito (annuo dell'autonoma, o null),
//               fatte [id delle scadenze spuntate] }
//
// Il modulo è di tutti e due: chi guarda è «Tu», l'altra persona ha il suo nome (dalla casa), e i testi dei fogli le parlano
// in seconda persona (core/congedo.js, `persona`). In alto tre pillole, come nella pagina Progetto: Insieme, Tu e l'altra
// persona, in quest'ordine per chiunque guardi (la vista ricordata è il ruolo, `dip` o `aut`). Ogni vista ha
// le sue scadenze, con il giorno a sinistra e la spunta a destra come i task (le spunte sono della casa: le vedete in
// due), e sotto «Cosa spetta»: righe che aprono un foglio di sola lettura. In Insieme ci sono le scadenze di tutti,
// con il nome di chi tocca, i sostegni, le cose da verificare, le fonti e i dati del piano.
// Senza piano: il + in basso a destra apre il foglio dei dati (data, chi è dipendente, integrazione, reddito). Con il
// piano il + non c'è: non c'è niente da aggiungere, i dati si correggono dalla riga «Dati del piano».
import { el, icon, toast, fascia, vuoto, fab, attesa, colonnaGiorno, testoRicco, nomeProprio } from "../../core/ui.js";
import { create, update, remove, watchVisible, VIS } from "../../core/db.js";
import { session } from "../../core/auth.js";
import { getHousehold } from "../../core/household.js";
import { openSheet } from "../../components/sheet.js";
import { giorno, dataLunga, scadenze, strumenti, integrazione, FONTI, persona } from "../../core/congedo.js";

export const id = "congedo";
export const title = "Congedi";
export const nav = false; // dal menu a sinistra; chi vuole la mette nella barra in basso
const navIcon = "persone";
export { navIcon as icon };

const COLL = "leave_plans";
const CHIAVE_VISTA = "macroapp.congedo.vista"; // "insieme" | "dip" | "aut"
const leggi = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } };
const scrivi = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

/** Numero scritto all'italiana («24.000», «20,5») o niente. */
function numero(s) {
  const t = String(s || "").trim().replace(/\./g, "").replace(",", ".");
  const n = Number(t);
  return t && Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Le due persone del piano viste da chi guarda: uid del dipendente (`dip`) e dell'altra (`aut`), `chi` per i testi
 * (core/congedo.js), i nomi delle pillole e il loro ordine (prima chi guarda).
 */
function persone(piano, casa, dipendente = piano?.dipendente) {
  const io = session.user.uid;
  const membri = casa?.members?.length ? casa.members : [io];
  const dip = membri.includes(dipendente) ? dipendente : io;
  const aut = membri.find((m) => m !== dip) || null;
  const nomeDi = (uid) => (uid && nomeProprio(casa?.memberNames?.[uid])) || "l'altra persona";
  const chi = { dip: { tu: dip === io, nome: nomeDi(dip) }, aut: { tu: aut === io, nome: nomeDi(aut) } };
  const pillola = (ruolo) => (chi[ruolo].tu ? "Tu" : persona(chi[ruolo]).Sogg);
  return { dip, aut, io, membri, chi, nomeDi,
    nomi: { insieme: "Insieme", dip: pillola("dip"), aut: pillola("aut") },
    ordine: aut === io ? ["insieme", "aut", "dip"] : ["insieme", "dip", "aut"] };
}

/** Foglio di sola lettura di una riga di «Cosa spetta». */
function apriStrumento(s) {
  openSheet({ title: s.titolo, body: el("div.sintesi-testo", { style: "margin-top:14px" }, ...testoRicco(s.testo)) });
}

function apriFonti() {
  openSheet({
    title: "Fonti",
    body: [
      el("p.meta", { style: "margin-top:14px" }, "Le pagine lette il 1° dicembre 2026 per scrivere queste regole. CCNL, manovra e misura regionale vengono da fonti secondarie."),
      ...FONTI.map((f) => el("a.riga", { href: f.url, target: "_blank", rel: "noopener" },
        el("div.testo", {}, el("b", {}, f.nome)), icon("freccia", "riga__freccia"))),
    ],
  });
}

/** Foglio dei dati del piano: nuovo (dal +) o da correggere. Invio sulla data salva: è l'unico campo obbligatorio. */
export function apriDati(piano, casa) {
  let p = persone(piano, casa);
  let dipendente = p.dip;
  const nascita = el("input", { type: "date", value: piano?.nascita || "", autofocus: true, enterkeyhint: "done" });
  const quota = el("input", { value: piano ? String(integrazione(piano)).replace(".", ",") : "", inputmode: "decimal", autocomplete: "off", placeholder: "0" });
  const reddito = el("input", { value: piano?.reddito ? String(piano.reddito) : "", inputmode: "numeric", autocomplete: "off", placeholder: "Facoltativo: serve per le stime" });
  const chi = el("div.segmenti", { style: "padding-top:0" });
  // Le etichette dicono di chi è l'azienda e di chi il reddito, e cambiano scegliendo chi è dipendente.
  const etichettaQuota = el("label");
  const etichettaReddito = el("label");
  const disegnaChi = () => {
    p = persone(piano, casa, dipendente);
    chi.replaceChildren(...p.membri.map((uid) => el("button.pillola", {
      type: "button", class: uid === dipendente ? "on" : "", onclick: () => { dipendente = uid; disegnaChi(); },
    }, uid === p.io ? "Io" : persona({ nome: p.nomeDi(uid) }).Sogg)));
    etichettaQuota.textContent = `Integrazione ${p.chi.dip.tu ? "della tua azienda" : `dell'azienda di ${p.chi.dip.nome}`}, %`;
    etichettaReddito.textContent = p.chi.aut.tu ? "Il tuo reddito annuo, €" : p.aut ? `Reddito annuo di ${p.chi.aut.nome}, €` : "Reddito annuo di chi è autonoma, €";
  };
  disegnaChi();

  const sheet = openSheet({
    title: piano ? "Dati del piano" : "Nuovo piano",
    body: [
      el("div.campo", { style: "margin-top:14px" }, el("label", {}, "Nascita, prevista o avvenuta"), nascita),
      p.membri.length > 1 ? el("div.campo", {}, el("label", {}, "Chi è dipendente"), chi) : null,
      el("div.campo", {}, etichettaQuota, quota),
      el("div.campo", {}, etichettaReddito, reddito),
      el("p.meta", {}, "Il piano vale per un genitore dipendente del settore privato e l'altra autonoma in Gestione separata INPS. Questi dati li vedete solo voi due."),
      piano ? el("div.foglio__piede", {},
        el("button.btn.btn--pericolo", { type: "button", onclick: () => { sheet.close(); remove(COLL, piano.id); toast("Piano eliminato"); } }, icon("cestino"), "Elimina"),
      ) : null,
    ].filter(Boolean),
    onConfirm: () => {
      if (!giorno(nascita.value)) { nascita.focus(); return false; }
      const dati = { nascita: nascita.value, dipendente, integrazione: numero(quota.value) ?? 0, reddito: numero(reddito.value) || null };
      if (piano) { update(COLL, piano.id, dati); toast("Piano aggiornato"); }
      else { create(COLL, { ...dati, fatte: [] }, session.householdId ? VIS.SHARED : VIS.PRIVATE); toast("Piano creato"); }
    },
  });
  nascita.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sheet.confirm(); } });
  return sheet;
}

export function mount(container) {
  let piano = null;
  let casa = null;
  let vista = leggi(CHIAVE_VISTA, "insieme");
  const dati = attesa(["piano", "casa"], () => render());
  const pillole = el("div.segmenti.segmenti--schede");
  const corpo = el("div");
  const piu = fab("Nuovo piano", () => apriDati(null, casa));
  piu.hidden = true;

  function scegli(v) { vista = v; scrivi(CHIAVE_VISTA, v); render(); }

  function spunta(s, fatta) {
    const fatte = new Set(piano.fatte || []);
    if (fatta) fatte.delete(s.id); else fatte.add(s.id);
    update(COLL, piano.id, { fatte: [...fatte] });
  }

  function rigaScadenza(s, p, fatte) {
    const fatta = fatte.has(s.id);
    const colonna = colonnaGiorno(s.data);
    const oggi = new Date(); oggi.setHours(0, 0, 0, 0);
    if (s.data && !fatta && s.data < oggi) colonna.classList.add("tardi");
    const sotto = [vista === "insieme" && s.chi !== "insieme" ? p.nomi[s.chi] : null, s.sotto,
      s.data && s.data.getFullYear() !== oggi.getFullYear() ? String(s.data.getFullYear()) : null].filter(Boolean).join(" · ");
    return el("div.riga.riga--task.riga--a-capo", { class: fatta ? "fatta" : "", "data-id": s.id },
      colonna,
      el("div.testo", {}, el("b", {}, s.testo), sotto ? el("span", {}, sotto) : null),
      el("button.spunta", { type: "button", "aria-label": fatta ? "Riapri" : "Fatto", onclick: () => spunta(s, fatta) }, icon("spunta")));
  }

  const rigaStrumento = (s) => el("div.riga", { "data-id": s.id, onclick: () => apriStrumento(s) },
    el("div.pallino", {}, icon(s.icona)),
    el("div.testo", {}, el("b", {}, s.titolo), el("span", {}, s.sotto)),
    icon("freccia", "riga__freccia"));

  function render() {
    if (!dati.pronta()) return;
    piu.hidden = !(dati.ha("piano") && !piano);
    if (!piano) {
      pillole.replaceChildren();
      corpo.replaceChildren(...(dati.ha("piano")
        ? [vuoto("Nessun piano dei congedi", "Tocca + e scrivi la data prevista: scadenze e periodi si calcolano da lì.")]
        : []));
      return;
    }
    const p = persone(piano, casa);
    if (!["insieme", "dip", "aut"].includes(vista)) vista = "insieme";
    pillole.replaceChildren(...p.ordine.map((v) => el("button.pillola", {
      type: "button", class: vista === v ? "on" : "", "data-vista": v, onclick: () => scegli(v),
    }, p.nomi[v])));

    const fatte = new Set(piano.fatte || []);
    const mie = scadenze(piano).filter((s) => vista === "insieme" || s.chi === vista);
    const aperte = mie.filter((s) => !fatte.has(s.id));
    const chiuse = mie.filter((s) => fatte.has(s.id));
    const cose = strumenti(piano, p.chi).filter((s) => s.chi === vista);
    const n = giorno(piano.nascita);
    const quota = integrazione(piano);

    corpo.replaceChildren(...[
      fascia("Scadenze"),
      ...aperte.map((s) => rigaScadenza(s, p, fatte)),
      !aperte.length ? el("p.meta", { style: "padding:12px 0" }, "Tutto fatto.") : null,
      chiuse.length ? fascia("Fatte") : null,
      ...chiuse.map((s) => rigaScadenza(s, p, fatte)),
      fascia(vista === "insieme" ? "Per tutti e due" : "Cosa spetta"),
      ...cose.map(rigaStrumento),
      vista === "insieme" ? el("div.riga", { "data-id": "fonti", onclick: apriFonti },
        el("div.pallino", {}, icon("info")), el("div.testo", {}, el("b", {}, "Fonti"), el("span", {}, "schede INPS e pagine lette")),
        icon("freccia", "riga__freccia")) : null,
      vista === "insieme" ? fascia("Piano") : null,
      vista === "insieme" ? el("div.riga", { "data-id": "dati", onclick: () => apriDati(piano, casa) },
        el("div.pallino", {}, icon("impostazioni")),
        el("div.testo", {}, el("b", {}, "Dati del piano"),
          el("span", {}, [n ? `nascita ${dataLunga(n)}` : null, quota ? `integrazione ${String(quota).replace(".", ",")}%` : null].filter(Boolean).join(" · "))),
        icon("freccia", "riga__freccia")) : null,
    ].filter(Boolean));
  }

  container.append(pillole, corpo, piu);
  getHousehold().then((h) => { casa = h; }).catch(() => {}).finally(() => { dati.arriva("casa"); render(); });
  const stop = watchVisible(COLL, {}, (docs) => { piano = docs[0] || null; dati.arriva("piano"); render(); });
  return () => { stop(); dati.ferma(); piu.remove(); };
}
