// Prova del connettore MCP per claude.ai senza rete (22/11, docs/PIANO-DRIVE-MCP.md, passo 4): Firestore finto
// (strumenti/finti.mjs), richieste HTTP finte alla function `mcp` (src/mcp.js → gestisciHttp). Controlla i metadati
// OAuth, la registrazione dei client (solo i ritorni di Claude), il consenso con l'ID token, PKCE e codice usabile una
// volta, i token (rinnovo con rotazione, scadenza), il 401 che fa partire l'accesso, il protocollo MCP (initialize,
// notifiche, strumenti), la privacy degli strumenti (come Chiedi) e le proposte, che sono l'unica cosa che si scrive.
// Uso: node functions/strumenti/prova-mcp.mjs (servono le dipendenze di functions).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { dbFinto } from "./finti.mjs";
import { readFileSync } from "node:fs";
import { gestisciHttp, ritornoAmmesso, COPERTURA } from "../src/mcp.js";

const O = "https://macroapp-b9bd0.web.app";
const ts = (x) => ({ toMillis: () => new Date(x).getTime(), toDate: () => new Date(x) });
const DATI = {
  households: { casa: { members: ["io", "lei"], memberNames: { io: "Mattia Rossi", lei: "Giulia Bianchi" } } },
  users: { io: { householdId: "casa", email: "mattia@example.com" }, lei: { householdId: "casa" } },
  projects: {
    tennis: { ownerUid: "io", householdId: "casa", visibility: "private", name: "Tennis", istruzioni: "Riassumi la lezione", sintesi: "## Dritto\nStato: migliora", createdAt: ts("2026-10-01") },
    casa: { ownerUid: "lei", householdId: "casa", visibility: "shared", name: "Casa al mare", createdAt: ts("2026-10-02") },
    suo: { ownerUid: "lei", householdId: "casa", visibility: "private", name: "Il suo", createdAt: ts("2026-10-03") },
  },
  journal_entries: {
    n1: { ownerUid: "io", householdId: "casa", visibility: "private", projectId: "tennis", titolo: "Rovescio", text: "Lezione: rovescio a due mani.", createdAt: ts("2026-10-12T18:00:00Z") },
    n2: { ownerUid: "lei", householdId: "casa", visibility: "private", titolo: "Privata di lei", text: "Rovescio segreto.", createdAt: ts("2026-10-13T18:00:00Z") },
  },
  tasks: {
    t1: { ownerUid: "io", householdId: "casa", visibility: "private", text: "Comprare le corde", done: false, projectId: "tennis", createdAt: ts("2026-11-01") },
    t2: { ownerUid: "lei", householdId: "casa", visibility: "private", text: "Regalo per Mattia", done: false, createdAt: ts("2026-11-02") },
    t3: { ownerUid: "lei", householdId: "casa", visibility: "shared", text: "Chiamare il tecnico", done: false, projectId: "casa", createdAt: ts("2026-11-03") },
  },
  expenses: {
    s1: { ownerUid: "lei", householdId: "casa", visibility: "shared", description: "Esselunga", amount: 80, paidBy: "lei", split: "equal", category: "carrello", date: ts("2026-12-01T11:00:00Z"), createdAt: ts("2026-12-01") },
    sAltra: { ownerUid: "altro", householdId: "altracasa", visibility: "shared", description: "Di un'altra casa", amount: 5, paidBy: "altro", split: "equal", date: ts("2026-12-02T11:00:00Z") },
  },
  shopping_items: {
    l1: { ownerUid: "lei", householdId: "casa", visibility: "shared", text: "Latte", detail: "", done: true, boughtAt: ts("2026-12-01"), count: 3, createdAt: ts("2026-10-01") },
    l2: { ownerUid: "io", householdId: "casa", visibility: "shared", text: "Pane", detail: "", done: false, addedBy: "io", count: 0, createdAt: ts("2026-10-02") },
  },
  manual_entries: {
    v1: { ownerUid: "io", householdId: "casa", visibility: "private", type: "person", name: "Luca Verdi", phone: "333", createdAt: ts("2026-10-01") },
    v2: { ownerUid: "lei", householdId: "casa", visibility: "private", type: "person", name: "Amica di lei", createdAt: ts("2026-10-01") },
  },
  recurring_expenses: { k1: { ownerUid: "io", householdId: "casa", visibility: "shared", description: "Affitto", amount: 900, paidBy: "io", split: "equal", every: "month", nextDate: ts("2027-01-01T11:00:00Z"), active: true, createdAt: ts("2026-10-01") } },
  tennis_players: { g1: { ownerUid: "io", householdId: "casa", visibility: "private", nome: "Paolo", livello: "4.1", createdAt: ts("2026-12-10") },
    g2: { ownerUid: "lei", householdId: "casa", visibility: "private", nome: "Compagna di doppio di lei", createdAt: ts("2026-12-11") } },
  tennis_matches: { m1: { ownerUid: "io", householdId: "casa", visibility: "private", stato: "fissata", giorno: "2026-12-18", ora: "19:00", conNome: "Paolo", durata: 90, inviti: [{ pid: "g1", nome: "Paolo", stato: "si" }], createdAt: ts("2026-12-14") } },
  tennis_account: { io: { ownerUid: "io", sito: "https://circolo.wansport.com", utente: "mattia", password: "x" } },
  leave_plans: {},
  scansioni: { casa_800: { ownerUid: "lei", householdId: "casa", visibility: "shared", ean: "800", nome: "Crema di nocciole", marca: "Marca", indice: 62, fascia: "buono", scansionataAt: ts("2026-12-05"), createdAt: ts("2026-12-05") } },
  prodotti: { 800: { ean: "800", trovato: true, nome: "Crema di nocciole", marca: "Marca", indice: 62, fascia: "buono", nutrienti: { kcal: 600 }, additivi: [] },
    900: { ean: "900", trovato: true, nome: "Mai scansionato dalla casa", indice: 10 } },
  bank_connections: { lei: { ownerUid: "lei", active: true, aspsp: { name: "Banca di lei" }, accounts: [] } },
  proposals: {},
  domande: { d1: { ownerUid: "io", householdId: "casa", visibility: "private", tipo: "settimana", stato: "fatta", turni: [{ domanda: "", risposta: "Settimana tranquilla." }], createdAt: ts("2026-12-13") },
    d2: { ownerUid: "lei", householdId: "casa", visibility: "private", tipo: "settimana", stato: "fatta", turni: [{ risposta: "La settimana di lei." }], createdAt: ts("2026-12-13") } },
  notes: {}, consumi: { io_202612: { ownerUid: "io", mese: "2026-12", claude: { usd: 3.456, chiamate: 20 }, gemini: { usd: 0.1 }, voci: { chiedi: { usd: 1.2 } } } },
  recipes: {
    pane: { ownerUid: "lei", householdId: "casa", visibility: "shared", nome: "Pane di casa", porzioni: 4, createdAt: ts("2026-11-20"),
      ingredienti: [{ id: "i1", nome: "farina 0", quantita: 500, unita: "g" }, { id: "i2", nome: "sale", quantita: null, unita: "" }],
      passi: [{ titolo: "Impasto", testo: "Mescola {i1} e {i2}.", secondi: null }, { titolo: "", testo: "Cuoci.", secondi: 2100 }], note: "" },
    segreta: { ownerUid: "lei", householdId: "casa", visibility: "private", nome: "Torta a sorpresa", porzioni: 8, ingredienti: [], passi: [], createdAt: ts("2026-11-21") },
  },
};
const db = dbFinto(DATI);
const verificaIdToken = async (t) => { if (t === "idtoken-io") return { uid: "io" }; throw new Error("token non valido"); };
const fetchFn = async (url) => {
  if (url === "https://claude.ai/oauth/claude-metadata") {
    return new Response(JSON.stringify({ client_id: url, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none" }), { status: 200 });
  }
  return new Response("no", { status: 404 });
};
// Notifiche all'altra persona e sito del circolo: finti, per vedere cosa parte.
const avvisi = [];
const wansport = { accedi: async (conto) => ({ utente: conto.utente }), liberiNeiGiorni: async (sessione, giorni) => Object.fromEntries(giorni.map((g) => [g, [
  { id: "c1", nome: "Campo 1", liberi: ["18:00", "19:00"] }, { id: "muro", nome: "Muro", liberi: ["18:00"] }, { id: "c2", nome: "Campo 2", liberi: [] }]])) };
DATI.users.io.tennis = { circolo: { utente: "mattia", esclusi: ["muro"] }, giorni: { 1: ["19:00"] }, durata: 90 };
const opz = { db, verificaIdToken, fetchFn, clientGoogle: null, wansport, avvisa: async (coll, id, evento, extra) => { avvisi.push({ coll, id, evento, ...extra }); }, tokenServer: async () => { throw Object.assign(new Error("non collegato"), { details: { motivo: "non-collegato" } }); } };

/** Una richiesta alla function come la manda Firebase Hosting; ritorna { status, headers, body }. */
async function chiama(metodo, path, { body = undefined, auth = null, host = "macroapp-b9bd0.web.app" } = {}) {
  const out = { status: 200, headers: {}, body: undefined };
  const res = {
    set(k, v) { out.headers[k.toLowerCase()] = v; return res; },
    status(n) { out.status = n; return res; },
    json(x) { out.body = x; return res; },
    end() { return res; },
  };
  await gestisciHttp({ method: metodo, path, headers: { host, "x-forwarded-host": host, ...(auth ? { authorization: `Bearer ${auth}` } : {}) }, body }, res, opz);
  return out;
}
const sfidaDi = (v) => createHash("sha256").update(v).digest("base64url");
const VERIFICA = "verificatore-segreto-lungo-abbastanza-per-pkce-0123456789";
const RITORNO = "https://claude.ai/api/mcp/auth_callback";

// 1. Metadati: risorsa protetta e server di autorizzazione sull'origine dell'app.
const r1 = await chiama("GET", "/.well-known/oauth-protected-resource/mcp");
assert.equal(r1.body.resource, `${O}/mcp`);
assert.deepEqual(r1.body.authorization_servers, [O]);
assert.equal((await chiama("GET", "/.well-known/oauth-protected-resource")).body.resource, `${O}/mcp`);
const m = (await chiama("GET", "/.well-known/oauth-authorization-server")).body;
assert.equal(m.issuer, O);
assert.equal(m.authorization_endpoint, `${O}/collega-claude`);
assert.equal(m.token_endpoint, `${O}/oauth/token`);
assert.equal(m.registration_endpoint, `${O}/oauth/registra`);
assert.deepEqual(m.code_challenge_methods_supported, ["S256"]);
assert.deepEqual(m.token_endpoint_auth_methods_supported, ["none"]);
assert.equal(m.client_id_metadata_document_supported, true, "CIMD: Claude usa la sua identità pubblicata");
assert.equal((await chiama("GET", "/.well-known/oauth-authorization-server", { host: "macroapp-b9bd0.firebaseapp.com" })).body.issuer, "https://macroapp-b9bd0.firebaseapp.com");
assert.equal(r1.headers["cache-control"], "no-store");

// 2. Senza token: 401 con l'indirizzo dei metadati (così claude.ai fa partire l'accesso); GET e token sbagliato idem.
const r2 = await chiama("POST", "/mcp", { body: { jsonrpc: "2.0", id: 1, method: "initialize", params: {} } });
assert.equal(r2.status, 401);
assert.match(r2.headers["www-authenticate"], /^Bearer resource_metadata="https:\/\/macroapp-b9bd0\.web\.app\/\.well-known\/oauth-protected-resource\/mcp"/);
assert.equal((await chiama("POST", "/mcp", { auth: "inventato", body: {} })).status, 401);
assert.match((await chiama("POST", "/mcp", { auth: "inventato", body: {} })).headers["www-authenticate"], /error="invalid_token"/);

// 3. Registrazione dinamica: solo i ritorni di Claude (o un loopback); client pubblici.
assert.ok(ritornoAmmesso(RITORNO) && ritornoAmmesso("https://claude.com/api/mcp/auth_callback") && ritornoAmmesso("http://localhost:33418/callback"));
assert.ok(!ritornoAmmesso("https://cattivo.example/callback") && !ritornoAmmesso("https://claude.ai/altro") && !ritornoAmmesso("https://claude.ai.example.com/api/mcp/auth_callback"));
const cattivo = await chiama("POST", "/oauth/registra", { body: { client_name: "Furbo", redirect_uris: ["https://cattivo.example/cb"] } });
assert.equal(cattivo.status, 400);
assert.equal(cattivo.body.error, "invalid_redirect_uri");
assert.equal((await chiama("POST", "/oauth/registra", { body: { redirect_uris: [RITORNO], token_endpoint_auth_method: "client_secret_basic" } })).status, 400);
const reg = await chiama("POST", "/oauth/registra", { body: { client_name: "Claude", redirect_uris: [RITORNO], grant_types: ["authorization_code", "refresh_token"], token_endpoint_auth_method: "none" } });
assert.equal(reg.status, 201);
const CID = reg.body.client_id;
assert.match(CID, /^dd_/);
assert.equal(reg.body.token_endpoint_auth_method, "none");

// 4. Verifica della richiesta (la pagina di consenso) e consenso con l'ID token di Firebase.
const richiesta = { response_type: "code", client_id: CID, redirect_uri: RITORNO, state: "stato-1", code_challenge: sfidaDi(VERIFICA), code_challenge_method: "S256", scope: "dati", resource: `${O}/mcp` };
const v = await chiama("POST", "/oauth/verifica", { body: richiesta });
assert.equal(v.status, 200);
assert.deepEqual(v.body, { cliente: "Claude", ritorno: "claude.ai" });
assert.equal((await chiama("POST", "/oauth/verifica", { body: { ...richiesta, redirect_uri: "https://cattivo.example/cb" } })).body.error, "invalid_request", "ritorno non registrato");
assert.equal((await chiama("POST", "/oauth/verifica", { body: { ...richiesta, code_challenge_method: "plain" } })).body.error, "invalid_request", "PKCE S256 obbligatorio");
assert.equal((await chiama("POST", "/oauth/consenti", { body: { ...richiesta, redirect_uri: "https://cattivo.example/cb", idToken: "idtoken-io" } })).status, 400, "il consenso ricontrolla tutto");
assert.equal((await chiama("POST", "/oauth/verifica", { body: { ...richiesta, resource: "https://altro.example/mcp" } })).body.error, "invalid_target");
assert.equal((await chiama("POST", "/oauth/consenti", { body: { ...richiesta, idToken: "falso" } })).status, 401, "ID token falso");
const c = await chiama("POST", "/oauth/consenti", { body: { ...richiesta, idToken: "idtoken-io" } });
assert.equal(c.status, 200);
const ritorno = new URL(c.body.redirect);
assert.equal(`${ritorno.origin}${ritorno.pathname}`, RITORNO);
assert.equal(ritorno.searchParams.get("state"), "stato-1");
assert.equal(ritorno.searchParams.get("iss"), O);
const codice = ritorno.searchParams.get("code");
assert.ok(codice && !DATI.mcp_codici[codice], "nel database solo l'hash del codice");

// 5. Token: PKCE sbagliato no; giusto sì (una volta sola).
const sbagliato = await chiama("POST", "/oauth/token", { body: { grant_type: "authorization_code", code: codice, client_id: CID, redirect_uri: RITORNO, code_verifier: "altro-verificatore-che-non-va-bene-0123456789-abcdef" } });
assert.equal(sbagliato.body.error, "invalid_grant");
// Il codice si è consumato anche col tentativo sbagliato: se ne chiede un altro.
const c2 = new URL((await chiama("POST", "/oauth/consenti", { body: { ...richiesta, idToken: "idtoken-io" } })).body.redirect).searchParams.get("code");
const t = await chiama("POST", "/oauth/token", { body: { grant_type: "authorization_code", code: c2, client_id: CID, redirect_uri: RITORNO, code_verifier: VERIFICA, resource: `${O}/mcp` } });
assert.equal(t.status, 200);
assert.equal(t.body.token_type, "Bearer");
assert.equal(t.body.expires_in, 3600);
assert.ok(t.body.access_token && t.body.refresh_token);
assert.equal((await chiama("POST", "/oauth/token", { body: { grant_type: "authorization_code", code: c2, client_id: CID, code_verifier: VERIFICA } })).body.error, "invalid_grant", "un codice vale una volta");
assert.ok(!Object.keys(DATI.mcp_token).includes(t.body.access_token), "nel database solo gli hash dei token");
const A = t.body.access_token;

// 6. MCP: initialize, notifiche, strumenti.
const rpc = async (method, params = {}, id = 1) => (await chiama("POST", "/mcp", { auth: A, body: { jsonrpc: "2.0", id, method, params } })).body;
const init = await rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "Anthropic/ClaudeAI", version: "1" } });
assert.equal(init.result.protocolVersion, "2025-11-25");
assert.equal(init.result.serverInfo.name, "debiti-e-doveri");
assert.ok(init.result.capabilities.tools);
assert.match(init.result.instructions, /proponi/);
assert.equal((await rpc("initialize", { protocolVersion: "1999-01-01" })).result.protocolVersion, "2025-11-25", "versione sconosciuta: la più recente");
const notifica = await chiama("POST", "/mcp", { auth: A, body: { jsonrpc: "2.0", method: "notifications/initialized" } });
assert.equal(notifica.status, 202);
assert.equal((await chiama("GET", "/mcp", { auth: A })).status, 405);
const strumenti = (await rpc("tools/list")).result.tools;
const nomi = strumenti.map((x) => x.name);
for (const n of ["cerca_note", "leggi_nota", "spese", "task", "eventi", "progetti", "manuale", "lista", "ricette", "documenti", "leggi_documento", "proponi",
  "ricorrenti", "congedi", "partite", "campi_liberi", "scansioni", "banca", "proposte", "revisioni", "bozze", "profilo",
  "scrivi_task", "scrivi_lista", "scrivi_spesa", "scrivi_ricorrente", "scrivi_nota", "scrivi_progetto", "scrivi_manuale", "registro_chat", "annulla"]) assert.ok(nomi.includes(n), n);
