# Modello dati (Firestore)

Campi comuni a tutte le collezioni di contenuto, compilati da `core/db.js`:

| campo | tipo | note |
|---|---|---|
| `ownerUid` | string | chi ha creato il documento |
| `householdId` | string | casa di appartenenza (anche per i documenti personali) |
| `visibility` | `shared` \| `private` | chi lo vede nell'interfaccia; applicato anche dalle regole |
| `createdAt`, `updatedAt` | timestamp | server |

## `users/{uid}`
`displayName, email, photoURL, householdId, createdAt, google?: { collegato, scaduto, email, dal, permessi: { contatti, calendario, drive, cartelle } }, cartelleDrive?: { radice: { id, link } }, dispositivi?: { <id>: { token, nome, aggiornato } }, notifiche?: { spese, task, lista, calendario, promemoria, riepilogo, diario, banca, settimana, anticipo, silenzio }, modelli?: { note, progetti, domande }, calendari?: [{ id, nome, colore, modificabile }], barra?: [id], tennis?: { … }` (abitudini della pagina Partite, più sotto)
`google` lo scrive la funzione `google`: dice all'app se l'account Google è collegato, con quale account e quali
delle spunte (contatti, calendario, Drive e, dal 22/11, `cartelle` = i file creati dall'app su Drive, scope `drive.file`)
sono state date. `cartelleDrive.radice` (22/11): la cartella «D&D» nel Drive della persona, dove stanno le cartelle dei suoi
progetti; la scrive la function `cartella`. Il vecchio campo `contattiGoogle` (collegamento ai
soli contatti, prima del 27/10) vale come `google` con il solo permesso dei contatti finché non si ricollega.
`dispositivi`: i telefoni con le notifiche attive (id casuale tenuto nel telefono, token di Cloud Messaging);
la funzione `avvisa` toglie quelli il cui token non vale più. `notifiche`: categorie per la persona, su tutti
i suoi telefoni; `false` = spenta, assente = accesa. In più (1/11) `anticipo`: minuti di anticipo dei promemoria degli
eventi (15, 30, 60, 120; assente = 60) e `silenzio`: `false` = suonano anche di notte (assente = senza suono 22:30–7:30). `modelli`: modello dell'AI per le note semplici e per quelle
dei progetti con istruzioni (`haiku`, `sonnet`, `opus`; assente = Sonnet e Opus), letto da `analyzeEntry`; dal 14/11 anche
`domande` (Chiedi e la revisione della settimana; assente = Sonnet). `notifiche.settimana`: `false` = niente revisione della
domenica (e non la si scrive nemmeno).
`barra` (3/11): le sezioni della barra in basso scelte dalla persona, in ordine, al più 5: id di una pagina
(`diario`, `lista`, `spese`, `task`, `calendario`, `manuale`, `proposte`) o `progetto-<id del progetto>`; assente =
Diario, Lista, Spese, Task. La prima è la pagina su cui si apre l'app. `calendari`: gli altri calendari di Google Calendar che la persona vede accanto a quello della casa (il personale, la
band, l'associazione…: dal 1/11), nell'ordine in cui li ha scelti; `colore` = uno dei colori dei progetti (`COLORI` in
ui.js), `modificabile` = è il calendario principale del suo account, l'unico in cui l'app scrive oltre a quello della
casa. Li vede solo lei; gli eventi restano su Google.

## `google_tokens/{uid}`
`ownerUid, refreshToken, accessToken, scade, email, scope, permessi, collegatoIl, state?, stateAt?` — solo Cloud Functions
(le regole negano ogni accesso dall'app). `state` vale per un solo ritorno dalla pagina di Google; `scope` è la
stringa dei permessi concessi da Google, `permessi` la sua lettura a tre voci.

## `households/{id}`
`name, members: [uid, uid], memberNames: { uid: "Nome Cognome" }, manualCategories: [nomi], calendario?: { id, nome }, createdBy, createdAt` — l'id è il codice di invito.
`manualCategories`: categorie del manuale, uguali per tutta la casa; se mancano valgono quelle predefinite (`PREDEFINITE` in `modules/manuale`).
`calendario`: il calendario di Google Calendar della casa (`id` = id del calendario, `nome`), scelto da uno dei due
nella pagina Google. Gli eventi stanno solo su Google: l'app li legge e li scrive con il permesso di ciascun membro,
quindi chi l'ha scelto deve condividerlo con l'account Google dell'altro (con il permesso di modificare).

## `shopping_items`
`text, detail, done, addedAt, addedBy, boughtAt, count, doneBy, reparto?` — sempre `shared`. `addedBy` = chi l'ha
messa in lista l'ultima volta (serve alla notifica che riassume le aggiunte di una persona). `done: true` = comprato (resta tra i "usati di recente"), `false` = da comprare. Non si cancella quando lo compri.
`reparto` (`frutta`, `dispensa`, `colazione`, `carne`, `frigo`, `surgelati`, `bevande`, `casa`, `altro`): solo se
scelto a mano nel foglio Modifica e diverso da quello che si ricava dal nome (`REGOLE_REPARTO` in `modules/lista`);
`null` o assente = ricavato dal nome.
`ean?`, `prodotto?: { nome, marca, indice, fascia }`: voce nata da un codice a barre (o collegata dal foglio Modifica con
«Scansiona»): il riassunto della scheda, quanto basta per il pallino sulla tessera e la riga nel foglio Modifica; la
scheda intera sta in `prodotti/{ean}`. `text` resta il tipo di prodotto («Spaghetti»), `detail` la marca.

## `prodotti/{ean}`
`ean, trovato, fonte: "off", tipo, nome, marca, quantita, descrizione, categoria, categorie, immagine, nutriscore: { grado, punteggio }, nova, additivi: [{ codice, nome, classe, rischio }], etichette, bio, nutrienti: { kcal, grassi, saturi, zuccheri, sale, fibre, proteine }, livelli, ambiente, completezza, ingredientiNoti, aggiornatoOff, indice, fascia, componenti, parziale, mancano, letto, lettoDa`
Cache delle schede di Open Food Facts (ODbL) con l'indice calcolato dal server (`functions/src/prodotti/indice.js`), comune
a tutte le case: l'id è il codice a barre, senza `ownerUid` né `householdId`. La scrive solo la function `prodotto`
(un mese di validità se trovato, un giorno se no); la legge chiunque sia autenticato. `rischio` degli additivi:
`alto` / `moderato` / `nessuno` secondo l'EFSA, `null` = non valutato.

## `scansioni/{casa}_{ean}`
`ean, trovato, nome, marca, quantita, categoria, indice, fascia, v, scansionataAt, scansionataDa, volte` (+ i campi di base,
`visibility: "shared"`) — cronologia dei prodotti scansionati della casa (29/10), un documento per prodotto: la scrive solo la
function `prodotto` quando l'app la chiama con `scansione: true` (fotocamera o codice scritto, non le riletture dei pallini né
la scheda aperta da una voce); una nuova scansione aggiorna data, riassunto e `volte`. Si legge come le altre collezioni della
casa (indici `householdId+visibility+createdAt`, `ownerUid+createdAt`; l'ordine per `scansionataAt` lo fa la pagina) e si può
eliminare. Le scansioni precedenti la pagina le ricava da `prodotti` con `lettoDa` tra i membri della casa (data = `letto`).

## `manual_entries`
`type: "shop"|"person"|"info", name, category, address, phone, email, url, notes, googleId?, documenti?: [{ id, nome, mime, link }]`
Manuale e rubrica insieme: le persone dei task sono voci `person` (private se non dici altrimenti).
`category` è facoltativa (vuota = nessuna; il vecchio "Altro" vale come nessuna). Il link a Google Maps
non si salva: si costruisce da nome e indirizzo. `googleId` = `resourceName` del contatto Google collegato
(`people/c…`): per quelle voci telefono, mail e indirizzo arrivano da Google (un campo vuoto in Google non
cancella quello della rubrica); il nome resta quello della rubrica. Senza collegamento: `null` o assente.
`documenti`: file di Google Drive collegati alla voce (contratti, garanzie, istruzioni), scelti cercandoli per
nome dal foglio della voce; si aprono in Drive con un tocco. `mime` è il tipo del file, `link` il `webViewLink`.

## `recipes` (29/11)
`nome, descrizione, porzioni, ingredienti: [{ id, nome, quantita (numero o null), unita }], passi: [{ titolo, testo, secondi }], note, fonte?: "chat"`
Ricette della Cucina, della casa (`shared`) salvo scelta diversa. Le dosi sono scritte per `porzioni`; l'app le moltiplica
per un fattore (porzioni scelte, o una dose scritta a mano) che resta sul telefono, non nel documento. Nel `testo` di un
passo «{id}» è un ingrediente, mostrato con la dose adattata; `secondi` è il conto alla rovescia del passo (null = nessuno).
`quantita: null` = senza dose («sale», «q.b.»): non si adatta. `fonte: "chat"` = arrivata da una proposta del connettore.
Conti e formato: `public/js/core/ricette.js`.


## `leave_plans` (1/12)

Piano dei congedi per una nascita (pagina Congedi), un documento per casa, della casa (`shared`); privato solo per chi non
ha una casa. Le regole stanno nel codice (`core/congedo.js`), qui solo ciò che è vostro:
`nascita` («AAAA-MM-GG»: la data prevista, poi quella vera), `dipendente` (uid del genitore dipendente: l'altro membro è
l'autonoma), `integrazione` (punti percentuali che l'azienda aggiunge all'indennità INPS, 0 se niente), `reddito` (annuo
dell'autonoma, per le stime; `null` se non scritto), dal 29/12 `parentaleMesi` (mesi di parentale che il dipendente pensa di prendere, a mezzi; assente o
`null` = 3), `parentaleDal` («AAAA-MM-GG»; `null` = a maternità finita) e `isee` (`sopra` | `sotto` i 40.000 euro, `null` se
non scritto: decide quali sostegni e scadenze si vedono), `fatte` (id delle scadenze spuntate, quelli di `scadenze()`).
Indici come le altre collezioni della casa (`householdId+visibility+createdAt`, `ownerUid+createdAt`).

## `tennis_players` e `tennis_matches` (14/12)

Pagina Partite (`modules/tennis`), tutto **privato** di chi lo scrive (`private`): l'altra persona della casa non li vede.
`tennis_players`: `nome, soprannome (15/12: come lo chiami, nei messaggi al posto del nome), telefono, canale (16/12: `whatsapp` | `telegram`, dove gli scrivi; assente = WhatsApp), telegram (il suo utente senza @, facoltativo), livello, note, voceId?, googleId?` — le persone con cui si gioca; `voceId` / `googleId`
se nome e numero vengono dalla rubrica o da Google Contatti (non si riallineano da soli).
`tennis_matches`: `orari: [{ giorno "AAAA-MM-GG", ora "HH:MM" }], durata (minuti; dal 16/12 sempre 60), luogo, testo, inviti: [{ pid, nome, stato, quando (ms), confermato? }], stato: "aperta"|"fissata", giorno, ora, con (pid), conNome, evento?: { id, calId }, campo`
— una partita cercata: gli orari proposti, il messaggio (`testo`, dove «{nome}» è il nome di chi lo riceve) e un invito
per persona. `inviti[].stato`: `da_mandare` → `mandato` (WhatsApp o Telegram aperto dall'app; se è partito lo sa solo la persona) →
`si` | `no`, o `avvisato` («ho già trovato», quando la partita si fissa con un altro). Al sì la partita è `fissata` con
`giorno`, `ora`, `con`; `evento` è l'evento messo su Google Calendar (nel calendario personale, se no in quello della casa),
`campo: true` = campo prenotato (lo spunta la persona). Regole e testi: `public/js/core/tennis.js`.
Dal 15/12 in `tennis_matches` anche `confermaTesto?`, `trovatoTesto?`: la conferma e l'avviso agli altri riscritti per quella partita.

`tennis_account/{uid}` (15/12, solo server, function `campi`): `ownerUid, sito, utente, password, aggiornato` — l'accesso al sito del circolo per leggere i campi liberi. All'app resta `users.tennis.circolo: { utente, esclusi: [id dei campi che non contano] } | null`.
In `users/{uid}`: `tennis?: { giorni: { "0"…"6": ["18:00", …] }, durata, luogo, sito, messaggi: { inviti: [testi], conferma, trovato } }`

**TC Matchmaking (16/12).** `tc_account/{uid}` (solo server, function `matchmaking`): `ownerUid, progetto, chiave, nome, app (l'indirizzo dell'app che TC Matchmaking dice), visti: { idMatch: { ruolo, adesioni, confermato } }, errore: null | "codice" | "accesso", aggiornato` — il codice personale fatto nella scheda di TC Matchmaking (`tcm:<progetto>:<chiave>`; di là resta solo la sua impronta) e cosa si è già visto dei match, per le notifiche del giro. All'app resta `users.tennis.tc: { nome, progetto, bacheca } | null` (`bacheca` = «Voglio giocare» pubblica anche lì).
In `tennis_matches` anche `tc?: [{ id, giorno, dalle }]` (i match pubblicati su TC Matchmaking per quella partita) e `tcFissato?` (il match con cui la partita si è fissata; allora `con` = `"tc:<uid di là>"`, che non è un giocatore della rubrica).
(15/12: ogni giorno della settimana le sue ore, 0 = domenica, anche nessuna; i testi con `{nome} {quando} {dove} {durata} {campo}`;
`feriali` / `festivi` del 14/12 si leggono ancora finché la persona non risalva) — le abitudini: gli orari che
«Voglio giocare» propone, il posto scritto nei messaggi, la pagina dove si prenotano i campi.
Indici come le altre collezioni (`householdId+visibility+createdAt`, `ownerUid+createdAt`).

## `expenses`
`amount, description, paidBy, split: "equal"|"full", date, category, source: "manual"|"recurring"|"agent"|"bank", type?: "settlement", recurringId?, bankTxId?`
`split: "full"` = tutta a carico di chi non ha pagato. Il pareggio è una spesa `type: "settlement"` pagata da chi deve, tutta a carico dell'altro.

## `recurring_expenses`
`description, amount, paidBy, split, every: "week"|"month"|"year", nextDate, active` — all'avvio l'app genera le spese scadute con id `rec_<id>_<AAAA-MM-GG>` (nessun doppione se lo fanno entrambi i telefoni).

## `projects`
`name, archived, istruzioni?, sintesi?, sintesiAt?, sintesiOrigine?, sintesiStorico?: [{ testo, at, origine }], colore?, documenti?: [{ id, nome, mime, link }]` — personali o condivisi. `sintesiStorico`: le ultime 10 versioni precedenti della sintesi (`salvaSintesi`). `colore`: giallo | arancio | azzurro | rosa | verde, tinge la pagina del progetto. `istruzioni`: per l'agente del
diario; con queste, ogni nota del progetto riceve un riepilogo (vedi `journal_entries`) e l'agente propone la
`sintesi` aggiornata (proposta `project_summary`: lo stato del progetto, ciò che è emerso finora, per temi).
Convenzione del testo: una sezione «## Tema» per tema, prima riga facoltativa «Stato: …». La sintesi si legge
per temi e si corregge dalla pagina del progetto (`modules/progetto`, `components/sintesi.js`).
`cartella?` (22/11): `{ id, link, nome, ownerUid, condivisaCon, visibilita, creataAt, allineataAt, persa? }` — la cartella
`D&D/<nome>` del progetto su Drive, nel Drive del proprietario (`ownerUid`), condivisa con l'email Google dell'altra persona
(`condivisaCon`) se il progetto è condiviso; `visibilita` = quella a cui è allineata (il giro di `giroAvvisi` riallinea le
altre), `persa` = nel cestino o tolta (un tocco su «Drive» la ricrea). La scrive solo la function `cartella` (le regole
vietano all'app di crearla o cambiarla: il suo id dice al server dove scrivere con il permesso del proprietario).
`copiaRichiesta?` (22/11): quando qualcosa del progetto è cambiato e la copia leggibile su Drive va rifatta; lo segnano
l'app (core/cartelle.js) e l'analisi di una nota, `giroAvvisi` rifà le copie con `copiaRichiesta` dopo `drive_cartelle.copiaAt`.
`documenti`: file di Google Drive collegati al progetto (`components/documenti.js`, dal foglio del progetto). Con le
istruzioni, l'agente ne legge il testo come contesto quando analizza una nota (Documenti, Fogli e Presentazioni di Google
esportati come testo, file di testo così come sono, PDF letti da Claude dal 14/11 (`drive_testi`); gli altri formati solo per
nome): `functions/src/google/drive.js`.

## `expense_rules`
`match: { description_contains }, set: { visibility, category, split, autoAccept }` — da definire con i dati reali.

## `tasks`
`text, done, doneAt, due ("AAAA-MM-GG"), projectId, peopleIds: [id di manual_entries], people, note` — personali per impostazione predefinita, o con la visibilità del progetto.
`people` è la copia in chiaro dei nomi: serve a chi non vede la voce in rubrica (voce privata dell'altro membro) e ai task vecchi, che avevano solo il testo.

## `journal_entries`
`text, titolo?, titoloAMano?, persone?: [{ nome, voceId?, googleId? }], personeAMano?, projectId?, riepilogo?, temi?: [string], riepilogoAt?, analyzed, analyzedAt, analysisError, analisi?, modello?, sintesiEsito?, avvisaAFine?, foto?: [{ id, w, h }], fonte?: { tipo: "drive" | "chat", fileId?, nome?, link? }`
(`fonte`, 22/11: la nota viene da una proposta da Drive o dalla chat di claude.ai) — `private` (solo
il proprietario), tranne le note di un progetto condiviso, che dal 7/11 sono `shared` come il progetto (i membri della casa le
leggono, le modificano, le rianalizzano e le eliminano; la visibilità la cambia solo il proprietario, e nessuno cambia `ownerUid`
o `householdId`). `modificataDa`, `modificataAt`: chi ha salvato l'ultima modifica a mano dal foglio della nota (non l'analisi),
detto in fondo al foglio di lettura delle note condivise. La visibilità la decide l'app al salvataggio e la
riallinea all'avvio e al cambio di visibilità del progetto (`core/note.js`). `riepilogo` lo scrive l'agente
(`analyzeEntry`) per le note di un progetto con `istruzioni`, tenendo conto delle 8 note precedenti dello
stesso progetto; l'utente lo corregge dal foglio della nota. Con il riepilogo arrivano i `temi` (nomi delle sezioni
della sintesi che la nota tocca: la pagina del progetto collega così le lezioni ai temi). Per ogni nota (29/10)
l'agente scrive `titolo` (una riga) e `persone`: le persone nominate, ciascuna con `voceId` (voce della rubrica) o
`googleId` (contatto Google non in rubrica) quando il nome corrisponde senza dubbi, altrimenti solo il nome; non
crea voci in rubrica. Titolo e persone cambiati a mano nel foglio della nota segnano `titoloAMano` / `personeAMano`
e l'agente non li tocca più (un titolo svuotato torna all'AI). `createdAt` si può cambiare dal foglio della nota (lezioni inserite dopo). Indici: `ownerUid+createdAt` e
`ownerUid+projectId+createdAt` (Diario filtrato e note precedenti per l'agente), dal 7/11 anche `householdId+visibility+createdAt` e
`householdId+visibility+projectId+createdAt` (le note condivise della casa; per l'agente le precedenti dell'altra persona). `modello`: chi ha fatto l'ultima
analisi (lo scrivono il server a fine analisi e l'app con la risposta di `analyzeEntry`; dal 1/11 anche `analyzed`,
`analyzedAt`, `analysisError` li scrive il server, così valgono anche se l'app è stata chiusa durante l'analisi).
`analisi` (7/11): `{ stato: "in_corso", inizio, da }` scritto da analyzeEntry all'inizio (in una transazione: se ce n'è già una
in corso da meno di 330 s non ne parte un'altra, risposta `{ giaInCorso: true }`), poi `{ stato: "fatta" | "errore", fine }` da
`fineAnalisi`. L'app mostra «Analizzo…» da qui, non dall'attesa della risposta; un «in corso» più vecchio di 330 s è morto.
`avvisaAFine`: l'app è passata in secondo piano mentre aspettava l'analisi (`true`) o è tornata (`false`); a fine
analisi, se è `true`, il server manda una notifica a chi ha scritto la nota e toglie il campo.
`foto` (4/11): le foto della nota, in ordine, con id in `journal_photos` e proporzioni (per disegnare i riquadri
prima che le immagini arrivino); l'elenco del Diario non carica mai le immagini.

Dal 14/11 l'agente legge anche le foto della nota (al più 4, come immagini per Claude) e una nota può essere di sole foto
(`text` vuoto: uno scontrino, un biglietto da visita, un'immagine condivisa da un'altra app).

## `journal_photos`
`entryId, ordine, mime ("image/jpeg"), w, h, dati (JPEG in base64, lato lungo ≤ 1600 px, ≤ 900 KB), mini (miniatura in base64, lato ≤ 240 px)`
— con la visibilità della loro nota e le sue stesse regole (in una nota condivisa le foto possono averle aggiunte tutti e due:
si leggono con la query del proprietario più quella della casa). Una foto per documento (limite di Firestore: 1 MiB). Si
leggono per `ownerUid + entryId` (senza ordinamento: nessun indice) aprendo la nota; si eliminano con la nota o
con la × nel suo foglio. Scelta di tenerle su Firestore e non su Cloud Storage (nessun bucket, regole e deploy a
parte): se diventano tante, la strada è Storage con gli stessi campi.

## `notes`
`text`, e per le bozze `type: "draft", channel, to, subject` — bozze salvate dalle azioni proposte (e gli appunti
confermati prima del 26/10, quando l'agente proponeva ancora il tipo `note`). Nessuna pagina li mostra.

## `proposals`
`kind: "task"|"shopping_item"|"expense"|"manual_entry"|"event"|"event_update"|"draft"|"project_summary"|"task_done"|"task_due"|"journal_entry"|"recipe"|"note", source: "agent"|"bank"|"share"|"chiedi"|"drive"|"mcp" (dalla chat di claude.ai col connettore, private, con `projectId` se di un progetto), status: "pending"|"accepted"|"rejected"|"discarded", payload, summary, decidedBy, sourceEntryId, domandaId?, turno?, projectId?, driveFile?`
Da Drive (22/11, `source: "drive"`, functions/src/google/novita.js): `projectId` (la proposta compare in cima alla pagina del
progetto), `driveFile: { id, nome, link }` (il file cambiato), `ownerUid` = proprietario del progetto, visibilità del progetto.
`journal_entry` (22/11; payload `projectId, titolo, text, giorno "AAAA-MM-GG", analizza, fonte?: { tipo, fileId?, nome?, link? }`):
una nota del diario da aggiungere («Avanzamento da Drive», o una nota proposta dalla chat di claude.ai); confermata entra con
la visibilità del suo progetto, nel suo giorno, `titoloAMano` se ha un titolo; con `analizza` poi la legge l'agente.
`recipe` (29/11, dalla chat di claude.ai; payload `nome, descrizione, porzioni, ingredienti: [{ nome, quantita, unita }], passi:
[{ titolo, testo, minuti }], note, visibilita`): una ricetta per la Cucina; nei passi gli ingredienti sono nomi tra graffe
(«{burro}»), che la conferma lega agli ingredienti (`componi` in core/ricette.js). Confermata entra in `recipes`, della casa
salvo `visibilita: "private"`.
Cosa fa la conferma, tipo per tipo: `APPLICA` in `public/js/components/proposals.js`. Le proposte dell'agente compaiono sotto la nota del diario da cui nascono; rianalizzare una nota sostituisce quelle ancora in attesa.
`project_summary` (payload `projectId, projectName, sintesi, prima`): confermata scrive `projects.sintesi`; una nuova proposta di sintesi dello stesso progetto sostituisce quella in attesa. `note` non viene più proposto.
`event` (payload `text, due "AAAA-MM-GG", time "HH:MM" o vuoto = tutto il giorno, place`): confermata crea l'evento nel
calendario della casa su Google Calendar (serve Google collegato con il permesso del calendario e `households.calendario`
scelto; altrimenti la conferma non passa e la proposta resta). Sempre `shared`.
`task_done`, `task_due` (14/11; payload `taskId, text, prima` = la scadenza di adesso, e per `task_due` `due` = la nuova): un
task aperto che la nota dice fatto, o di cui sposta la scadenza. L'agente vede i task aperti con un codice ([t3]) e il server lo
traduce nell'id: il modello non scrive mai id. Confermata segna fatto il task o ne cambia `due`; visibilità come il task.
Da Chiedi (14/11, `source: "chiedi"`): `domandaId` (la domanda in `domande`) e `turno` (indice del turno), sempre `private` come
la domanda, con `sourceEntryId: null`; per task e voci del manuale `payload.visibilita` è la visibilità della cosa da creare
(la proposta resta privata). Compaiono sotto la risposta del loro turno. In più `event_update` (payload `eventId, calId, serie,
calendario` = "casa" o il nome, `prima: { titolo, giorno, ora, luogo, tuttoIlGiorno }` = com'era quando è stata proposta, `nuovo:
{ titolo?, giorno?, ora?, luogo? }` = solo ciò che cambia): confermata rilegge l'evento da Google e lo cambia con la stessa
durata, solo nei calendari in cui l'app scrive.

## `domande` (14/11)
`tipo: "domanda"|"settimana", turni: [{ domanda, risposta?, fonti?: [{ tipo: "nota"|"spesa"|"task"|"evento"|"voce"|"progetto", id, titolo, sotto, codice, calId? }], azioni?, modello?, at }], stato: "nuova"|"in_corso"|"fatta"|"errore", inizio?, fine?, passi: [string], errore?`
— sempre `private`, solo di chi le fa (regole: lettura, modifica ed eliminazione del proprietario; nessuno cambia proprietario,
casa o visibilità). Chiedi: l'app crea la domanda (`stato: "nuova"`) o aggiunge un turno, poi chiama la function `chiedi`,
che segna `in_corso` (in una transazione: una seconda richiesta mentre una è in corso da meno di 300 s non riparte), scrive
i `passi` mentre cerca («Cerco nelle note: rovescio»), poi la risposta e le fonti nell'ultimo turno e `stato: "fatta"` (o
`"errore"` con `errore`). Una «nuova» più vecchia di 90 s o un «in corso» più vecchio di 300 s è da riprovare. Le revisioni
della domenica sono domande di tipo `settimana` create dal server. Indice `ownerUid+createdAt`. `azioni` (14/11): quante azioni
il server ha proposto con quella risposta (le proposte stanno in `proposals`, con `domandaId` e `turno`).

## `consumi/{uid}_{AAAAMM}` (14/11)
`ownerUid, mese: "AAAA-MM", claude: { usd, chiamate }, gemini: { usd, chiamate }, voci: { note|progetti|chiedi|settimana|pdf|trascrizione: { usd, chiamate, ingresso, uscita } }, aggiornato`
— quanto è costata l'AI nel mese, stima dai prezzi di listino (`functions/src/consumi.js`). Lo scrive solo il server a ogni
chiamata (incrementi), lo legge il proprietario (pagina Modelli AI).

## `drive_testi/{uid}_{fileId}` (14/11)
`ownerUid, fileId, nome, modifiedTime, testo, letto` — testo dei PDF di Drive collegati ai progetti, letto da Claude (Haiku) una
volta per versione del file (`modifiedTime`) e dato all'agente come gli altri documenti. Solo server.

## `drive_cartelle/{projectId}` (22/11)
`ownerUid, projectId, sottocartelle: { copia, foto }, copie: { sintesi | AAAA-MM: { id, hash, modifiedTime } }, foto: { <id della
foto>: { id } }, documenti: { sintesi | nota:<id>: { id, link, nome } }, copiaAt, copiaInCorso?, copiaAncora?` — stato della
cartella del progetto su Drive: sottocartelle «Copia dall'app» e «Foto», documenti della copia leggibile (hash dell'HTML
scritto, `modifiedTime` dopo la scrittura), foto caricate, documenti di «Apri come documento», ultima copia e blocco della
copia in corso. Solo server (function `cartella`, `giroAvvisi`).

## `drive_file/{projectId}_{fileId}` (22/11)
`ownerUid, projectId, fileId, nome, ruolo: "copia" | "documento" | "cartella" | "collegato", chiave, modifiedTime, testo, daApp, letto, analisi?: { inCorso?, fatta?, proposte?, modello?, versione?, errori?, errore? }`
— un file della cartella del progetto (o collegato al progetto): la versione che l'app conosce, cioè `modifiedTime` e testo
subito dopo una scrittura dell'app (`daApp: true`) o dopo che il controllo delle novità l'ha letta (`daApp: false`). È la
«versione precedente» con cui si trova la parte nuova (passo 3) e si riconoscono le modifiche fatte da altri (nessun ciclo:
le scritture dell'app non tornano come novità). `analisi`: lettura in corso (una alla volta per file), esito, tentativi
falliti sulla stessa versione (al più 3). Solo server.

## `mcp_clienti/{client_id}`, `mcp_codici/{sha256}`, `mcp_token/{sha256}` (22/11)
Connettore MCP per claude.ai (functions/src/mcp.js), solo server. `mcp_clienti`: `nome, ritorni: [url], creato` — i client
registrati da Claude (registrazione dinamica). `mcp_codici`: `uid, clientId, ritorno, sfida (PKCE), scope, resource,
scade` — codice di autorizzazione dopo il consenso, 5 minuti, si cancella appena usato. `mcp_token`: `tipo: "accesso" |
"rinnovo", uid, clientId, scope, resource, scade, creato` — accesso un'ora, rinnovo 60 giorni (ruotato a ogni uso). L'id è
l'hash SHA-256 del codice o del token: il valore non sta nel database.

## `mcp_registro/{id}` (15/12)
`ownerUid, householdId, strumento, azione, riassunto, passi: [{ op: "crea" | "modifica" | "elimina", coll, id, prima?, assenti?, copia? }], creato, annullata?`
— una scrittura fatta dalla chat di claude.ai col connettore (functions/src/azioni.js): `prima` = i campi com'erano (e
`assenti` quelli che non c'erano) per una modifica, `copia` = il documento intero per un'eliminazione. Lo strumento `annulla`
rifà i passi al contrario e segna `annullata`. Lo scrive solo il server; lo legge chi ha fatto quelle scritture. Indice
`ownerUid+creato`.

## `bank_connections/{uid}`
`ownerUid, householdId, active, aspsp: { name, country }, sessionId, accounts: [{ uid, name, product, details, currency, type, ibanMask, idMask }], accountIds, consentExpiresAt, linkedAt, unlinkedAt, lastSyncAt, lastAttemptAt, lastSyncCreated, lastError, needsRenewal, sessionStatus, sessionEndedAt?, scartati: [{ key, giorno, descrizione, importo, conto, motivo }], lettura: { conti: [{ uid, conto, tipo, letti, stati, ultimo, ultimi: [{ key, giorno, contabilizzato, verso, stato, importo, descrizione, esito }] }], inAttesa: [{ giorno, descrizione, importo, conto, stato }] }, pending?: { state, authorizationId, aspsp, startedAt }`
Scritta solo dalla function `bank` e da `syncBank`. Il client legge solo la propria (la pagina Banca la segue in tempo reale). `pending` c'è tra l'avvio del consenso e il ritorno dalla banca: lo `state` serve a riconoscere il ritorno. `ibanMask` = prime due e ultime quattro cifre dell'IBAN; `idMask` = ultime quattro dell'altro identificativo (carte senza IBAN). `name` con alcune banche (Intesa) è l'intestatario: la pagina nomina il conto da `product`, `details` o `type` (`cash_account_type`). `lastSyncAt` = ultima lettura riuscita, `lastAttemptAt` = ultimo tentativo. `needsRenewal`: la banca ha chiuso il consenso prima di `consentExpiresAt` (Enable Banking risponde `EXPIRED_SESSION`); `syncBank` salta il collegamento finché `concludi` non lo rinnova; `sessionStatus` è lo stato della sessione secondo `GET /sessions/{id}` (`EXPIRED`, `REVOKED`, …), `sessionEndedAt` quando ce ne siamo accorti. `appId`/`privateKey` (credenziali proprie del collegamento) sono previsti ma non usati.
`lettura`: com'è andata l'ultima lettura riuscita: per conto quanti movimenti ha dato la banca e in che stato (`stati`, es. `{ "DBIT BOOK": 9, "DBIT PDNG": 2 }`), gli ultimi 12 movimenti con l'esito (proposta nuova, già confermata, scartato e perché, in attesa, entrata, fuori dal periodo, stato non considerato: si vedono toccando il conto), e le uscite non ancora contabilizzate (fino a 15), mostrate nella pagina Banca ma non proposte. I testi dei movimenti stanno solo qui, mai nei registri: il flusso Diagnosi li pubblica nelle annotazioni e il repository è pubblico.
`scartati`: le ultime 12 uscite lette e non proposte (saldo della carta di credito, giroconti), col motivo, mostrate nella pagina Banca; una proposta della banca ancora in attesa per un movimento poi scartato passa a `status: "discarded"`.
Le proposte create dalla banca hanno id `eb_<entry_reference>`, `source: "bank"`, `visibility: "private"` e in `payload` anche `account` (nome del conto), `merchantCategory` (MCC) e `bankTxId`.

## `avvisi_stato/{householdId}`
`ultimoGiro, cercatoFino, annunciati: { <hash>: ms }, ricordati: { <hash>: ms }, riepilogo: "AAAA-MM-GG"` — solo server
(funzione `giroAvvisi`, ogni 5 minuti): fin dove si sono cercati gli eventi nuovi del calendario della casa (avanza solo
quando la lettura riesce), quali eventi sono già stati
annunciati e quali promemoria già mandati (chiave = hash di persona, evento e inizio; si dimenticano dopo due giorni),
in che giorno è partito l'ultimo riepilogo del mattino.

## Regole in sintesi (`firestore.rules`)

- lettura: proprietario, oppure membro della casa se `shared`
- creazione: `ownerUid` = chiamante, `householdId` di cui è membro, `visibility` valida
- modifica: proprietario; i membri possono modificare i documenti condivisi senza toccare `ownerUid`, `householdId`, `visibility`
- cancellazione: proprietario o membro (se condiviso)
- `journal_entries`, `journal_photos`: come le altre collezioni della casa (`canRead`, `validNew`, `canWrite`, `canDelete`), in più nessuno cambia `ownerUid` né `householdId` (`modificaNota`)
- `households`: un non membro può solo aggiungersi, fino a 2 membri
- `prodotti`: lettura per chi è autenticato, scrittura solo dal server
- `avvisi_stato`, `google_tokens`, `off_account`, `tennis_account`, `tc_account`, `drive_testi`: solo il server
- `projects.cartella`: solo il server (l'app non la mette in un progetto nuovo né la cambia)
- `drive_cartelle`, `drive_file`: solo il server
- `mcp_clienti`, `mcp_codici`, `mcp_token`: solo il server; `mcp_registro`: lettura del proprietario, scrittura solo dal server
- `domande`: solo del proprietario; `consumi`: lettura del proprietario, scrittura solo dal server

## Eventi di Google Calendar (non su Firestore)
Gli eventi restano su Google. L'app vi scrive solo `extendedProperties.shared.ddProgetto` = id del progetto dell'evento (7/11;
"" = nessuno), letto come `progetto` da `core/calendario.js`. Le proposte `event` dell'agente per una nota di un progetto portano
`payload.projectId`, che la conferma scrive nell'evento.

## Backup (fuori da Firestore)
Ogni lunedì una copia di tutte le collezioni in Cloud Storage, `gs://macroapp-b9bd0-backup/<AAAA-MM-GG-HHMM>/` (formato
dell'export gestito: `all_namespaces/kind_<collezione>/…` più il file `<cartella>.overall_export_metadata`), tenuta 56 giorni.
Una collezione nuova entra da sola nel backup (la funzione elenca le collezioni a ogni giro). docs/ARCHITETTURA.md, Backup.
