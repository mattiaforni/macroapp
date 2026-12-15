// Prova senza rete del collegamento con TC Matchmaking (functions/src/tennis/matchmaking.js): il codice, le richieste
// alla function `dd` (con un TC Matchmaking finto che risponde come quello vero), le novità da notificare e il giro.
//   node functions/strumenti/prova-matchmaking.mjs
import assert from "node:assert/strict";
import { codiceValido, chiama, novita, giro, quando, sitoApp, MatchmakingError } from "../src/tennis/matchmaking.js";

const CHIAVE = "abcdefghijklmnopqrstuvwxyzABCD_-";
assert.deepEqual(codiceValido(` tcm:tc-circolo-prova:${CHIAVE} `), { progetto: "tc-circolo-prova", chiave: CHIAVE });
for (const x of ["", `tcm:tc:${CHIAVE}`, `tcm:tc-circolo:${CHIAVE}x`, `tc-circolo:${CHIAVE}`, `tcm:Tc-Circolo:${CHIAVE}`, `tcm:evil.com/x:${CHIAVE}`]) assert.equal(codiceValido(x), null, x);
assert.equal(sitoApp("tc-prova", "2027-05-12"), "https://tc-prova.web.app/?giorno=2027-05-12");
assert.equal(sitoApp("tc-prova", "2027-05-12", "https://tc-altro.web.app"), "https://tc-altro.web.app/?giorno=2027-05-12");
assert.equal(sitoApp("tc-prova", "", "https://evil.com"), "https://tc-prova.web.app/");
assert.equal(quando({ giorno: "2027-05-13", dalle: "19:00" }), "gio 13 mag alle 19:00");

// TC Matchmaking finto: risponde solo all'indirizzo giusto, col codice giusto.
const viste = [];
let match = [];
const fetch = async (url, o) => {
  assert.equal(url, "https://europe-west1-tc-prova.cloudfunctions.net/dd", "solo verso la function dd del progetto del codice");
  const corpo = JSON.parse(o.body);
  viste.push(corpo.azione);
  const json = (status, x) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });
  if (o.headers.Authorization !== `Bearer ${CHIAVE}`) return json(401, { errore: "Codice non valido o revocato", motivo: "codice" });
  if (corpo.azione === "chi") return json(200, { ok: true, nome: "Mattia F", sito: "" });
  if (corpo.azione === "miei") return json(200, { ok: true, match });
  if (corpo.azione === "pubblica" && corpo.dalle < "08:00") return json(400, { errore: "Quell'orario è già passato", motivo: "dati" });
  return json(200, { ok: true, id: "m9" });
};
const conto = { progetto: "tc-prova", chiave: CHIAVE };
assert.equal((await chiama(conto, "chi", {}, { fetch })).nome, "Mattia F");
await assert.rejects(chiama({ ...conto, chiave: "x".repeat(32) }, "chi", {}, { fetch }), (e) => e instanceof MatchmakingError && e.codice === "codice");
await assert.rejects(chiama(conto, "pubblica", { dalle: "07:00" }, { fetch }), (e) => e.codice === "dati" && /passato/.test(e.message));
await assert.rejects(chiama(conto, "chi", {}, { fetch: async () => { throw new Error("ECONNRESET"); } }), (e) => e.codice === "rete");

// Novità: al primo giro niente; poi chi si unisce ai miei e la conferma in quello di un altro, una volta sola.
const mio = (adesioni) => ({ id: "m1", giorno: "2027-05-13", dalle: "19:00", ruolo: "autore", autore: null, campo: "", adesioni });
const suo = (ruolo) => ({ id: "m2", giorno: "2027-05-14", dalle: "18:00", ruolo, autore: "Marco B", campo: "Campo 4", adesioni: [{ chi: "io", nome: "Mattia F", confermato: ruolo === "confermato" }] });
let x = novita(null, [mio([{ chi: "luca", nome: "Luca R" }]), suo("aderito")]);
assert.equal(x.messaggi.length, 0, "al primo giro si prende nota");
x = novita(x.visti, [mio([{ chi: "luca", nome: "Luca R" }, { chi: "anna", nome: "Anna V", messaggio: "ci sto" }]), suo("confermato")]);
assert.deepEqual(x.messaggi.map((m) => m.titolo), ["Anna V si unisce al tuo match", "Match confermato: ven 14 mag alle 18:00"]);
assert.match(x.messaggi[0].testo, /gio 13 mag alle 19:00 · «ci sto»/);
assert.match(x.messaggi[1].testo, /Marco B ha confermato .* Campo 4/);
assert.equal(x.messaggi[0].url, "/#/tennis");
assert.equal(novita(x.visti, [mio([{ chi: "luca", nome: "Luca R" }, { chi: "anna", nome: "Anna V" }]), suo("confermato")]).messaggi.length, 0, "una volta sola");

// Il giro: un conto buono riceve le notifiche; uno revocato si segna e non si richiama.
const docs = new Map([
  ["mattia", { progetto: "tc-prova", chiave: CHIAVE, visti: novita(null, [mio([])]).visti }],
  ["altro", { progetto: "tc-prova", chiave: "y".repeat(32), visti: {} }],
]);
const db = { collection: (c) => { assert.equal(c, "tc_account"); return { get: async () => ({ docs: [...docs].map(([id, data]) => ({ id, data: () => data, ref: { update: async (u) => Object.assign(docs.get(id), u) } })) }) }; } };
const mandate = [];
const invia = async (uids, categoria, msg) => { mandate.push([uids, categoria, msg.titolo]); return 1; };
match = [mio([{ chi: "luca", nome: "Luca R" }])];
viste.length = 0;
assert.equal(await giro(db, invia, { fetch }), 1);
assert.deepEqual(mandate, [[["mattia"], "partite", "Luca R si unisce al tuo match"]]);
assert.equal(docs.get("altro").errore, "codice");
assert.deepEqual(docs.get("mattia").visti.m1.adesioni, ["luca"]);
viste.length = 0;
await giro(db, invia, { fetch });
assert.deepEqual(viste, ["miei"], "il conto revocato non si richiama");
assert.equal(mandate.length, 1);
console.log("prova-matchmaking: tutto bene");