assert.equal(new Set(nomi).size, nomi.length, "nessun nome doppio");
assert.match(init.result.instructions, /scrivi_/);
assert.equal(strumenti.find((x) => x.name === "scrivi_spesa").annotations.readOnlyHint, false);
assert.equal(strumenti.find((x) => x.name === "scrivi_spesa").annotations.destructiveHint, true);
assert.equal(strumenti.find((x) => x.name === "registro_chat").annotations.readOnlyHint, true);
assert.deepEqual(strumenti.find((x) => x.name === "proponi").inputSchema.properties.tipo.enum, ["evento", "evento_modifica", "nota", "ricetta", "congedo"], "il resto la chat lo scrive da sé");
// Copertura: ogni collezione delle regole di Firestore è raggiunta da uno strumento che c'è, o esclusa con un perché.
const regole = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
const collezioni = [...regole.matchAll(/^\s*match \/([a-z_]+)\/\{/gm)].map((x) => x[1]).filter((c) => c !== "databases");
assert.ok(collezioni.length > 25 && collezioni.includes("mcp_registro"));
for (const c of collezioni) {
  const come = COPERTURA[c];
  assert.ok(come, `la collezione ${c} delle regole non è in COPERTURA (src/mcp.js): uno strumento che la legge, o «no: perché»`);
  if (Array.isArray(come)) for (const n of come) assert.ok(nomi.includes(n), `${c}: lo strumento ${n} non c'è`);
  else assert.match(come, /^no: .+/);
}
for (const c of Object.keys(COPERTURA)) assert.ok(collezioni.includes(c), `COPERTURA nomina ${c}, che non è nelle regole`);
assert.ok(strumenti.every((x) => x.name.length <= 64 && x.title && x.inputSchema?.type === "object"));
assert.equal(strumenti.find((x) => x.name === "cerca_note").annotations.readOnlyHint, true);
assert.equal(strumenti.find((x) => x.name === "proponi").annotations.readOnlyHint, false);
assert.ok(strumenti.find((x) => x.name === "proponi").inputSchema.properties.tipo.enum.includes("nota"));
assert.ok(strumenti.find((x) => x.name === "proponi").inputSchema.properties.tipo.enum.includes("ricetta"));
assert.ok(strumenti.find((x) => x.name === "proponi").inputSchema.properties.tipo.enum.includes("congedo"));
assert.deepEqual(strumenti.find((x) => x.name === "proponi").inputSchema.properties.dipendente.enum, ["io", "altra"]);
assert.equal(strumenti.find((x) => x.name === "proponi").inputSchema.properties.ingredienti.type, "array");
assert.equal((await rpc("metodo/inventato")).error.code, -32601);

// 7. Privacy come in Chiedi: mai le cose private dell'altra persona. I codici valgono da una chiamata all'altra.
const call = async (name, args) => { const r = (await rpc("tools/call", { name, arguments: args })).result; return { ...r, dati: JSON.parse(r.content[0].text) }; };
const note = await call("cerca_note", { testo: "rovescio" });
assert.deepEqual(note.dati.note.map((x) => x.titolo), ["Rovescio"], "solo le note che vedo");
const cod = note.dati.note[0].codice;
assert.equal(cod, "n:n1", "codice stabile");
assert.match((await call("leggi_nota", { codice: cod })).dati.testo, /due mani/, "il codice vale nella chiamata dopo");
assert.ok((await call("leggi_nota", { codice: "n:n2" })).dati.errore, "una nota privata dell'altra persona no, nemmeno con l'id");
assert.equal((await call("leggi_nota", { codice: "n:n2" })).isError, true);
const task = await call("task", { stato: "aperti" });
assert.deepEqual(task.dati.task.map((x) => x.testo).sort(), ["Chiamare il tecnico", "Comprare le corde"], "i miei e quelli condivisi, non il privato di lei");
assert.deepEqual((await call("progetti", {})).dati.progetti.map((x) => x.nome).sort(), ["Casa al mare", "Tennis"], "non il progetto privato di lei");

// 8. Proposte: per gli eventi, le note nuove, le ricette e i congedi. Una nota (una lezione passata) nel progetto; il
// resto la chat lo scrive da sé (più sotto), e da `proponi` non passa più.
assert.match((await call("proponi", { tipo: "task_fatto", riassunto: "Segna fatto: corde", codice: "t:t1" })).dati.errore, /scrivi_task/);
const lezione = await call("proponi", { tipo: "nota", riassunto: "Lezione del 3 settembre", titolo: "Prima lezione", testo: "Palleggio da fondo, piedi sempre in movimento.", giorno: "2026-09-03", progetto: "tennis" });
assert.equal(lezione.dati.ok, true);
assert.match(lezione.dati.nota, /pagina del progetto/);
assert.ok((await call("proponi", { tipo: "nota", riassunto: "x", testo: "y", progetto: "Il suo" })).dati.errore, "un progetto che non vedo: no");
const proposte = Object.values(DATI.proposals);
assert.equal(proposte.length, 1);
for (const x of proposte) {
  assert.equal(x.source, "mcp");
  assert.equal(x.status, "pending");
  assert.equal(x.ownerUid, "io");
  assert.equal(x.visibility, "private");
}
const pn = proposte.find((x) => x.kind === "journal_entry");
assert.equal(pn.projectId, "tennis", "compare nella pagina del progetto");
assert.deepEqual({ ...pn.payload, fonte: undefined }, { projectId: "tennis", titolo: "Prima lezione", text: "Palleggio da fondo, piedi sempre in movimento.", giorno: "2026-09-03", analizza: true, fonte: undefined });
assert.equal(Object.keys(DATI.journal_entries).length, 2, "nessuna nota scritta");
const inAttesa = await call("proposte", {});
assert.equal(inAttesa.dati.numero, 1);
assert.equal(inAttesa.dati.proposte[0].origine, "da questa chat");

// 8a. Letture di tutta l'app (15/12): ogni sezione, sempre e solo ciò che la persona vede.
const prof = (await call("profilo", {})).dati;
assert.equal(prof.tu, "Mattia Rossi");
assert.deepEqual(prof.casa.con, ["Giulia Bianchi"]);
assert.equal(prof.collegamenti.banca, false, "la banca di lei non è la mia");
assert.equal(prof.collegamenti.circolo, true);
assert.equal(prof.costo_ai_del_mese.claude, "3.46 $");
assert.ok(!JSON.stringify(prof).includes("password"));
const ricor = (await call("ricorrenti", {})).dati.ricorrenti;
assert.equal(ricor[0].codice, "k:k1");
assert.equal(ricor[0].ogni, "ogni mese");
assert.equal(ricor[0].prossima, "2027-01-01");
const part = (await call("partite", {})).dati;
assert.deepEqual(part.giocatori.map((x) => x.nome), ["Paolo"], "non i giocatori di lei");
assert.equal(part.partite[0].con, "Paolo");
assert.deepEqual(part.abitudini.ore, { lunedì: ["19:00"] });
const domani = new Date(Date.now() + 86400e3).toISOString().slice(0, 10);
const liberi = (await call("campi_liberi", { giorni: [domani, "2020-01-01"], durata: 90 })).dati;
assert.deepEqual(liberi.giorni[domani], [{ campo: "Campo 1", inizi_liberi: ["18:00", "19:00"] }], "senza il muro escluso né i campi pieni, e non i giorni passati");
assert.ok(!JSON.stringify(liberi).includes("password"));
const scan = (await call("scansioni", {})).dati;
assert.equal(scan.prodotti[0].codice, "b:800");
assert.equal((await call("scansioni", { codice: "b:800" })).dati.nutrienti_per_100g.kcal, 600);
assert.ok((await call("scansioni", { codice: "b:900" })).dati.errore, "solo i prodotti scansionati dalla casa");
assert.equal((await call("banca", {})).dati.collegata, false);
assert.equal((await call("congedi", {})).dati.piano, null);
assert.deepEqual((await call("revisioni", {})).dati.revisioni.map((x) => x.turni[0].risposta), ["Settimana tranquilla."], "non la revisione di lei");
const lst = (await call("lista", {})).dati;
assert.deepEqual(lst.da_comprare.map((x) => [x.codice, x.cosa]), [["l:l2", "Pane"]]);
assert.equal(lst.comprate_di_recente[0].codice, "l:l1");
const sp = (await call("spese", { da: "2026-12-01", a: "2026-12-31" })).dati;
assert.equal(sp.numero, 1);
assert.match(sp.saldo_di_oggi, /^devi 40,00/);

// 8c. Scritture dirette (15/12): subito, con le regole dell'app, il registro e l'annulla.
const scritto = (r) => { assert.equal(r.dati.ok, true, JSON.stringify(r.dati)); assert.match(r.dati.annulla, /^a:/); return r.dati; };
// Task: nasce con la visibilità del progetto, le persone si legano alla rubrica che c'è; fatto → notifica se condiviso.
const tk = scritto(await call("scrivi_task", { azione: "crea", testo: "Prenotare il campo", giorno: "2026-12-20", progetto: "tennis", persone: "Luca Verdi, Sconosciuto" }));
const tkId = tk.codice.slice(2);
assert.deepEqual({ ...DATI.tasks[tkId], createdAt: 0, updatedAt: 0 }, { ownerUid: "io", householdId: "casa", visibility: "private", createdAt: 0, updatedAt: 0, text: "Prenotare il campo", done: false, due: "2026-12-20",
  projectId: "tennis", peopleIds: ["v1"], people: "Luca Verdi, Sconosciuto", note: "" });
assert.equal(avvisi.length, 0, "un task privato non avvisa nessuno");
assert.ok((await call("scrivi_task", { azione: "crea", testo: "x", giorno: "20 dicembre" })).dati.errore);
assert.ok((await call("scrivi_task", { azione: "fatto", codice: "t:t2" })).dati.errore, "il task privato di lei: no, nemmeno con l'id");
assert.ok((await call("scrivi_task", { azione: "elimina", codice: "t:../users/io" })).dati.errore);
assert.ok((await call("scrivi_task", { azione: "fatto", codice: "s:s1" })).dati.errore, "un codice di un altro tipo: no");
scritto(await call("scrivi_task", { azione: "fatto", codice: "t:t3" }));
assert.equal(DATI.tasks.t3.done, true);
assert.equal(DATI.tasks.t3.ownerUid, "lei", "il proprietario non cambia");
assert.deepEqual(avvisi.pop(), { coll: "tasks", id: "t3", evento: "fatto" });
assert.match((await call("scrivi_task", { azione: "modifica", codice: "t:t3", progetto: "Tennis" })).dati.errore, /solo chi l'ha scritto/, "la visibilità la cambia solo il proprietario");
const tm = scritto(await call("scrivi_task", { azione: "modifica", codice: tk.codice, testo: "Prenotare il campo 3", giorno: "nessuna" }));
assert.deepEqual(tm.cambiato, ["testo", "scadenza"]);
assert.equal(DATI.tasks[tkId].due, null);
assert.equal((await call("annulla", { azione: tm.annulla })).dati.ok, true);
assert.equal(DATI.tasks[tkId].text, "Prenotare il campo");
assert.equal(DATI.tasks[tkId].due, "2026-12-20", "annullata la modifica, torna com'era");
assert.ok((await call("annulla", { azione: tm.annulla })).dati.errore, "non due volte");
const te = scritto(await call("scrivi_task", { azione: "elimina", codice: "t:t1" }));
assert.equal(DATI.tasks.t1, undefined);
await call("annulla", { azione: te.annulla });
assert.equal(DATI.tasks.t1.text, "Comprare le corde", "annullata l'eliminazione, il task torna con il suo id");
await call("annulla", { azione: tk.annulla });
assert.equal(DATI.tasks[tkId], undefined, "annullata la creazione, il task sparisce");

// Lista: una voce nuova, una comprata che torna in lista, una che c'è già; segnare comprata.
const ls = scritto(await call("scrivi_lista", { azione: "aggiungi", voci: "latte: scremato, uova (6), pane" }));
assert.deepEqual(ls.gia_in_lista, ["Pane"]);
assert.equal(DATI.shopping_items.l1.done, false);
assert.equal(DATI.shopping_items.l1.detail, "scremato");
assert.equal(DATI.shopping_items.l1.addedBy, "io");
const uova = Object.values(DATI.shopping_items).find((x) => x.text === "Uova");
assert.deepEqual([uova.detail, uova.done, uova.visibility, uova.count], ["6", false, "shared", 0]);
assert.deepEqual(avvisi.splice(0).map((x) => x.evento), ["aggiunto", "nuovo"]);
scritto(await call("scrivi_lista", { azione: "comprata", codice: "l:l2" }));
assert.deepEqual([DATI.shopping_items.l2.done, DATI.shopping_items.l2.count, DATI.shopping_items.l2.doneBy], [true, 1, "io"]);
await call("annulla", { azione: ls.annulla });
assert.equal(DATI.shopping_items.l1.done, true, "annullata l'aggiunta: il latte torna tra i comprati…");
assert.equal(DATI.shopping_items.l1.detail, "");
assert.ok(!Object.values(DATI.shopping_items).some((x) => x.text === "Uova"), "…e le uova spariscono");

// Spese: chi ha pagato, divisione, giorno, categoria come nell'app; modifica ed eliminazione avvisano l'altra persona.
const se = scritto(await call("scrivi_spesa", { azione: "crea", descrizione: "Pizzeria", importo: 42.1, pagata_da: "altra", divisa: "tutta_altro", giorno: "2026-12-10" }));
const spesa = DATI.expenses[se.codice.slice(2)];
assert.deepEqual([spesa.amount, spesa.paidBy, spesa.split, spesa.category, spesa.visibility, spesa.source], [42.1, "lei", "full", "forchetta", "shared", "agent"]);
assert.equal(spesa.date.toISOString().slice(0, 10), "2026-12-10");
assert.equal(avvisi.pop().evento, "nuovo");
assert.ok((await call("scrivi_spesa", { azione: "crea", descrizione: "Senza importo" })).dati.errore);
assert.ok((await call("scrivi_spesa", { azione: "elimina", codice: "s:sAltra" })).dati.errore, "la spesa di un'altra casa: no");
scritto(await call("scrivi_spesa", { azione: "modifica", codice: "s:s1", importo: 85.5 }));
assert.equal(DATI.expenses.s1.amount, 85.5);
assert.deepEqual(avvisi.pop(), { coll: "expenses", id: "s1", evento: "modificata", prima: { description: "Esselunga", amount: 80, split: "equal", paidBy: "lei", date: "2026-12-01" } });
const sd = scritto(await call("scrivi_spesa", { azione: "elimina", codice: "s:s1" }));
assert.equal(DATI.expenses.s1, undefined);
assert.equal(avvisi.pop().evento, "eliminata");
await call("annulla", { azione: sd.annulla });
assert.equal(DATI.expenses.s1.amount, 85.5);
scritto(await call("scrivi_spesa", { azione: "pareggio", importo: 20 }));
const par = Object.values(DATI.expenses).find((x) => x.type === "settlement");
assert.deepEqual([par.amount, par.paidBy, par.split, par.category], [20, "io", "full", "scambio"]);
avvisi.length = 0;

// Ricorrenti, progetti, manuale, note.
const rc = scritto(await call("scrivi_ricorrente", { azione: "modifica", codice: "k:k1", importo: 950, attiva: false }));
assert.deepEqual([DATI.recurring_expenses.k1.amount, DATI.recurring_expenses.k1.active], [950, false]);
await call("annulla", { azione: rc.annulla });
assert.deepEqual([DATI.recurring_expenses.k1.amount, DATI.recurring_expenses.k1.active], [900, true]);
const prg = scritto(await call("scrivi_progetto", { azione: "modifica", progetto: "tennis", sintesi: "## Dritto\nStato: solido", colore: "verde" }));
assert.deepEqual(prg.cambiato, ["colore", "sintesi"]);
assert.equal(DATI.projects.tennis.sintesiOrigine, "chat");
assert.equal(DATI.projects.tennis.sintesiStorico[0].testo, "## Dritto\nStato: migliora", "la sintesi di prima resta nello storico");
await call("annulla", { azione: prg.annulla });
assert.equal(DATI.projects.tennis.sintesi, "## Dritto\nStato: migliora");
assert.equal(DATI.projects.tennis.colore, undefined, "un campo che non c'era torna a non esserci");
assert.ok((await call("scrivi_progetto", { azione: "archivia", progetto: "Il suo" })).dati.errore, "il progetto privato di lei: no");
assert.ok((await call("scrivi_progetto", { azione: "crea", nome: "tennis" })).dati.errore, "c'è già");
const pc = scritto(await call("scrivi_progetto", { azione: "crea", nome: "Orto", condiviso: true }));
assert.equal(DATI.projects[pc.codice.slice(2)].visibility, "shared");
const mv = scritto(await call("scrivi_manuale", { azione: "crea", voce: "persona", nome: "Idraulico Bruno", telefono: "02 123", condivisa: true }));
assert.equal(DATI.manual_entries[mv.codice.slice(2)].visibility, "private", "una persona è sempre solo di chi la scrive");
assert.equal(scritto(await call("scrivi_manuale", { azione: "crea", voce: "negozio", nome: "Ferramenta" })).visibile_a, "tutti e due");
assert.ok((await call("scrivi_manuale", { azione: "modifica", codice: "v:v2", note: "x" })).dati.errore, "la voce privata di lei: no");
scritto(await call("scrivi_manuale", { azione: "modifica", codice: "v:v1", telefono: "02 999" }));
assert.equal(DATI.manual_entries.v1.phone, "02 999");
const nm = scritto(await call("scrivi_nota", { azione: "modifica", codice: "n:n1", titolo: "Rovescio a due mani", giorno: "2026-10-11" }));
assert.deepEqual([DATI.journal_entries.n1.titolo, DATI.journal_entries.n1.titoloAMano, DATI.journal_entries.n1.modificataDa], ["Rovescio a due mani", true, "io"]);
assert.equal(DATI.journal_entries.n1.createdAt.toISOString().slice(0, 10), "2026-10-11");
await call("annulla", { azione: nm.annulla });
assert.equal(DATI.journal_entries.n1.titolo, "Rovescio");
assert.equal(DATI.journal_entries.n1.modificataDa, undefined);
assert.ok((await call("scrivi_nota", { azione: "elimina", codice: "n:n2" })).dati.errore, "la nota privata di lei: no");
DATI.journal_entries.n1.foto = [{ id: "f1", w: 1, h: 1 }];
assert.match((await call("scrivi_nota", { azione: "elimina", codice: "n:n1" })).dati.errore, /foto/);
delete DATI.journal_entries.n1.foto;
scritto(await call("scrivi_nota", { azione: "elimina", codice: "n:n1" }));
assert.equal(DATI.journal_entries.n1, undefined);

// Il registro: di chi ha scritto, con il codice per annullare; quello di un altro non si annulla.
const reg2 = (await call("registro_chat", {})).dati.scritture;
assert.ok(reg2.length >= 15 && reg2.every((x) => /^a:/.test(x.azione) && x.cosa));
assert.ok(reg2.some((x) => x.annullata));
assert.ok(Object.values(DATI.mcp_registro).every((x) => x.ownerUid === "io" && x.strumento && Array.isArray(x.passi)));
DATI.mcp_registro.diLei = { ownerUid: "lei", riassunto: "Di lei", passi: [{ op: "crea", coll: "tasks", id: "t3" }], creato: ts("2026-12-01") };
assert.ok((await call("annulla", { azione: "a:diLei" })).dati.errore);
assert.ok(DATI.tasks.t3, "niente toccato");
// Freno: troppe scritture in pochi minuti si fermano (una chat spinta da un testo letto altrove).
for (let i = 0; i < 60; i++) DATI.mcp_registro[`piena${i}`] = { ownerUid: "io", riassunto: "x", passi: [], creato: { toMillis: () => Date.now() + 1000 + i } };
assert.match((await call("scrivi_task", { azione: "crea", testo: "Una di troppo" })).dati.errore, /Troppe scritture/);
assert.ok(!Object.values(DATI.tasks).some((x) => x.text === "Una di troppo"));
for (let i = 0; i < 60; i++) delete DATI.mcp_registro[`piena${i}`];

// 8b. Ricette (29/11): si leggono quelle che vedo, con i nomi al posto dei riferimenti; una ricetta nuova è una proposta
// con ingredienti e passi strutturati, della casa salvo che si dica di no; una che c'è già non si ripropone.
const ric = await call("ricette", {});
assert.deepEqual(ric.dati.ricette.map((x) => x.nome), ["Pane di casa"], "non la ricetta privata di lei");
assert.equal(ric.dati.ricette[0].codice, "r:pane");
assert.deepEqual(ric.dati.ricette[0].ingredienti, ["500 g farina 0", "sale"]);
assert.deepEqual(ric.dati.ricette[0].passi, ["Impasto: Mescola farina 0 e sale.", "Cuoci. (35 min)"]);
assert.deepEqual((await call("ricette", { testo: "carbonara" })).dati.ricette, []);
const besciamella = { tipo: "ricetta", riassunto: "Ricetta: besciamella", testo: "Besciamella", porzioni: 4, descrizione: "La base per le lasagne",
  ingredienti: [{ nome: "burro", quantita: 50, unita: "g" }, { nome: "farina 00", quantita: 50, unita: "g" }, { nome: "latte", quantita: 500, unita: "ml" }, { nome: "noce moscata" }, { nome: "", quantita: 3 }],
  passi: [{ titolo: "Roux", testo: "Sciogli {burro} e unisci {farina 00}.", minuti: 2 }, { testo: "Versa {latte} a filo e cuoci mescolando.", minuti: 10 }, { testo: "  " }],
  note: "Per le lasagne tienila più morbida." };
const pr = await call("proponi", besciamella);
assert.equal(pr.dati.ok, true, JSON.stringify(pr.dati));
assert.ok((await call("proponi", { tipo: "ricetta", riassunto: "x", testo: "pane di casa", ingredienti: [{ nome: "farina" }], passi: [{ testo: "Impasta." }] })).dati.errore, "c'è già: no");
assert.ok((await call("proponi", { tipo: "ricetta", riassunto: "x", testo: "Brodo" })).dati.errore, "senza ingredienti né passi: no");
assert.ok((await call("proponi", { tipo: "ricetta", riassunto: "x", ingredienti: [{ nome: "acqua" }], passi: [{ testo: "Bolli." }] })).dati.errore, "senza nome: no");
await call("proponi", { ...besciamella, testo: "Besciamella solo mia", condivisa: false });
const ricetteProposte = Object.values(DATI.proposals).filter((x) => x.kind === "recipe");
assert.equal(ricetteProposte.length, 2);
const rb = ricetteProposte.find((x) => x.payload.nome === "Besciamella");
assert.equal(rb.source, "mcp");
assert.equal(rb.visibility, "private", "la proposta la vede solo chi l'ha chiesta");
assert.equal(rb.payload.visibilita, "shared", "confermata, la ricetta è della casa");
assert.equal(ricetteProposte.find((x) => x.payload.nome === "Besciamella solo mia").payload.visibilita, "private");
assert.equal(rb.payload.porzioni, 4);
assert.deepEqual(rb.payload.ingredienti, [{ nome: "burro", quantita: 50, unita: "g" }, { nome: "farina 00", quantita: 50, unita: "g" }, { nome: "latte", quantita: 500, unita: "ml" }, { nome: "noce moscata", quantita: null, unita: "" }]);
assert.deepEqual(rb.payload.passi, [{ titolo: "Roux", testo: "Sciogli {burro} e unisci {farina 00}.", minuti: 2 }, { titolo: "", testo: "Versa {latte} a filo e cuoci mescolando.", minuti: 10 }]);
assert.equal(Object.keys(DATI.recipes).length, 2, "nessuna ricetta scritta senza conferma");
// Il front-end (core/ricette.js) fa della proposta la ricetta da salvare: riferimenti agli ingredienti e tempi in secondi.
const { componi } = await import("../../public/js/core/ricette.js");
const composta = componi(rb.payload);
assert.deepEqual(composta.passi.map((x) => x.secondi), [120, 600]);
assert.equal(composta.passi[0].testo, `Sciogli {${composta.ingredienti[0].id}} e unisci {${composta.ingredienti[1].id}}.`);
for (const x of ricetteProposte) delete DATI.proposals[Object.keys(DATI.proposals).find((k) => DATI.proposals[k] === x)];

// 8c. Piano dei congedi (1/12): i dati del piano sono una proposta della casa; le regole e le scadenze le fa l'app.
assert.equal((await call("proponi", { tipo: "congedo", riassunto: "Piano dei congedi", giorno: "2027-03-10", dipendente: "io", integrazione: 20 })).dati.ok, true);
await call("proponi", { tipo: "congedo", riassunto: "Piano, dipendente lei", giorno: "2027-03-10", dipendente: "altra", reddito: 24000, parentale_mesi: 1.5, parentale_dal: "2027-07-01", isee: "sotto" });
for (const male of [{ parentale_mesi: 9 }, { parentale_mesi: 1.2 }, { parentale_dal: "2027-03-01" }, { parentale_dal: "2027-02-30" }, { isee: "30000" }])
  assert.ok((await call("proponi", { tipo: "congedo", riassunto: "x", giorno: "2027-03-10", dipendente: "io", ...male })).dati.errore, JSON.stringify(male));
assert.ok((await call("proponi", { tipo: "congedo", riassunto: "x", dipendente: "io" })).dati.errore, "senza la nascita: no");
assert.ok((await call("proponi", { tipo: "congedo", riassunto: "x", giorno: "2027-02-30" })).dati.errore, "giorno che non c'è: no");
assert.ok((await call("proponi", { tipo: "congedo", riassunto: "x", giorno: "2027-03-10", integrazione: 120 })).dati.errore, "integrazione oltre 70: no");
assert.ok((await call("proponi", { tipo: "congedo", riassunto: "x", giorno: "2027-03-10", dipendente: "lui" })).dati.errore, "dipendente sconosciuto: no");
const congedi = Object.values(DATI.proposals).filter((x) => x.kind === "leave_plan");
assert.equal(congedi.length, 2);
assert.deepEqual(congedi[0].payload, { nascita: "2027-03-10", dipendente: "io", integrazione: 20, reddito: null, parentaleMesi: null, parentaleDal: null, isee: null, pianoId: null, visibilita: "shared" });
assert.equal(congedi[0].visibility, "private", "la proposta la vede solo chi l'ha chiesta");
assert.deepEqual([congedi[1].payload.dipendente, congedi[1].payload.integrazione, congedi[1].payload.reddito], ["lei", 0, 24000]);
assert.deepEqual([congedi[1].payload.parentaleMesi, congedi[1].payload.parentaleDal, congedi[1].payload.isee], [1.5, "2027-07-01", "sotto"]);
assert.ok(!DATI.leave_plans || !Object.keys(DATI.leave_plans).length, "nessun piano scritto senza conferma");
for (const x of congedi) delete DATI.proposals[Object.keys(DATI.proposals).find((k) => DATI.proposals[k] === x)];

// 9. Rinnovo con rotazione: il vecchio token di rinnovo non vale più; un token scaduto dà 401.
const r9 = await chiama("POST", "/oauth/token", { body: { grant_type: "refresh_token", refresh_token: t.body.refresh_token, client_id: CID } });
assert.equal(r9.status, 200);
assert.notEqual(r9.body.refresh_token, t.body.refresh_token);
assert.equal((await chiama("POST", "/oauth/token", { body: { grant_type: "refresh_token", refresh_token: t.body.refresh_token, client_id: CID } })).body.error, "invalid_grant");
assert.equal((await chiama("POST", "/mcp", { auth: r9.body.access_token, body: { jsonrpc: "2.0", id: 2, method: "ping" } })).status, 200);
for (const d of Object.values(DATI.mcp_token)) d.scade = Date.now() - 1;
assert.equal((await chiama("POST", "/mcp", { auth: r9.body.access_token, body: { jsonrpc: "2.0", id: 3, method: "ping" } })).status, 401, "scaduto: si rinnova");
assert.equal((await chiama("POST", "/oauth/token", { body: { grant_type: "refresh_token", refresh_token: r9.body.refresh_token } })).body.error, "invalid_grant");

// 10. CIMD: un client descritto da un documento di claude.ai va bene; uno di un altro dominio no.
const cimd = await chiama("POST", "/oauth/verifica", { body: { ...richiesta, client_id: "https://claude.ai/oauth/claude-metadata" } });
assert.equal(cimd.status, 200);
assert.equal(cimd.body.cliente, "Claude");
assert.equal((await chiama("POST", "/oauth/verifica", { body: { ...richiesta, client_id: "https://cattivo.example/meta" } })).body.error, "invalid_client");

assert.equal((await chiama("GET", "/qualcosa")).status, 404);
console.log("prova-mcp: connettore per claude.ai a posto");
