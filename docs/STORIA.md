# Storia dei lavori

Cronaca di cosa è stato fatto, scelto e scoperto in Debiti e Doveri, dalla più vecchia alla più recente. Fino al 14/11
stava nella sezione «Stato» di CLAUDE.md (spostata qui intera il 14/11, senza togliere nulla: le voci sono le stesse, con
le date e le spunte di allora, raggruppate per il giorno in cui il lavoro è cominciato; una voce racconta anche i seguiti
dei giorni dopo). In CLAUDE.md restano le decisioni in vigore, ciò che è da verificare e ciò che è aperto.

**Le cronache nuove si aggiungono in fondo**, sotto il giorno, con lo stesso stile: cosa ha chiesto Mattia (con le sue
parole quando servono), cosa si è fatto e perché, cosa resta da verificare.

## 22–23 ottobre: la base

- [x] Pubblicazione automatica, accesso Google (anche da app installata), service worker

- [x] Lista (stile Bring), Spese (stile Splitwise, ricorrenti, pareggio), Diario con agente, Task per
      progetti con persone, Manuale con rubrica e categorie della casa

- [x] Agente del diario funzionante (Sonnet, ~7 s): le proposte entrano nei moduli con la spunta

- [x] Fogli con la barra in basso, menu a sinistra, apertura sul Diario, scorciatoie Chiama/WhatsApp/
      Telegram sui task con una persona che ha il numero (`modiDiContatto`, `canaleDa` in rubrica.js)

- [x] Pagine pubbliche `/privacy` e `/termini` (richieste da Enable Banking)

## 23 ottobre

- [x] **Banca, codice**: function `bank` (banche → avvia `POST /auth` → ritorno su `/banca?code=…` →
      concludi `POST /sessions` → conti in `bank_connections/{uid}`; scollega; sincronizza), pagina
      Banca dal menu, proposte di spesa **personali** dai movimenti (la spesa confermata nasce condivisa).
      Il flusso è coperto dalle prove con una function finta (`prove/finto/firebase.js`).

- [x] **Banca collegata** (23/10, Intesa Sanpaolo, quattro rapporti di cui due senza IBAN). Il 25/10 la
      sessione si è chiusa nella notte con `EXPIRED_SESSION` (consenso dichiarato fino a gennaio): ora è uno
      stato gestito (`needsRenewal`, pagina «Collegamento interrotto» con «Rinnova il consenso» in basso a
      destra, `syncBank` lo salta, `sessionStatus` da `GET /sessions/{id}` per capire chi l'ha chiusa).
      Causa non accertata: Mattia ha riprovato a collegare, ma la sessione era già chiusa; la prossima
      volta `sessionStatus` dirà se è EXPIRED o REVOKED.

- [ ] **Banca, messa in funzione** (fatto, tenuto come promemoria per l'altra persona): app in **produzione**,
      modalità ristretta (gratuita, conti propri); «Allowed Redirect URLs» =
      `https://macroapp-b9bd0.web.app/banca`; **Link accounts** per ogni conto da leggere (senza questo
      passo `/sessions` torna senza conti); ENABLE_BANKING_APP_ID e ENABLE_BANKING_PRIVATE_KEY (il
      .pem intero) in Secret Manager, poi un deploy. Prima prova dal telefono: menu → Banca → + →
      banca → consenso → ritorno → «Leggi ora». Da verificare coi dati veri: formato di
      `entry_reference` (deduplica), descrizioni dei movimenti (`descrizioneDi` in enable.js), MCC,
      quali conti espone la banca. La compagna, per collegare il suo conto, lo aggiunge con «Link
      accounts» nello stesso Control Panel (una sola app per la casa).

- [x] **Google Contatti, integrazione vera**: permesso dato una volta (refresh token in `google_tokens`,
      solo server), ricerca nei contatti mentre si scrive un nome (task, persona nuova del manuale),
      in rubrica solo le persone collegate (`googleId`), telefono/mail/indirizzo aggiornati da Google
      all'avvio e all'apertura della scheda. L'elenco si legge tutto (`connections`, in memoria) e si
      filtra sul telefono: niente `searchContacts`, che ha una cache lenta ad aggiornarsi.
      Da fare una volta (Mattia): aggiungere `https://macroapp-b9bd0.web.app/google-contatti` agli URI
      di reindirizzamento del client «Web client (auto created by Google Service)». Se il permesso
      scade dopo 7 giorni, la schermata di consenso OAuth è in modalità di test.

- [x] **Diario per progetto** (primo caso il tennis: lezioni che Mattia prende, dettate da lui dopo
      la lezione). Una nota può avere un progetto (`journal_entries.projectId`); un progetto può avere
      istruzioni per il diario (`projects.istruzioni`, come quelle di un progetto Claude). Con le
      istruzioni l'agente scrive anche `riepilogo` nella nota, con come contesto le ultime 8 note dello
      stesso progetto (riepilogo se c'è, se no testo; indice ownerUid + projectId + createdAt, senza
      indice va avanti senza contesto). Diario: pillole Tutte/progetti (quelli con istruzioni o con
      note), riepilogo al posto del testo e «Trascrizione» ripiegata; nel progetto dei Task il pulsante
      Diario apre il Diario filtrato. Le note restano private anche in un progetto condiviso (fino al 7/11: ora sono della casa, vedi Stato).
      Prova con l'API vera: Diagnosi con `provaai` e `istruzioni` compilato.

- [ ] Diario per progetto, seguiti: importare lo storico delle lezioni dalle chat del progetto Claude
      (esportazione dei dati di claude.ai); valutare con le note vere quante precedenti servono
      e se la sintesi proposta rispetta le correzioni fatte a mano.

- [ ] Riga di contesto per pagina, stile Leghe Fantacalcio (Task «2 in ritardo · 3 oggi»,
      Spese «Ottobre · X ti deve…»)

- [ ] Identità visiva definitiva (resto dell'app): da decidere con Mattia

Bassa priorità (Mattia, 23/10: la revisione delle spese è meno rilevante), previste in
`docs/ARCHITETTURA.md`: regole di spesa apprese (`expense_rules`: c'è la regola Firestore, nessuno
le scrive né le applica in `syncBank`), bonifici tra i due membri riconosciuti come pareggi, divisione
a percentuale.

## 24 ottobre

- [x] **Dissolvenze come in Leghe** (24/10, dal video di Mattia: uscita ~150 ms sul fondo, entrata
      ~250 ms, indietro ~100 ms, schede in basso di fatto a taglio). Pagine: View Transitions nel
      router; fogli: animazioni CSS sul foglio, che resta attivo mentre compare; menu: velo in
      dissolvenza e cambio di pagina dopo il rientro del pannello. Le prove controllano i passaggi.

## 25 ottobre

- [x] **Carta di credito** (25/10, scelta di Mattia): si leggono gli acquisti della carta uno per uno e si
      scarta il suo addebito mensile sul conto (importo abbinato a un'entrata sulla carta, altrimenti
      testo); giroconti tra conti letti scartati; scarti visibili nella pagina Banca. Regole in
      `classifica` (enable.js), prova senza rete: `node functions/strumenti/prova-banca.mjs`.
      Da verificare al primo estratto conto vero: che l'addebito finisca tra gli scartati e gli acquisti
      tra le proposte (vedi docs/ARCHITETTURA.md, Banca); cosa sia il quarto rapporto senza IBAN.
      25/10: Mattia non vedeva gli acquisti con la carta del giorno prima. Il rinnovo e le letture erano
      riusciti; ipotesi: movimenti non ancora contabilizzati, che non diventano proposte. Ora la pagina
      Banca li mostra («In attesa di contabilizzazione») e dice per conto quanti movimenti ha dato la banca
      (`lettura` in bank_connections). Se la carta risulta con 0 movimenti letti, Intesa non li espone.
      Poi: la carta dava 29 movimenti, ma gli acquisti del giorno prima né proposti né in attesa. Toccando
      un conto ora si vedono gli ultimi 12 movimenti con l'esito di ciascuno (`lettura.conti[].ultimi`):
      da lì si capisce se Intesa li segna come entrate, con uno stato diverso o con una data fuori periodo.
      Repository pubblico: niente testi dei movimenti nei registri (Diagnosi li pubblica).
      25/10, 11:42: dopo quattro letture col consenso nuovo Intesa ha risposto 429 «consented multiplicity
      per day» (limite PSD2 di 4 letture al giorno senza l'utente). «Leggi ora» ora manda le intestazioni
      PSU (IP e browser dell'utente), così non conta; da verificare che Intesa le rispetti.

- [x] **Lista per reparti** (25/10, scelta di Mattia tra tre anteprime: etichette con filetto). Reparti e
      ordine del giro sono un'ipotesi: da adattare quando Mattia dice in che ordine li trova nel suo
      supermercato. Corretta l'icona dei surgelati («gelat» prendeva anche «surgelate»).

- [x] **Nome** (25/10, scelta di Mattia): «Debiti e Doveri», breve «D&D» (manifest, titoli, pagine pubbliche).

- [x] **Notifiche push** (25/10): spese condivise e pareggi, task condivisi nuovi e fatti, aggiunte alla lista
      (una notifica che si aggiorna), banca (spese da confermare dopo la lettura del mattino, consenso chiuso).
      Mai a chi ha fatto la cosa; categorie per persona. L'app segnala, il server decide (docs/ARCHITETTURA.md,
      Notifiche). Da verificare dal telefono: attivazione (menu → Notifiche → Attiva → «Manda una prova») su
      entrambi i telefoni; se `getToken` fallisce, controllare che la chiave API web non escluda le API
      «Firebase Installations» e «FCM Registration».

## 26 ottobre

- [x] **Sintesi del progetto** (26/10, scelta di Mattia). Tre livelli: la nota (log), il riepilogo della nota
      (la lezione ripulita), la sintesi del progetto (lo stato: cosa è emerso finora, per temi, secondo le
      istruzioni). L'agente propone la sintesi aggiornata dopo ogni nota di un progetto con istruzioni
      (`project_summary`, sotto la nota, ripiegata); la spunta scrive `projects.sintesi`; si corregge a mano
      dalla pagina del progetto. La prima sintesi si costruisce da tutte le note del progetto (fino a 30); poi
      il contesto è sintesi + ultime 8 note. Il tipo di proposta «Appunto» (`note`) non viene più proposto: le
      informazioni vanno nella sintesi, nel manuale («info») o restano nella nota.
      Mattia prova per qualche settimana in parallelo il progetto Claude e questo diario.

- [x] **Pagina del progetto** (26/10, scelte C+D tra quattro schermate): menu → Progetti → Tennis. Sintesi per
      temi (le sezioni «## » del testo, con «Stato: …» come etichetta colorata e le lezioni in cui il tema è
      emerso), Lezioni (giorno grande, titolo e temi scritti dall'AI con il riepilogo: `journal_entries.titolo`,
      `temi`; foglio di lettura con riepilogo intero e trascrizione ripiegata), Da fare. La struttura per temi è
      una convenzione sul testo, non uno schema annidato (che l'output strutturato non regge): il collegamento
      tema → lezioni lo fa l'app incrociando `temi` con i nomi delle sezioni. Le note analizzate prima del 26/10
      non hanno titolo né temi finché non si rianalizzano (titolo di ripiego dalla prima riga del riepilogo).
      Da verificare con le note vere: che i nomi dei temi restino stabili da una lezione all'altra.
      La data di una nota si cambia dal suo foglio (pillola «Giorno», come in Spese): Mattia inserisce le
      lezioni passate per partire dalla stessa base del progetto Claude; l'ordine ovunque segue `createdAt`.
      26/10, 11:10: la prima sintesi vera aveva come sezioni le rubriche delle istruzioni («Nodi ricorrenti»,
      «Stato per colpo», «Su cosa lavorare», «Fisico»), quindi i temi delle note erano quelli e i contatori
      inutili. Il prompt ora dice che le sezioni sono i temi concreti (un colpo, gli spostamenti, il fisico) e
      che le rubriche delle istruzioni vivono dentro ogni tema; se le istruzioni elencano i temi, usa quelli.
      **Colore del progetto** (`projects.colore`: giallo pallina, arancio, azzurro, rosa, verde; scelta nel
      foglio del progetto, `sceltaColore` in ui.js): sulla pagina del progetto (`.pagina-progetto`, con
      `<html data-colore>`) prende il posto dell'accento su pillole attive, +, giorni, etichette dei temi,
      nome del tema aperto, pallino accanto al titolo e nel menu. Variabili `--c-<colore>*` in base.css,
      chiaro e notte. Primo caso: Tennis giallo (richiesta di Mattia).
      **Rubriche e fonti** (29/10, dalle prime lezioni vere con Opus): nella sintesi le rubriche dentro un tema
      («Acquisito:», «In lavorazione:», «Chiave:») uscivano come voci rientrate e l'app le appiattiva in un solo
      elenco; ora `testoRicco` le mostra come etichette (h5) con l'elenco sotto, e il prompt chiede righe con i due
      punti senza rientri. Una lezione ricostruita a posteriori (dettata il 29/10, con la data del giorno) aveva nel
      riepilogo punti mai detti, presi dalla sintesi o dalle note precedenti: ora il riepilogo prende SOLO dal testo
      della nota (rianalizzata, Mattia la trova «molto buona»). Corretto anche un difetto vicino, che quella volta
      non c'entrava: le «precedenti» erano le ultime 8 per `createdAt`, comprese quelle successive alla data di una
      nota datata indietro, e il modello non sapeva la data della nota. Ora precedenti = solo quelle con data
      anteriore, la nota porta la sua data (`dataNota`), le successive si contano (con la sintesi) o si danno a parte
      (senza). Tempi veri di Opus su una lezione: 30–46 s.
      La sintesi si propone solo se il modello la cambia: rianalizzando una nota già entrata nella sintesi (proposta
      confermata), torna identica e prima non compariva nulla. Ora (scelta A di Mattia, 29/10: sintesi sempre
      automatica, niente pulsante «Aggiorna la sintesi») il server scrive `journal_entries.sintesiEsito`
      («proposta» | «invariata») e l'app mostra «Sintesi del progetto invariata» sotto la nota e nel foglio della
      lezione (`sintesiInvariata` in diario), più un avviso a fine analisi.
      Da valutare con Mattia: Fable 5.1 per le note dei progetti (10/50 $ per milione
      contro 4/20 di Opus; più lento: servirebbero streaming e un tempo massimo più lungo) o Opus con `effort` alto
      (oggi non è impostato: Opus 5.5 va a «medium»).
      **Storico della sintesi** (26/10, richiesta di Mattia): ogni cambio (spunta della proposta, modifica a mano,
      ripristino) mette la versione precedente in `projects.sintesiStorico` (ultime 10, `{ testo, at, origine }`),
      sempre via `salvaSintesi` in components/sintesi.js. «Versioni» nella vista Sintesi: si rileggono e si
      ripristinano (l'attuale finisce nello storico).

- [x] **Niente lampi di «vuoto»** (26/10, dal video di Mattia): cambiando filtro nel Diario compariva per
      ~100 ms «Nessuna nota in questo progetto» / «Il diario è vuoto», e lo stesso in Task e Spese all'apertura.
      Ora ascolti condivisi in db.js, `attesa` nelle pagine con più fonti, anteprima del filtro dalle ultime note.
      Corretto anche il foglio di Google Contatti, che aspetta la rubrica (senza, chi c'è già sembrava nuovo).

- [ ] Bozze confermate: finiscono in `notes`, che nessuna pagina mostra (si usano dalla proposta: Copia, Apri
      nella mail/WhatsApp). Decidere se serve una pagina o se togliere la conferma.

- [x] **Icona** (26/10, scelta di Mattia tra una trentina di varianti): due palline sovrapposte, giallo pallina
      (`--c-giallo`) a sinistra e verdolino (`--tessera-verde`) a destra, la parte in comune del colore del fondo
      (inchiostro #1F1F1C). Le due persone e ciò che condividono; il giallo richiama il tennis. Mattia usa le
      icone tonde: palline di raggio 16 su 64, dentro la zona sicura del ritaglio. Sorgenti `icons/icon.svg`
      (tonda, favicon e «any») e `icons/icon-maskable.svg` (fondo pieno: PNG maskable e `apple-touch-icon.png`).
      I PNG si rigenerano dagli SVG (Chromium, sfondo trasparente). Scartato lo sfondo carta: il giallo non si vedeva.
      Sui telefoni: Chrome rilegge il manifest all'avvio (al più una volta al giorno) e aggiorna l'app
      installata con nome e icona nuovi, senza reinstallarla; da Chrome 144 può chiedere conferma
      («Rivedi aggiornamento dell'app»). Il cambio di nome del 25/10 segue la stessa strada.
      Su Android Chrome chiede il nuovo WebAPK solo con tutte le finestre dell'app chiuse, telefono in carica e
      Wi-Fi (web.dev, «manifest-updates»). Da Chrome 144 un'icona conta come cambiata solo se cambia il campo
      `icons` del manifest: **cambiando il disegno, cambia anche il nome del file** (o un `?v=` nell'URL).
      28/10: due giorni dopo l'icona sul telefono di Mattia era ancora la vecchia; il manifest pubblicato era
      quello nuovo. Per forzare: in carica e in Wi-Fi, chiudere e «Arresto forzato» dell'app, `chrome://webapks`
      in Chrome → «Update» su D&D («Update Status» = Pending), aprire e richiudere l'app; se D&D non è
      nell'elenco, è un collegamento semplice e va reinstallata da Chrome.

## 27 ottobre

- [x] **Modelli AI** (27/10, scelta di Mattia): Sonnet per le note semplici, Opus per quelle dei progetti con
      istruzioni; si cambiano da menu → Modelli AI (anche Haiku). Il server legge `users.modelli` (chiavi non
      valide → predefinito); la nota segna `modello` e il Diario lo mostra accanto all'ora. Tutti e tre ragionano
      prima di rispondere e il ragionamento conta in `max_tokens`: tetti 8000 (semplici) e 32000 (progetti).
      Opus su una nota di progetto lunga può metterci minuti: function a 300 s, app a 310 s. Da verificare con le
      lezioni vere: durata di Opus e se la sintesi è davvero migliore di quella di Sonnet.
      Prova con l'API vera da terminale: `MODELLO=opus ISTRUZIONI=… node functions/strumenti/prova-agente.mjs "…"`.

- [x] **Google, collegamento unico** (27/10, scelta di Mattia: calendario condiviso «completamente» su Google
      Calendar e accesso completo in lettura al suo Drive). La function `contatti` è diventata `google`
      (deploy.yml la rende invocabile; `firebase deploy --force` toglie la vecchia); scope aggiunti
      `calendar.readonly` + `calendar.events` e `drive.readonly`, tre spunte facoltative nella pagina di Google
      (`users.google.permessi`). Chi aveva collegato solo i contatti (`users.contattiGoogle`) resta collegato
      con quel solo permesso finché non ricollega dalla pagina Google. L'URI di ritorno resta
      `/google-contatti`, così non c'è niente da aggiungere nel client OAuth. Gli scope sono «sensibili» (Calendar)
      e «ristretto» (Drive): in modalità di test il permesso scade dopo 7 giorni per entrambi.
      **Da verificare dal telefono**: il primo ricollegamento con le tre spunte; se la pagina di Google blocca
      lo scope di Drive («app non verificata» non basta), togliere `drive.readonly` da SCOPES in account.js e
      tenere i documenti come link.
      **Calendario** (27/10): menu → Google → Calendario → scelta tra i propri calendari (`households.calendario`);
      Mattia crea «Casa» su Google Calendar e lo condivide con la compagna (permesso di modificare), lei lo vede
      con il suo account una volta collegato Google. Pagina Calendario (menu → Casa): agenda dei prossimi 60
      giorni, + per un evento (scritto subito su Google), modifica ed eliminazione dal foglio; l'agente propone
      `event` dalle note con giorno, ora e luogo (conferma → evento nel calendario della casa; senza calendario
      scelto la conferma dice di sceglierlo e la proposta resta). Le prove fingono le API di Calendar e Drive
      con `pg.route`. Da verificare con l'API vera: che il PATCH con `date`/`dateTime` a `null` cambi davvero un
      evento da orario a giorno intero e viceversa; i colori del calendario non si usano.
      **Aspetto** (27/10, sera, scelte di Mattia tra schermate: B per il Diario, 1 per il Calendario): il Calendario
      nel menu era scomodo, quindi in cima al Diario «Prossimi giorni» con le righe del Calendario e il link alla
      pagina; il Calendario ha preso la grammatica delle lezioni del tennis (numero del giorno in Instrument Serif,
      giorno della settimana sotto, fascia per mese). La striscia non compare prima delle note (`dati.pronta()`) e
      all'apertura usa l'ultima lettura salvata sul telefono, così non spinge giù la pagina quando arriva Google.
      **Drive** (27/10): dal foglio del progetto e della voce del manuale, «Documenti da Drive» (ricerca per nome in
      tutto il Drive, anche condivisi; `documenti` [{ id, nome, mime, link }]); nella pagina del progetto in fondo alla
      Sintesi; per i progetti con istruzioni l'agente legge il testo (Docs/Sheets/Slides esportati, file di testo; PDF solo
      per nome; limiti in `functions/src/google/drive.js`) con il permesso dell'utente (`tokenServer`). Non c'è una ricerca
      libera dell'agente su tutto il Drive (troppo rumore per il prompt). Da valutare: lettura dei PDF (serve una libreria
      nelle functions), cache del testo per `modifiedTime`.

- [x] **Note vocali** (27/10, richiesta di Mattia: «lo stesso flusso della dettatura nell'app Claude»). Nel foglio
      della nota «Registra» in basso a sinistra: si parla quanto serve, «Ferma», la trascrizione si aggiunge al campo
      e si salva come sempre (poi l'agente). Trascrive Gemini (`gemini-3.8-flash`, generateContent con l'audio in
      linea) perché Claude non accetta audio, come nell'app Claude dove a Claude arriva il testo. Il prompt ha il
      vocabolario: nome, istruzioni e temi della sintesi del progetto scelto nel foglio, nomi della rubrica. Scartato
      `gemini-3.5-transcribe`: vocabolario solo come elenco di termini, audio da caricare con la Files API, costo
      ~2,5 volte. Costo stimato ~0,2 centesimi di dollaro al minuto (prezzi raddoppiati dal 2027); nel registro di
      `trascrivi` durata e token, mai il testo. Prova: Diagnosi con `provatrascrizione` (campione sintetico in functions/strumenti/campioni,
      con e senza contesto) o `node functions/strumenti/prova-trascrizione.mjs file.webm`.
      27/10, sera: la Diagnosi ha dato `API_KEY_INVALID` per GEMINI_API_KEY (chiave in Secret Manager non valida):
      Mattia ne crea una in AI Studio nel progetto macroapp-b9bd0 (che ha già la fatturazione per Firebase), nuova
      versione del segreto, poi deploy e Diagnosi con `provatrascrizione`.
      **Da verificare dal telefono**: qualità rispetto all'app Claude su una lezione vera; su iPhone (audio/mp4 →
      `audio/m4a`) se Gemini lo accetta; se lo schermo si spegne, che la registrazione non si interrompa (wake lock).
      Possibile seguito, se Mattia lo vuole: salvare e analizzare subito dopo la trascrizione, senza passare dal campo.

- [x] **Prodotti dal codice a barre** (27/10, richiesta di Mattia: «come Yuka, ma su dati aperti»). Open Food Facts
      via function `prodotto` (User-Agent, cache `prodotti/{ean}`), indice 0–100 nostro (docs/ARCHITETTURA.md,
      Prodotti: Nutri-Score 50, additivi 25 con rischio EFSA dalla tassonomia OFF, NOVA 15, bio 10; tetto 49 con un
      additivo a rischio alto; dal 29/10 il modello 2, sotto), scheda con «In lista come», «Preso»/«Da comprare», pallino sulla tessera.
      Scanner: `BarcodeDetector` (Chrome Android); su iPhone non c'è e si scrive il codice (eventuale libreria ZXing).
      **Non verificato con l'API vera**: la sessione non raggiungeva openfoodfacts.org (né i dump), quindi la prova
      è su schede costruite a mano nel formato dell'API e la copertura dei prodotti italiani è da misurare dal
      telefono: menu → Lista → + → Scansiona su una decina di prodotti della dispensa. Da controllare al primo uso: i nomi in
      `categories_tags_it` (sono il nome proposto per la tessera) e che la function non prenda 403/429 da OFF (il
      messaggio lo dice). L'API v2 riconverte i nutrienti nel formato `*_100g` anche col nuovo schema di OFF (API.pm).
      **Primo uso vero** (29/10, Mattia, cinque prodotti con OFF e Yuka): le schede arrivano. Corretti: la schermata ferma
      durante la ricerca (lo scanner chiudeva con un `history.back()` che chiudeva anche il foglio di attesa: ora lo
      sostituisce, e l'attesa ha l'anello, il codice, l'avviso dopo 6 s, «Riprova»); il tondo «Scansiona» sopra il + della
      Lista (richiesta di Mattia: un passaggio in meno); «Crema mani» proposta come simile a «Crema di nocciole»; «Rileggi».
      **Confronto con Yuka** in docs/ARCHITETTURA.md (Prodotti): le distanze grandi vengono dalla parte nutrizionale e dai
      dati OFF, non dai pesi. **Modello 2 dell'indice** (29/10, deciso da Mattia): additivi per rischio (−5 per non valutato,
      al più −20; tetti 50/20), NOVA 4 = 25, bio ignoto senza ingredienti. `VERSIONE_INDICE` (server e `components/prodotto.js`,
      da tenere uguali): le schede in cache si ricalcolano alla prossima lettura (`ricalcola`), le voci della Lista con un
      riassunto vecchio si rileggono all'apertura (`aggiornaRiassunti`). Da fare a mano su OFF: ingredienti e categoria
      della crema 100% nocciole Esselunga, poi «Rileggi».
      **Scheda come in Yuka** (31/10, richiesta di Mattia, docs/ARCHITETTURA.md, Prodotti): valori divisi in Positivo e
      Negativo con frase e pallino, poi additivi, trasformazione spiegata e Nutri-Score in fondo; bio solo come foglia verde
      accanto al nome. Schede v2 (`VERSIONE_SCHEDA` in off.js): nome di ripiego (breve, inglese, francese; in mancanza il
      titolo è la marca), `bevanda`, frutta e verdura stimata, `novaMarcatori`; le schede in cache più vecchie si rileggono
      da OFF alla prossima apertura. Secondo confronto con Yuka (Belle Buone sesamo e mais, 57 contro 30): la scheda OFF
      è senza ingredienti né nome, e il Nutri-Score 2023 dà D (11) dove il 2017 di Yuka dà C (7). Proposto un Nutri-Score
      continuo dentro la lettera: Mattia (31/10) «il Nutri-Score non mi interessa», quindi niente, e la sezione Nutri-Score
      è tolta dalla scheda (negli avvisi «valori nutrizionali»). Resta metà dell'indice: proposto di ricavare la parte
      nutrizionale dalle fasce di Positivo / Negativo, Mattia (31/10) ha scelto di tenere l'indice com'è («una media di
      tutto, un punteggio nostro»). Non riproporlo.
      **Cosmetici** (31/10 sera, richiesta di Mattia; docs/ARCHITETTURA.md, Prodotti): la scansione di un cosmetico arriva da
      Open Beauty Facts (rinvio di `product_type=all`) e `normalizzaCosmetico` legge la lista INCI. Voto come in Yuka, deciso
      dall'ingrediente peggiore, ma su liste pubbliche (`functions/src/prodotti/cosmetici.js`): alto = interferenti endocrini
      riconosciuti dall'ECHA (butylparaben, 4-MBC), vietati (Lilial, Lyral), benzophenone (CMR); moderato = gruppo A della lista
      della Commissione sui possibili interferenti endocrini nei cosmetici (2019); basso = gruppo B e allergeni delle fragranze
      del reg. UE 2023/1545. 100 − 30/15/4 per ingrediente, tetti 24 e 49. Il «parfum» non conta (non è in nessuna lista).
      Nomi INCI verificati sulla tassonomia CosIng di OBF (GitHub raw, raggiungibile dalla sessione; edlists.org ed EUR-Lex no).
      Un cosmetico entra in Lista nel reparto «Casa e persona». `VERSIONE_SCHEDA` 3: tutte le schede in cache si rileggono
      una volta. **Da verificare dal telefono**: copertura di OBF sui prodotti italiani e qualità delle liste INCI.
      **Completa su Open Food Facts** (1/11, richiesta di Mattia: «zero fatica o quasi»; account OFF creato da lui): dalla
      scheda mancante o senza nome/ingredienti/valori, tre foto → Claude (Sonnet, output strutturato con soli testi,
      `pulisciLettura` converte i numeri) legge → riepilogo dei soli campi mancanti → «Invia» → `product_jqm2.pl` (campi, mai
      sovrascritture; prodotto nuovo con `lang=it`; categoria come `add_categories=it:…`; valori per 100 g, anche per 100 ml)
      e `product_image_upload.pl` (`front_it`, `ingredients_it`, `nutrition_it`), con `app_name` DebitiEDoveri, `app_uuid`
      (sha256 dell'uid) e commento; poi rilettura e cache. Scelta: confermare prima di pubblicare (un errore di lettura
      finirebbe pubblico col nome di Mattia); account chiesto nell'app e non in Secret Manager, così ognuno usa il suo.
      Prova senza rete: `node functions/strumenti/prova-contributo.mjs`. **Non verificato con OFF vero** (la sessione non
      raggiunge openfoodfacts.org): da controllare al primo uso la risposta di `product_jqm2.pl` con l'account (status 1) e
      di `product_image_upload.pl`, che la categoria in italiano venga riconosciuta e che OFF calcoli subito il Nutri-Score.
      Da fare (Mattia o Claude): il modulo d'uso dell'API di OFF che le app che scrivono devono compilare.
      **Primo contributo vero** (1/11, Canestrellini): campi e foto arrivati su OFF (OFF ha calcolato subito il Nutri-Score), ma
      la rilettura ha dato la scheda di prima, finita in cache per un mese. Ora letture fresche dopo una scrittura e con
      «Rileggi» (`leggiOff(ean, { fresco })`), rilettura ripetuta fino a ~10 s su `last_modified_t`, altrimenti cache con
      `rileggere` (riletta a ogni apertura per un giorno) e scheda con `inAggiornamento` (docs/ARCHITETTURA.md, Prodotti).
      Riepilogo «Da aggiungere»: i valori erano in una griglia a due colonne con i «di cui» sfalsati, ora righe come l'etichetta.
      Poi (Mattia: «Rileggi in fondo è scomodo», deve comparire «pratico e visibile» dopo un contributo): «Rileggi» nella barra
      in basso del foglio (↻), e dopo un invio non ancora pubblicato la scheda si aggiorna da sola (`aspetta` in mostraScheda).

## 29 ottobre

- [x] **Diario come le lezioni, titolo e persone** (29/10, richiesta di Mattia dal telefono: una nota lunga occupava
      tutto lo schermo; Diario e lezioni del tennis «mi sembrano due strumenti diversi, quando invece sono lo stesso»; un'
      analisi senza azioni non lasciava traccia). Elenco del Diario con le righe delle lezioni (`rigaNota`), la nota si
      legge toccandola (`apriLettura`, anche dalla pagina del progetto); Rianalizza ed Elimina stanno nel foglio. Per ogni
      nota l'agente scrive titolo e persone nominate (rubrica, o contatti Google con una parola del nome nel testo, letti
      dal server con il permesso dell'utente: `functions/src/google/contatti.js`; all'AI vanno solo quei nomi). Titolo e
      persone si scrivono anche a mano (foglio della nota), e allora l'AI non li cambia. Prova senza Firestore:
      `CONTATTI="Nome Cognome, …" node functions/strumenti/prova-agente.mjs "…"` stampa titolo e persone.
      Da verificare con le note vere: che i nomi dettati male («Ani» per Anna) si colleghino al contatto giusto; costo dei
      token in più (titolo, persone, candidati: poche decine di token per nota).
      Mattia, 29/10 sera: per le note semplici bastano titolo e persone (niente revisione del testo né riepilogo, per ora).
      Possibile seguito: filtro del Diario per persona.

- [x] **Progetti per tutti e Lista più comoda** (29/10, sera, richieste di Mattia dal telefono, con tre progetti: LAMA,
      Leccio, Tennis). Pagina del progetto: «Sintesi · Note · Da fare» per ogni progetto («Lezioni» valeva solo per il
      tennis). Undici colori per i progetti (aggiunti ocra, rosso, viola, blu, terra, grigio; testo sulla tinta sopra 4,5:1).
      Nel Diario l'etichetta del progetto e i temi di una nota hanno il colore del suo progetto. Istruzioni del progetto
      dettabili («Registra» sotto il campo, come nella nota). Lista: la scheda di un prodotto si apriva solo da tre puntini
      di 24 px e dal foglio Modifica; scelta di tenere le tessere a 4 colonne (decisione del 25/10) e cambiare l'accesso: il
      pallino della fascia apre la scheda (angolo di 34 px), i tre puntini hanno anch'essi un angolo di 34 px, nel foglio
      Modifica il prodotto sta in cima. Se le tessere restano scomode, l'alternativa è tornare a 3 colonne.
      **Cronologia delle scansioni**: orologio in testata della Lista → pagina «Prodotti scansionati» (collezione `scansioni`,
      scritta dalla function `prodotto`; le scansioni di prima dalla cache `prodotti`, `lettoDa`). Condivisa nella casa,
      come la Lista: da chiedere a Mattia se la vuole solo sua.

## 1 novembre

- [x] **Altri calendari** (1/11, richiesta di Mattia: il personale, la band, l'associazione accanto a «Casa»). Scelta per
      persona (`users.calendari`), non per casa: l'app legge con l'account di chi guarda, quindi chi vede e chi modifica
      lo decide Google. Scelte di Mattia: il personale (il principale dell'account) si modifica dall'app, gli altri sono in
      sola lettura anche se Google lo permetterebbe; «Prossimi giorni» mostra tutti i calendari. Perché la compagna veda
      il personale di Mattia, lui glielo condivide da Google Calendar («Vedere tutti i dettagli degli eventi») e lei lo
      sceglie: per lei non è il principale, quindi lo legge soltanto. Scartato: leggere i calendari dell'uno per l'altra
      dal server (porterebbe gli eventi dove Google non li porta). Nessun permesso Google nuovo (bastano gli scope del 27/10).
      Le prove fingono quattro calendari, un invito e un concerto presente in due calendari.
      **Da verificare con l'API vera**: il `move` tra la casa e il personale; che gli inviti abbiano davvero
      `organizer.self` assente (se no risulterebbero modificabili).

- [x] **Notifiche, seconda tornata** (1/11, richiesta di Mattia: eventi, promemoria, «pensiamo a quali altre», scelte 1–5 tra
      quelle proposte). Dall'altra persona: spese modificate (cosa è cambiato, «45,00 € (era 40,00 €)») ed eliminate; eventi
      nuovi nel calendario della casa, anche aggiunti da Google Calendar (≤ 5 minuti). Per te: promemoria degli eventi con
      orario dei calendari che vedi, 15/30/60/120 minuti prima (predefinito 1 ora), saltati quando Google Calendar ti avvisa
      già; riepilogo del mattino alle 7:30 (eventi di oggi, task in scadenza o in ritardo, banca: prende il posto della
      notifica delle 7:15); fine analisi del diario se nel frattempo hai lasciato l'app (`avvisaAFine` sulla nota); consenso
      della banca in scadenza; «Google scollegato». Di notte (22:30–7:30) senza suono, si spegne dalla pagina. Funzione
      programmata `giroAvvisi` ogni 5 minuti (docs/ARCHITETTURA.md, Notifiche). Pagina Notifiche in due gruppi.
      **Da verificare dal telefono**: che Chrome rispetti `silent` di notte; il primo riepilogo vero (7:30); un evento
      aggiunto dall'altra persona da Google Calendar; che i promemoria saltino davvero gli eventi per cui Google avvisa.
      **Da controllare (Mattia)**: se la schermata di consenso OAuth è «In produzione» (Google Cloud → Google Auth Platform →
      Pubblico); in test il permesso scade ogni 7 giorni e con lui promemoria e riepilogo (arriva «Google scollegato»). La
      pagina Google dice da quando è collegato: oltre 7 giorni = in produzione.

## 2 novembre

- [x] **Evento dal Diario** (2/11, richiesta di Mattia dal telefono; scelte B + C tra tre schermate, scartata la A: «+ Evento»
      accanto a «Calendario» in cima, contro la regola dell'azione in basso a destra e assente quando la striscia non c'è).
      B: tondo col calendario sopra il + del Diario, come «Scansiona» nella Lista, apre il foglio dell'evento. C: «Evento» tra
      le trasformazioni del foglio della nota (la nota non si salva). Entrambi solo con un calendario in cui scrivere
      (`scriviEventi`). Il giorno non si ricava dal testo: per quello resta la proposta `event` dell'agente.

## 3 novembre

- [x] **Barra in basso per persona** (3/11, richiesta di Mattia: la compagna vuole il Calendario al posto del Diario,
      lui il Diario e il progetto Tennis; scelte: pagina nel menu a sinistra, progetti come sezioni, apertura sulla prima
      sezione). `users.barra`, al più 5 sezioni tra Diario, Lista, Spese, Task, Calendario, Manuale, In attesa e i progetti
      non archiviati; un progetto in barra ha la route `progetto-<id>` e il suo colore quando è aperto. Le prove coprono
      scelta, ordine, limite, apertura sulla prima sezione e il menu che porta alla sezione.
      **Da verificare dal telefono**: il nome del progetto in barra alla prima apertura (viene da localStorage: la prima
      volta su un telefono nuovo dice «Progetto» finché i progetti non arrivano) e lo scorrimento col dito verso un progetto.

## 4 novembre

- [x] **Foto nelle note** (4/11, richiesta di Mattia dal telefono: caricare foto nelle note e, aperta la nota, vederle). Nel
      foglio della nota «Scatta» (fotocamera del telefono) e «Galleria» (anche più d'una; aggiunto «Scatta» lo stesso giorno, Mattia:
      «fammi anche scattare la foto, non solo caricare») con la striscia delle miniature e la × per toglierle; nell'elenco la fotocamera col numero accanto all'ora (icona, non le immagini: l'elenco resta leggero);
      nel foglio di lettura la striscia delle miniature sotto le persone, il tocco apre la foto intera (fondo nero, si chiude
      al tocco; il tasto indietro chiude anche il foglio: i fogli non si impilano). Scelta tecnica: foto in Firestore
      (`journal_photos`, una per documento, JPEG ≤ 1600 px e ≤ 900 KB in base64 più miniatura; regole come le note) e non in
      Cloud Storage, per non aggiungere bucket, regole e passo di deploy; costa di più per GB ma a questi volumi non conta.
      Se le foto diventano tante (centinaia), passare a Storage con gli stessi campi. Le prove coprono scelta, elenco,
      lettura, visore e rimozione. **Da verificare dal telefono**: che «Scatta» apra la fotocamera e torni alla nota con
      il testo già scritto (se Android chiude Chrome mentre la fotocamera è aperta, si perde: allora fotocamera dentro l'app,
      come in contributo.js, ma in un velo sopra il foglio); i tempi con foto da 12 MP (ridotte sul telefono prima di salvare); con la
      cache offline di Firestore le foto si rileggono dal telefono senza rete.

## 5 novembre

- [x] **Giorno a sinistra nei task** (5/11, richiesta di Mattia dal telefono: «anche i task li voglio con i numeri delle date a sx
      come il diario»; le fasce restano). `rigaTask` ha la colonna del giorno delle lezioni (`.riga__giorno`, stessa grammatica
      di `.lezione__giorno`): numero del giorno, sotto «oggi», il giorno della settimana (Prossimi 7 giorni) o il mese (In ritardo,
      Più avanti, completati con la data del fatto); numero solo sulla prima riga dello stesso giorno, colonna vuota senza scadenza
      per tenere i testi allineati; in ritardo il numero è color `--frutto`, sulla pagina del progetto del colore del progetto.
      Tolti dal testo «era per il …», «domani», il giorno della settimana e «fatto il …»: li dicono colonna e fascia.
      Le prove coprono le cinque fasce e la riga senza numero (`4b-task-giorni`).

## 7 novembre

- [x] **Quattro richieste del 7/11** (dal telefono, con tre schermate):
      1. **Evento come in Google Calendar** («rendi l'inserimento degli eventi più simile a Google Calendar come struttura delle info»,
         con la schermata del foglio di Google): `apriEvento` rifatto in tre gruppi separati da filetti — titolo grande e calendari;
         «Tutto il giorno», inizio e fine (data a sinistra, ora a destra), ripetizione; luogo e descrizione. Il nuovo evento è con orario
         come in Google (prima era di tutto il giorno), e c'è la ripetizione (`RIPETIZIONI` → RRULE). Restano fuori, di proposito, il
         fuso (sempre Europe/Rome), gli invitati e le notifiche (quelle dell'app hanno il loro anticipo in Notifiche).
      2. **Note dei progetti condivisi condivise** («io non vedo quelle della mia compagna e lei non vede le mie»): `journal_entries` e
         `journal_photos` con la visibilità del progetto (`core/note.js`); regole: lettura come le altre collezioni della casa, modifica
         ed eliminazione solo di chi ha scritto. Nel Diario e nella pagina del progetto le note dell'altra persona col suo nome, in sola
         lettura (superato la sera stessa: Mattia le vuole modificabili da tutti e due, vedi sopra).
         Note già scritte: all'avvio ciascuno porta le sue (`allineaNote`, dai progetti letti dal server: una copia vecchia sul
         telefono rimetterebbe in comune note appena rese private); cambiando la visibilità di un progetto (solo chi l'ha creato) le
         proprie note la seguono. Le regole
         non lasciano cambiare `ownerUid` né `householdId` di una nota, e l'agente legge le note della casa solo se chi chiama ne è
         membro. L'agente, per una nota di un progetto condiviso, legge come precedenti anche quelle dell'altra persona (`di="Nome"`
         nella richiesta). Indici nuovi `householdId+visibility(+projectId)+createdAt`; finché si costruiscono, `seguiNote` ripiega
         sulle sole note proprie. Casi scoperti: un progetto condiviso reso privato non rende private subito le note dell'altra
         persona (lo fa il suo telefono al prossimo allineamento); le foto aggiunte da una versione vecchia dell'app a una nota già
         condivisa restano private.
      3. **Colori dei progetti sempre visibili** («anche quando sei nel diario, che caratterizzino sempre il progetto»): pillole dei
         progetti col pallino del colore e piene del colore quando scelte (`pillolaProgetto`: Diario, foglio della nota, Task); Diario
         filtrato col + e i giorni nel colore del progetto, come la pagina del progetto; su «Tutte» l'etichetta col pallino.
      4. **Barra in basso che scorreva nella Lista**: una tessera con la marca sotto il nome (nowrap) allargava la griglia dei recenti
         di ~12 px oltre lo schermo; il telefono allargava la pagina e la barra fissa si spostava col dito. `minmax(0, 1fr)` e
         `min-width: 0` sulle tessere, più `overflow-x: clip` su `#app` perché non ricapiti altrove.
      Le prove coprono il foglio dell'evento (struttura, durata che segue l'inizio, fine dopo mezzanotte e ritorno allo stesso giorno,
      tutto il giorno da un evento fino a mezzanotte, ripetizione), le note condivise (allineamento al cambio di visibilità nei due
      sensi e all'avvio, nota della compagna in sola lettura, nota nuova condivisa) e i colori. Una revisione separata del diff ha
      trovato i casi corretti sopra (copia vecchia dei progetti, fine rimasta al giorno dopo, `householdId` preso sulla parola).

- [x] **Seconda tornata del 7/11** (dal telefono, dopo la prima):
      1. **Note condivise modificabili da tutti e due** («le note condivise possono modificarle tutte, al massimo fammi vedere chi ha
         modificato per ultimo»): regole come le altre collezioni della casa (`modificaNota`: nessuno cambia proprietario né casa, la
         visibilità solo chi l'ha scritta; eliminazione con `canDelete`), `analyzeEntry` accetta una nota condivisa della propria casa.
         Il foglio di una nota dell'altra persona offre solo i progetti condivisi (niente «Nessuno»: resterebbe visibile solo a lei).
         Ogni modifica a mano firma la nota (`modificataDa`, `modificataAt`): in fondo al foglio di lettura, in piccolo e chiaro,
         «Ultima modifica: Giulia, oggi alle 18:40». Le azioni proposte tornano sotto tutte le note.
      2. **Progetto negli eventi**: riga col pallino del colore nel foglio dell'evento («Nessun progetto» o un progetto), salvato su
         Google in `extendedProperties.shared.ddProgetto`; nelle righe del Calendario e dei Prossimi giorni l'etichetta del progetto
         nel suo colore; il tondo del Diario filtrato e «Evento» dalla nota partono col progetto; gli eventi proposti da una nota di
         un progetto lo portano (`payload.projectId`).
      3. **Banca in Spese** («rendi più intuitive le azioni della banca da confermare… accanto a ricorrenti con un pallino»): vedi
         `modules/spese` nella mappa. La notifica delle spese lette apre `#/spese/banca`; la pagina Banca porta lì.
      4. **Azioni da confermare più chiare** («separare importo dalla descrizione, la data con l'impostazione classica sulla sx»):
         `renderAzione` rifatta come le righe delle altre sezioni (vedi la mappa), uguale sotto le note e in «Azioni da confermare».
      Le prove coprono la modifica della nota di Giulia (firma e riga in fondo, solo progetti condivisi), il progetto dell'evento
      (proprietà su Google, etichetta col colore), le tre scelte della banca in Spese (dividi, riga toccata con divisione cambiata,
      solo mia) col pallino che scende, e la riga d'azione (giorno a sinistra, titolo senza la scadenza, icona senza giorno).

- [x] **Analisi e telefono bloccato** (7/11, notte, Mattia: «spesso dice non analizzata dopo aver bloccato il telefono e rilancio
      l'analisi… poi l'analisi dopo un po' compare»). Causa: bloccando il telefono la richiesta ad `analyzeEntry` cadeva, l'app
      scriveva `analysisError` e mostrava «non analizzata» mentre il server finiva; rilanciandola ne partiva una seconda in
      parallelo. Ora lo stato sta sulla nota e lo scrive il server (`journal_entries.analisi`, docs/MODELLO-DATI.md): «Analizzo…»
      nella riga e nel foglio (pulsante spento) finché il server non ha finito, su tutti e due i telefoni; una seconda richiesta
      mentre una è in corso non riparte (`giaInCorso`); una risposta persa (codici di collegamento senza messaggio del server) non
      è un errore, l'app dice che l'analisi continua; un «in corso» oltre 330 s (funzione interrotta) torna «non analizzata» e si
      rilancia (`analisiInCorso`, `scadenzaAnalisi` in diario). Il Firebase finto fa come il server (`finto.analisi.persa`,
      `finto.analisi.ritardo`); la prova copre risposta persa, pulsante spento, esito che arriva da solo e analisi morta.

- [x] **Diagnosi delle note, primo uso** (7/11 sera; stava nella sezione Diagnosi di CLAUDE.md fino al 14/11): la nota della
      compagna nel progetto condiviso, scritta prima dell'aggiornamento, era ancora privata (il suo telefono non aveva ancora
      aperto la versione nuova); allineata dal server con il consenso di Mattia (Diagnosi con `note` e `allinea`).

## 14 novembre

- [x] **Più AI e trascrizione a pezzi** (14/11, dopo un'analisi dell'app chiesta da Mattia; scelte sue: tutte le proposte tranne
      la banca che impara, che gli interessa meno; Gmail da spiegare meglio; più la trascrizione: «non vedo quello che sto
      trascrivendo via via» e «se blocco lo schermo la trascrizione non registra quello che ho detto»). Pubblicato il 14/11:
      1. **Trascrizione a pezzi** (`components/registratore.js`, `trascrivi` con `prima`): il testo arriva nel campo a ogni pausa
         mentre parli; audio e testo restano sul telefono (IndexedDB) finché la nota non è salvata; un pezzo che non arriva si
         riprova da solo; app o foglio chiusi → «Nota vocale da salvare» in cima al Diario. Causa probabile del problema: prima
         l'audio stava solo in memoria e andava a Gemini tutto insieme a Ferma: se la richiesta cadeva (telefono bloccato durante
         «Trascrivo…») o la pagina si chiudeva, si perdeva tutto; chiudendo il foglio la registrazione si buttava.
      2. **L'agente vede foto e PDF** (immagini della nota a Claude; PDF di Drive trascritti da Haiku in `drive_testi`) e **sa cosa
         c'è già** (task aperti con un codice, lista, eventi dei prossimi 21 giorni): niente doppioni, e proposte nuove
         `task_done` / `task_due`. Nota di sole foto ammessa.
      3. **Costi**: ogni chiamata a Claude e a Gemini scrive token e costo stimato in `consumi`; in fondo alla pagina Modelli AI il
         mese di Claude rispetto ai 100 $ del piano, per voce. Nuovo modello «Domande» (Sonnet) per Chiedi e la revisione.
      4. **Chiedi** (`modules/chiedi`, function `chiedi`): domande sui propri dati con strumenti di sola lettura e fonti toccabili.
      5. **Revisione della settimana** (domenica 18:47, categoria «settimana» nelle Notifiche, si apre in Chiedi).
      6. **Condivisione di immagini verso l'app** (share target in POST, `sw.js`) e **scorciatoie dell'icona** (Nota vocale, Lista,
         Scansiona, Chiedi).
      Le prove coprono: pezzi che arrivano mentre registri, risposta persa e riprovata, a capo dopo una pausa lunga, foglio chiuso
      e app ricaricata durante la registrazione (riga in cima, ripresa, salvataggio, archivio vuoto), Chiedi (ricerca visibile,
      risposta con fonti, seguito con risposta persa, fonte → nota, pagina), consumi nella pagina Modelli AI, scorciatoie, foto
      condivisa; `prova-chiedi.mjs` il motore sul server (privacy compresa). Non provato con le API vere (la sessione non ha le
      chiavi): **da verificare dopo il deploy** — una domanda in Chiedi (tempi, qualità delle fonti; il ripiego `fallbacks` è in
      beta e si toglie da solo se l'API lo rifiuta), una nota con uno scontrino fotografato, un task che la nota dice fatto, un PDF
      collegato a un progetto, la trascrizione a pezzi su una lezione vera (qualità ai confini dei pezzi) e **con lo schermo
      bloccato** (se Android ferma il microfono, l'app ora lo dice al ritorno: quanto manca), la prima revisione della domenica.
      Condivisione e scorciatoie arrivano quando Chrome aggiorna il WebAPK (vedi Icona: in carica, Wi-Fi, app chiusa).
      Gmail: proposto di trasformare le bozze dell'agente (oggi in `notes`, che nessuna pagina mostra) in bozze vere di Gmail e, più
      avanti, leggere bollette e ordini. Mattia (14/11): **niente lettura delle mail**, non riproporla. Le bozze in Gmail restano
      una possibilità non decisa (servirebbe il permesso Gmail e un nuovo collegamento a Google).

- [x] **Aggiornamento più agile** (14/11, Mattia: «non c'è modo di avere una modalità più agile di aggiornamento?»). Le pagine
      arrivano già alla riapertura dell'app, ma un'app rimasta aperta in background restava sulla versione vecchia (il service
      worker, che ricaricava, cambia di rado). Ora a ogni ritorno nell'app (al più ogni 10 s) si rilegge `version.js`, che il
      deploy riscrive col commit: se è cambiata la pagina si ricarica da sola; con un foglio o il menu aperti lo chiede soltanto.
      Resta fuori ciò che sta nell'«involucro» installato da Chrome (nome, icona, condivisione, scorciatoie dell'icona): lo
      aggiorna Chrome quando vuole; si forza con `chrome://webapks` → Update o reinstallando l'app (i dati sono sul server).

- [x] **Prove prima della pubblicazione** (14/11, richiesta di Mattia). Il deploy aspetta il job `prove` (`prove.yml`, chiamato
      da deploy.yml): le cinque prove delle functions, le regole di Firestore sull'emulatore (`prove/regole`, nuove: 34 casi —
      case separate, documenti privati, note e foto condivise modificabili da tutti e due senza cambiare `ownerUid`,
      `householdId` né, se non chi l'ha scritta, la visibilità; `off_account`, `consumi`, `domande` e le altre collezioni del
      server) e il flusso dell'app in Chromium, che ora esce con 1 quando si ferma. Se fallisce, le schermate sono nell'artifact
      «schermate» dell'esecuzione (7 giorni). Emergenza: Actions → Deploy Firebase → Run workflow con «Emergenza: pubblica
      senza prove». Un'esecuzione alla volta: un commit vecchio non si pubblica dopo uno nuovo. Il deploy ora dura ~8 minuti
      in più.

- [x] **Backup** (14/11, richiesta di Mattia): `backupSettimanale` ogni lunedì alle 3:17 esporta tutte le collezioni (nominate,
      fotografia coerente di un minuto prima) in `gs://macroapp-b9bd0-backup/AAAA-MM-GG-HHMM`; il deploy crea bucket (zona del
      database, niente accesso pubblico), regola dei 56 giorni e permessi, o lascia un avviso col passo da fare in console.
      Ripristino: flusso Ripristino (prova su un database temporaneo con i conteggi, o sui dati veri dopo aver salvato lo stato
      attuale; tutte o alcune collezioni; anche «com'era alle 21:00»). Diagnosi con `backup` (ultimo riuscito, oltre 8 giorni
      è un errore) e `backupora`. PITR valutato e non attivato (docs/ARCHITETTURA.md, Backup): decide Mattia.

- [x] **CLAUDE.md ristrutturata** (14/11, richiesta di Mattia: pesava 84 KB, per tre quarti storia dei lavori). La sezione
      «Stato» è passata intera qui, in ordine cronologico; la mappa dettagliata di `public/js` è in docs/MAPPA.md, con le righe
      dei file che mancavano (manuale, proposte, impostazioni, onboarding, auth, firebase, theme, sw.js); in CLAUDE.md una
      mappa breve e tre sezioni nuove: «Decisioni in vigore», «Da verificare», «Aperti». Nuova regola 7: le cronache si
      scrivono qui. CLAUDE.md è passata a ~22 KB.

- [x] **Backup, primo giro** (14/11, dopo il deploy del backup). Il deploy ha creato `gs://macroapp-b9bd0-backup` in
      europe-west1 (stessa zona del database) con la regola dei 56 giorni e i permessi sul bucket; non ha potuto dare
      `roles/datastore.importExportAdmin` sul progetto (`github-deploy` non può cambiare l'IAM del progetto: avviso nel deploy,
      come previsto). La Diagnosi con `backupora` ha lanciato la funzione: «backup non avviato (HTTP 403): The caller does not
      have permission», cioè la catena Scheduler → funzione → errore nella Diagnosi funziona e manca solo il ruolo, da dare in
      console (docs/ARCHITETTURA.md, Backup). La Diagnosi ora si ferma appena la funzione scrive un errore, invece di aspettare
      9 minuti, e dice il passo da fare. Mattia ha scelto di attivare anche il PITR (7 giorni, pochi centesimi al mese): lo fa
      il deploy.

- [x] **Chiedi che agisce** (14/11, richiesta di Mattia: oggi Chiedi aveva solo strumenti di sola lettura). Nuovo strumento
      `proponi` in `functions/src/chiedi.js`: Claude propone un'azione per volta (task nuovo, task fatto, scadenza nuova,
      lista, spesa, voce del manuale, evento nuovo, modifica o spostamento di un evento che c'è). Il server controlla tutto
      prima di tenerla e rimanda l'errore al modello: task ed eventi da cambiare solo tra quelli che gli strumenti hanno
      appena mostrato (dal codice, tradotto in id dal server), eventi solo nei calendari in cui l'app scrive e non inviti,
      progetti solo tra quelli visibili, lista/spesa/evento solo con una casa; al più 8, senza doppioni. Le proposte vanno in
      `proposals` con `source: "chiedi"`, `domandaId`, `turno`, sempre private come la domanda (la cosa creata ha la sua
      visibilità in `payload.visibilita`). Nell'app compaiono sotto la risposta del loro turno con `renderAzione` («Da
      confermare») e si applicano con `APPLICA`, come quelle del Diario; nuovo tipo `event_update`, applicato rileggendo
      l'evento da Google e tenendo la durata (`leggiEvento` + `aggiornaEvento`). La revisione della settimana resta senza
      azioni. Il prompt dice di proporre solo ciò che è chiesto e di non dire mai «fatto». Prove: `prova-chiedi.mjs` (task e
      eventi visibili e modificabili, codici inventati, calendario in sola lettura, invito, senza casa, limite, doppioni,
      giro con un Claude finto che propone anche una cosa sbagliata, revisione senza strumento, proposte scritte private col
      turno e quelle in attesa di un turno rifatto sostituite) e `prova.py` (passo «chiedi che agisce»: due azioni sotto la
      risposta, «2 azioni da confermare» nella pagina, conferma del task che compare nei Task, conferma dello spostamento
      della cena con le sue due ore su Google Calendar finto, luogo e descrizione intatti). Trovato per strada: aprendo una
      persona già in rubrica senza Google collegato il foglio mostrava «null» (`replaceChildren(null)`), corretto.

- [x] **Ricerca nel Diario e note di una persona** (14/11, richiesta di Mattia; scelte sue tra tre schermate: A, lente in
      testata, scartati B campo fisso in cima e C pillola «Cerca» tra i filtri; il tocco sulla persona nel foglio di lettura
      filtra il Diario invece di aprire la rubrica). La lente accanto al «?» apre il campo in cima con la tastiera (stato e
      prossimi giorni spariscono, × torna com'era); ricerca locale e istantanea, senza AI e senza accenti né maiuscole, su
      titolo, testo, riepilogo, persone e temi di tutte le note che vedi (non solo le ultime 100), combinabile con la pillola
      del progetto; righe del Diario con le parole evidenziate e, se la parola è avanti nel testo, l'estratto intorno.
      Persona: pillola col nome prima di quelle dei progetti (× per toglierla), sotto «N note con … · scheda in rubrica»;
      ci si arriva toccando la persona nel foglio di lettura (anche dalla pagina del progetto) o da «Note con …» in cima alla
      sua voce in rubrica, con quante note e l'ultima. Una nota è «di» una persona se è tra le sue persone (stessa voce,
      stesso contatto Google o stesso nome) o se nome e cognome sono nel testo (un nome solo no: «Bruno del bar»).
      Regola del vuoto: finché tutte le note non sono arrivate si filtrano quelle in memoria e il conteggio non compare;
      «Nessuna nota per «…»» è una riga, non la pagina vuota. Prova: passo «ricerca nel diario» e «note di una persona» in
      prova.py (nota d'agosto oltre le ultime 100, accenti e maiuscole, estratto, progetto, nessun risultato, persona dal
      foglio di lettura, scheda in rubrica col conteggio, «Note con …» da un'altra pagina).

- [x] **Nota vocale: di nuovo una trascrizione sola alla fine** (14/11 sera, Mattia, dopo averla provata: «la trascrizione a
      pezzetti ci mette molto di più della trascrizione che ci metteva prima… riportarlo a come era in precedenza, a costo
      di non vedere quello che scrivo»). Scelta sua tra due: come prima **con** la rete di sicurezza del 14/11 (scartato il
      ripristino tale e quale del 27/10, che perdeva la registrazione se la richiesta cadeva). Registra → Ferma →
      «Trascrivo…» → il testo intero nel campo: niente più tagli nelle pause né testo mentre si parla; ogni registrazione è
      un pezzo solo, mandato intero a `trascrivi` (funzione a 300 s, Gemini a 270 s, app a 310 s, registrazioni fino a 30
      minuti). Restano: l'audio sul telefono finché la nota non è salvata, il ritentativo da solo se la risposta si perde,
      «Nota vocale da salvare» in cima al Diario, l'avviso se il telefono smette di dare audio. Una seconda registrazione
      nello stesso foglio va a capo e porta la fine del testo di prima. Prova: «nota vocale, una trascrizione alla fine» (12
      secondi con due pause: niente testo né richieste prima di Ferma, una richiesta sola con tutto l'audio, risposta persa
      riprovata, seconda registrazione a capo).

## 22 novembre

Piano «cartella Drive per progetto e connettore MCP» (`docs/PIANO-DRIVE-MCP.md`, decisioni di Mattia del 21/11), eseguito di
fila su sua richiesta, un passo per commit.

- [x] **Passo 1: cartella su Drive per ogni progetto.** Nuovo scope `drive.file` (i file creati dall'app; resta
      `drive.readonly`), nuova spunta «Cartelle dei progetti» nella pagina Google: chi ha collegato prima va ricollegato.
      Function `cartella` (`src/google/cartelle.js`): crea `D&D/<progetto>` nel Drive del proprietario del progetto, con il
      suo permesso anche quando la chiede l'altra persona; progetto condiviso → cartella condivisa con l'email Google
      dell'altra (modifica, senza mail), privato → condivisione tolta; nome allineato al progetto. Si crea da sola alla
      creazione del progetto (anche da una proposta), o con un tocco su «Drive»: in testata nella pagina del progetto e,
      siccome solo i progetti con istruzioni hanno la pagina, anche accanto a «Modifica progetto» nei Task. Cambiando
      visibilità o nome l'app chiede di allinearla; `giroAvvisi` riallinea quelle rimaste indietro. `projects.cartella` la
      scrive solo il server (regola nuova e due casi in prova-regole). Prove: `prova-drive.mjs` (nuova, con Firestore e
      Drive finti riusabili in `strumenti/finti.mjs`: radice una volta sola, niente doppioni, permesso del proprietario,
      condivisione e revoca, rinomina, giro, chi non vede il progetto, spunta mancante, cartella nel cestino, creazione già
      in corso) e prova.py (cartella chiesta alla creazione di Tennis, link in testata, Circolo creato prima del
      collegamento: rifiuto e poi tocco che la crea, allineamento quando Circolo diventa condiviso, riga nella pagina
      Google). Da fare a mano: scope nella schermata di consenso, ricollegare Google (vedi «Da verificare» in CLAUDE.md).

- [x] **Passo 2: app → Drive.** Nella cartella del progetto, sottocartella «Copia dall'app»: Documento Google «Sintesi e
      da fare» e uno per mese con le note, scritti in HTML e convertiti da Google, riscritti solo se il contenuto cambia;
      sottocartella «Foto» con le foto delle note. Si aggiorna pochi secondi dopo ogni modifica: `core/db.js` avvisa delle
      scritture, `core/cartelle.js` segna `projects.copiaRichiesta` e chiama `cartella` → `copia` (4 s dopo l'ultima, o
      uscendo dall'app); l'analisi di una nota segna anche lei la richiesta e `giroAvvisi` recupera quelle rimaste
      indietro. Una copia alla volta per progetto (la seconda richiesta fa ricominciare quella in corso). Privacy: copia di un
      progetto condiviso solo con le cose condivise. Niente cicli: dopo ogni scrittura il testo esportato e `modifiedTime`
      vanno in `drive_file` (versione precedente per il passo 3); un documento della copia cambiato a mano su Drive non si
      sovrascrive finché la modifica non è stata letta. «Apri come documento» dal foglio di lettura di una nota di un
      progetto e sotto la sintesi: Documento Google nella cartella, creato una volta e poi riaperto; la finestra si apre al
      tocco e riceve il documento (toast con «Apri» se non si può). Collezioni nuove `drive_cartelle`, `drive_file` (solo
      server, regole e casi). Prove: prova-drive.mjs (copia con tre documenti e due foto, niente note private né di
      un'altra casa, niente riscritture inutili, documento cambiato a mano tenuto, toccato senza cambiarlo riscritto, foto
      tolta nel cestino, copia già in corso, giro, documento di una nota e della sintesi, nota privata rifiutata, HTML) e
      prova.py (copia chiesta dopo la nota di Tennis, «Apri come documento» della sintesi e della nota con la finestra che
      riceve il documento).

- [x] **Passo 3: Drive → app.** In `giroAvvisi` (ogni 5 minuti; ora fino a 300 s e con la chiave di Claude), per ogni
      progetto con la cartella: elenco dei file con `modifiedTime` (cartella, «Copia dall'app», documenti collegati), nessun
      token. Un file nuovo o cambiato e fermo da 30 minuti si legge una volta: l'agente riceve solo le differenze con la
      versione precedente (`drive_file.testo`; un file nuovo tutto, un documento collegato visto la prima volta fa solo da
      punto di partenza) e propone nota «Avanzamento da Drive», sintesi, task nuovi, task fatti (`src/google/novita.js`,
      output strutturato, Haiku per le differenze piccole, voce `drive` nei consumi). Proposte `source: "drive"` con
      `projectId` e il file, con la visibilità del progetto, senza doppioni; in cima alla pagina del progetto («Da
      confermare») e in Proposte; tipo nuovo `journal_entry` (la nota entra nel suo giorno, già letta). Le scritture
      dell'app non tornano (stesso `modifiedTime`); una correzione a mano della copia torna come proposta e poi la copia
      si riscrive. Chiedi: strumenti `documenti` e `leggi_documento` (`src/google/documenti.js`), con il permesso del
      proprietario del progetto o di chi chiede; la fonte apre il file. Prove: prova-drive.mjs (differenze, 30 minuti,
      file nuovo intero, copia corretta a mano, una riga aggiunta → solo quella, la riscrittura dell'app non torna,
      collegato come punto di partenza, permesso mancante, tre tentativi, doppioni, Chiedi) e prova.py (proposte da Drive
      in cima a Tennis, nota confermata nel suo giorno, task scartato).

- [x] **Passo 4: connettore MCP per claude.ai.** Requisiti di claude.ai controllati il 22/11 sulle pagine di Anthropic
      (Streamable HTTP; registrazione automatica del client, sia dinamica sia con documento di metadati; callback
      `https://claude.ai/api/mcp/auth_callback`; scoperta dai metadati con il 401; PKCE; chiamate dal cloud di Anthropic,
      anche dal telefono). Function HTTP `mcp` dietro Hosting sull'origine dell'app (`/mcp`, `/oauth/*`, `/.well-known/*`),
      server di autorizzazione con il login di Firebase e pagina «Collegare Claude» (`/collega-claude`), token di un'ora e
      di rinnovo di 60 giorni ruotati, solo hash nel database (`mcp_clienti`, `mcp_codici`, `mcp_token`, regole chiuse).
      Strumenti di Chiedi più `proponi` con il tipo «nota» (per importare le lezioni di tennis dalle chat del progetto
      Claude: una proposta per lezione, col suo giorno), codici stabili tra una chiamata e l'altra, proposte `source:
      "mcp"` private, con `projectId`. Prove: prova-mcp.mjs (metadati, 401, registrazione con ritorni sbagliati,
      consenso con ID token falso, PKCE, codice una volta, token, rinnovo con rotazione, scadenza, CIMD, initialize,
      strumenti e annotazioni, privacy, codici stabili, proposte e niente scritture nei moduli), regole (tre collezioni),
      prova.py (pagina di consenso: Consenti, Annulla, richiesta non valida). Istruzioni per aggiungerlo: README,
      «Connettore per la chat di claude.ai».

## 29 novembre

- **Cucina.** Richiesta di Mattia: una sezione per le ricette, da definire in chat (ne ha già nel progetto «cucina» di
  Claude) e da mandare all'app col connettore, con «le stesse funzioni di adattamento e quantità» della ricetta nativa
  della chat. Collezione nuova `recipes` (regole come le altre cose della casa, due indici, un caso in prova-regole),
  pagina Cucina dal menu → Casa (si può mettere in barra). I conti stanno in `core/ricette.js`, senza interfaccia: un
  fattore solo moltiplica tutte le dosi, e nasce dalle porzioni (− e +) o da una dose scritta a mano toccandola («ho
  300 g di farina»: il resto e le porzioni seguono); le dosi adattate si arrotondano a misure da cucina e cambiano unità
  (1200 g → 1,2 kg, cucchiai a quarti e terzi) e compaiono anche dentro i passi, dove un ingrediente è un riferimento
  («{id}» nel documento, «{nome}» quando si scrive). Un passo con un tempo ha il conto alla rovescia (resta acceso a foglio
  chiuso; alla fine toast, vibrazione, notifica se attive su quel telefono); lo schermo resta acceso finché la ricetta è
  aperta; «In lista» mette gli ingredienti nella lista della spesa con la dose adattata nel dettaglio. L'adattamento scelto
  resta sul telefono, ricetta per ricetta, non nel documento (l'altra persona può cucinare per un altro numero).
  Scrittura a mano: ingredienti uno per riga, passi uno per riga, il tempo letto dal testo del passo.
  Connettore: strumento di lettura `ricette` (anche in Chiedi, con la fonte che apre la ricetta) e `proponi` di tipo
  «ricetta» con ingredienti e passi strutturati; proposta `recipe`, da confermare come tutto ciò che viene dall'AI (regola
  5), con ingredienti e passi leggibili prima della conferma; della casa salvo che la chat dica di no; una ricetta con lo
  stesso nome non si ripropone. Scelte fatte senza chiedere, da rivedere se non vanno: ricette condivise di base; niente
  categorie né foto per ora; in basso a destra nel foglio di lettura «Modifica» (come le note) e «In lista» a sinistra.
  Non proposti menu settimanale e dispensa (scartati il 27/10). Prove: prova-mcp.mjs (lettura, privacy, proposta,
  doppione, campi mancanti, `componi` sulla proposta), prova.py (ricetta scritta a mano, porzioni, dose a mano, lista,
  conto alla rovescia, modifica che tiene gli id, proposta dalla chat confermata). Le regole sull'emulatore non si sono
  potute provare in sessione (download dell'emulatore bloccato): girano nel flusso delle prove.

## 1 dicembre

- **Congedi** (richiesta di Mattia, dalla chat del progetto «Congedo»): il piano dei congedi per la nascita, fatto prima
  come pagina in chat (regole lette sulle schede INPS, manovra 2027 ancora in discussione), entra nell'app come modulo
  `congedo` (menu → Casa, o in barra). Mattia ha chiesto le schede in alto per scegliere a chi ci si riferisce, invece
  della barra in basso della paginetta: tre pillole come nella pagina Progetto, Insieme e le due persone. Scelte di
  Mattia: **regole nel codice, dati in Firestore** (il repository è pubblico, regola 6: data della nascita, chi è
  dipendente, integrazione dell'azienda, reddito e spunte stanno in `leave_plans`, un documento per casa); consegna su un
  ramo con pull request, non su `main`. Scelte fatte senza chiedere, da rivedere se non vanno: scadenze come righe dei
  task con la spunta della casa (le vedete in due), le fatte in fondo; «Cosa spetta» in fogli di sola lettura; il + solo
  finché il piano non c'è (poi non c'è niente da aggiungere: i dati si correggono da «Dati del piano»); niente scadenze
  scritte a mano (le «scadenze» come modulo sono tra le idee scartate il 27/10); niente proposte dall'AI né connettore;
  stime in euro solo se il reddito è scritto. Il caso coperto è uno solo (padre dipendente del privato, madre in Gestione
  separata): altre combinazioni non ci sono. Le regole portano la data in cui sono state lette: soglie 2026 e manovra
  2027 vanno rilette a gennaio. Prove: prova.py (piano dal +, data obbligatoria, pillole, scadenze in ordine e per
  persona, spunta nel documento, percentuali con l'integrazione, stima dal reddito, data corretta senza perdere le
  spunte, fonti), prova-regole.mjs (un caso). Le regole sull'emulatore non si sono potute provare in sessione (download
  dell'emulatore bloccato): girano nel flusso delle prove.
- **Congedi a chi guarda** (stesso giorno, richiesta di Mattia: «il modulo deve essere impersonale», con il «tu» a chi lo
  visualizza, chiunque dei due sia): i testi dei fogli non dicono più padre e madre, ma parlano in seconda persona a chi
  legge e chiamano l'altra persona col nome della casa (`persona` in core/congedo.js; nessun nome nel codice). Pillole
  nell'ordine Insieme · Tu · l'altra per chiunque guardi; nel foglio dei dati le etichette di integrazione e reddito
  dicono di chi sono. Prove: prova.py controlla i testi dai due punti di vista (seconda e terza persona, niente «padre» né
  «madre» rimasti); la vista dell'altra persona sulla pagina vera si verifica dal telefono (la casa delle prove ha un
  membro solo).
- **Veste «Quaderno»** (1/12, richiesta di Mattia: una ristrutturazione grafica «senza stravolgerla», via «tutti quei
  pallini ovali tondi che fanno troppo stile Claude», font e visualizzazioni migliori; lui usa il tema scuro). Prima
  un giro di idee su una tela di design (privata, di Mattia: https://claude.ai/artifact/377m5fwEzhhuhuNCvJfvfY): cinque
  famiglie in scuro, ciascuna su Diario, Task e Spese con gli stessi dati (A Quaderno, editoriale; B Strumento,
  tecnica; C Tessere, a blocchi; D Tabellone, sportiva; E Filo, linea del tempo), coi pezzi numerati per comporle.
  Mattia: «Mi piace la A in generale»; poi, sul secondo giro (Lista, foglio della spesa, nota, progetto, Congedi, menu),
  tre sì: riga di contesto sotto il titolo **ma non in Congedi**, scelte dentro una frase nel foglio della spesa,
  «Accetta · Scarta» a parole nelle proposte. Nel codice:
  - caratteri: Newsreader (titoli, note, numeri dei giorni, importi grandi) e Hanken Grotesk (interfaccia) al posto di
    Instrument Serif e Sans; tavolozza scura appena più calda (`--carta` #141311), testata senza fascia;
  - niente pillole né tondi: `.pillola` è una parola (scelta = piena e sottolineata; in cima alla pagina
    `.segmenti--schede` col filetto sotto), `.tondo` e `.pallino` sono icone senza cerchio, `.spunta` un quadrato
    sottile dentro 44 px, il + e i pulsanti hanno angoli da 4 px, le etichette dei temi sono parole, i pallini dei
    progetti e dell'indice dei prodotti sono spariti o diventati quadratini, l'avviso in basso è rettangolare e sta a
    sinistra del +; le classi hanno ancora i nomi vecchi (pillola, tondo, pallino), per non toccare tutti i moduli;
  - sezioni col nome in corsivo (`.fascia`, reparti della Lista, gruppi del menu) invece delle maiuscolette col filetto;
  - titolo grande in cima alla vista (`div.intestazione`, la mette app.js prima del montaggio e anche nella pagina a
    lato dello scorrimento, così titolo e contenuto scorrono insieme); in alto resta una barra stretta con menu e azioni,
    dove compare il titolo piccolo quando quello grande è passato sotto (IntersectionObserver, solo opacità);
  - riga di contesto (`contesto()` in ui.js, numeri in lettere fino a dodici con `quanti`): Diario (giorno e proposte
    da guardare), Task (in ritardo e per oggi), Spese (mese e uscite della banca da guardare), Lista (cose da comprare),
    Progetto (note e cose da fare, nella sua riga coi comandi, ora icone);
  - foglio della spesa: descrizione e importo con l'etichetta, importo in serif con l'euro accanto, la frase «Pagato da
    te, diviso in parti uguali.» con le due parole che si toccano (chi ha pagato, come si divide: prima una pillola sola
    girava tra i quattro modi), giorno e ripetizione in righe etichetta e valore; nelle Spese il giorno a sinistra come
    nelle altre sezioni (`colonnaGiorno`, non più mese sopra e giorno sotto) e le azioni sotto il saldo a parole;
  - proposte (`.azione`): rientrate con un filetto, senza fondo colorato né icona del tipo; «Accetta» e «Scarta» a
    destra del testo, e a capo sotto quando il testo resterebbe più stretto di 150 px (nel Diario, col giorno accanto).
  Scelte fatte senza chiedere, da rivedere se non vanno: sulla pagina del progetto Diario, Drive e modifica restano
  nella riga sotto il titolo, come icone (nel disegno stavano nella barra in alto); negli altri fogli le scelte sono
  parole in riga, non frasi; le tessere della Lista tengono i colori di prima; il tema chiaro segue la stessa
  struttura con la sua tavolozza, senza un giro di disegno suo. Prove: prova.py aggiornata dove cambiano i comandi (la
  frase del foglio della spesa, `button.sì` / `button.no`, la scelta del progetto sottolineata e non più piena), font
  locali delle prove passati a Newsreader e Hanken Grotesk (`prove/package.json`, `costruisci.py`).
- **Congedi dalla chat** (sera, Mattia: «la sezione è vuota, devi mettere le informazioni del piano»): il piano non
  c'era perché va creato col + e i dati non erano entrati nell'app. Per non metterli nel codice (repository pubblico) né
  scriverli senza conferma (regola 5), il connettore ha un tipo nuovo di `proponi`, «congedo» (nascita, chi è dipendente
  rispetto a chi scrive, integrazione, reddito facoltativo; `conCongedo` in strumentiDi, solo per il connettore), che
  diventa una proposta `leave_plan`; confermata crea il piano della casa o, se c'è già, ne corregge i dati lasciando le
  spunte (`APPLICA.leave_plan` in components/proposals.js). Prove: prova-mcp.mjs (schema, errori, payload, niente scritto
  senza conferma), prova.py (proposta che corregge il piano, spunte rimaste, un piano solo).
- **Congedi come la pagina della chat** (sera, Mattia: «l'artifact è molto più figo, e ci volevo i link alle pagine dei
  servizi»): la sezione prende dalla pagina fatta in chat le parti che servivano, nella veste «Quaderno» (niente tondi,
  scelte a parole, serif per i numeri). In cima «Adesso» (scadenze in ritardo o entro 45 giorni), poi «Il primo anno»
  su una linea (maternità, finestra della paternità, riposi, parentale e nido come ipotesi a tratti; nascita e oggi; le
  barre di chi guarda d'accento), «Quanto entra» con la percentuale pagata a destra (in Insieme per tutti e due, sotto il
  nome), «Più avanti» e «Fatte». Le pagine dei servizi stanno in `PAGINE` (core/congedo.js): sotto ogni scadenza aperta
  «Apri la scheda INPS» o «Apri la pagina», in fondo a ogni foglio «Dove si chiede». Link controllati il 1/12 sulle
  pagine INPS; quello del bonus nido è la notizia INPS dell'apertura 2026 (la scheda non si è potuta aprire). Scelte senza
  chiedere: niente calcolatore del reddito nella pagina (la stima viene dal reddito nei dati del piano); nessuna riga di
  contesto sotto il titolo (decisione in vigore). Prove: prova.py (periodi della linea per vista, valori a destra, link
  della scadenza e del foglio, 15 fonti) e due schermate in scuro (`32c`, `32d`).

## 14 dicembre

- **Partite (tennis)** (richiesta di Mattia, dettata: organizzare le partite con gente del suo livello gli pesa — scrivere
  a ognuno, guardare se ci sono campi — e vorrebbe «una sorta di agente»: dico che voglio giocare, mi cerca i campi, mi
  prepara i messaggi, «se possibile» me li manda su WhatsApp). Prima un giro di ipotesi, poi «procedi». Due limiti detti
  subito: **WhatsApp non lascia mandare da soli** dal proprio numero (API Business = altro numero e messaggi approvati;
  librerie non ufficiali = rischio di blocco), quindi un tocco per persona con il testo già scritto (`wa.me`); **i campi**
  stanno su Wansport, il sito del circolo, senza API e visibili solo dopo l'accesso.
  Fatta la sezione `tennis`, che nel menu e nel titolo si chiama **«Partite»**: «Tennis» è già il progetto delle lezioni
  (alla prima prova il menu apriva quello). Schede «Agenda» e «Giocatori». Giocatori con nome, telefono, livello e note
  (scrivendo il nome arrivano i contatti che hanno un numero). **«Voglio giocare»** (il +): i prossimi sette giorni con
  le ore delle abitudini (di base feriali 18–20, sabato e domenica 9–11; si cambiano in «Quando gioco di solito», con il
  posto e il sito dei campi: `users.tennis`), barrate quelle già prese da un impegno di Google Calendar; «la settimana
  dopo»; un orario a mano; durata; le persone, in cima chi non senti da più tempo; il messaggio, che si scrive da solo
  dagli orari («Ciao {nome}! Ti va di giocare giovedì 17 alle 19 o sabato 19 alle 10? …») finché non lo correggi. Nel
  messaggio sempre il giorno, mai «domani»: può partire il giorno dopo. **Foglio della partita**: il pulsante in basso a
  destra è la prossima cosa da fare — «Scrivi a Luca» apre WhatsApp sulla sua chat e il foglio resta lì per «Scrivi a
  Marco» —; le risposte a parole, «Sì · No · Riscrivi»; al sì (con più orari chiede quale) la partita è fissata, va nel
  calendario personale («Tennis con Luca»), e il pulsante diventa «Conferma a Luca», poi «Avvisa Marco» per chi aspettava
  ancora («ho già trovato»), poi «Fatto». «Campo prenotato» con la spunta e il link al sito; «Riapri»; «A tutti insieme»
  (lo stesso testo senza nome, a più chat scelte in WhatsApp). Tutto privato di chi lo scrive (`tennis_players`,
  `tennis_matches`: regole, indici, casi in prova-regole.mjs). Scelte fatte senza chiedere, da rivedere se non vanno: solo
  singolo (una partita si fissa con una persona); l'app non sa se il messaggio è davvero partito (segna «in attesa» al
  tocco); l'evento va nel calendario personale, non in quello della casa; niente AI in questa parte (i testi sono
  composti dalle regole, non costano e non sbagliano orario).
  **Campi**: la sessione non raggiungeva il sito (rete), Mattia ha approvato un ambiente «macroapp» che lo consente.
  Visto da fuori: sito Joomla, modulo `user.login` con gettone, tutto il resto dietro l'accesso; gli script pubblici non
  dicono come si chiedono le disponibilità. Mattia ha offerto il suo accesso: in chat le password non si chiedono, e la
  lettura dalla sessione non serve all'app, quindi `functions/src/tennis/wansport.js` (accesso come il browser, provato
  sul sito vero con credenziali finte: «credenziali»; `prova-wansport.mjs` con un sito finto) e l'**esploratore**
  (`functions/strumenti/wansport-esplora.mjs`, flusso «Wansport»): con l'account nei secret di GitHub entra, apre le
  pagine, legge gli script di dentro e scrive nelle annotazioni la sola struttura, coi testi mascherati (repository e
  annotazioni sono pubblici; il nome del circolo non sta nel codice: è nel secret `WANSPORT_SITO`). Resta da fare, dopo i
  secret: lettura dei campi liberi, ore col campo libero in «Voglio giocare», avviso quando se ne libera uno; poi la
  paginetta per rispondere all'invito. Prove: prova.py (step «tennis»: frasi e messaggi a date fisse, giocatori, foglio
  senza tastiera, orari, orario a mano, WhatsApp aperto per ciascuno, risposte, partita fissata, conferma, campo,
  abitudini, riapri, elimina; schermate 33* in scuro).

## 15 dicembre

- **Partite, dopo la prima prova di Mattia dal telefono** (pubblicata il 14 sera su sua richiesta). Le sue parole: la
  scelta di giorno e ora «non è assolutamente intuitiva… un sacco di numeri e non capisco quali sono le date, quali
  sono le ore»; chiede **due alternative**. Fatte tutte e due nell'app, da provare col dito (parole in cima a «Quando»,
  ricordate in `macroapp.tennis.vista`), finché non ne sceglie una — l'altra poi si toglie: **«Un giorno alla volta»**
  (striscia dei sette giorni col nome sopra il numero, e sotto «Giovedì 17 dicembre: a che ora?» con le sole ore di quel
  giorno) e **«Tutto in elenco»** (ogni giorno col nome per intero come sezione, una riga «alle 19:00» per ora con la
  spunta quadrata). In tutti e due le ore si scrivono sempre «19:00», mai «19»; «altre ore» apre quelle fuori dalle
  abitudini; sotto, «Hai scelto» elenca gli orari presi (un tocco li toglie); giorno e ora a mano dietro «Un altro giorno,
  o un'ora precisa». **Disponibilità giorno per giorno** («il venerdì non posso»): `users.tennis.giorni`, una riga per
  giorno in «Quando gioco di solito», «Non gioco», «Uguale da lunedì a venerdì» (le vecchie `feriali` / `festivi` si
  leggono finché non si risalva). **Risposte**: «Sì · No · Riscrivi» non si capivano e un sì toccato per sbaglio non si
  poteva togliere: ora la riga dice a che punto è («messaggio mandato: cosa ha risposto?») e le azioni sono frasi («Ha
  detto sì», «Ha detto no», «Scrivi ancora», «Manda la conferma», «Avvisa che hai trovato»); **«Cambia risposta»**
  riporta in attesa (dal sì: riapre la partita e toglie l'evento), «annulla» quando chiede quale orario. **Messaggi
  modificabili**: «I miei messaggi» nella pagina — più inviti, uno a caso ogni volta («Un altro testo» in «Voglio
  giocare»), conferma, «ho già trovato», coi pezzi tra graffe —, e conferma e avviso si riscrivono anche nel foglio della
  partita fissata, solo per quella. **Soprannome** («Come lo chiami») nel giocatore: va al posto del nome nei messaggi e
  sui pulsanti. Scoperto dalle prove: riscrivendo un testo e toccando subito un'azione il foglio si ridisegnava sotto il
  dito (il tocco si perdeva): i testi ora si salvano senza ridisegnare e i collegamenti a WhatsApp si rifanno al tocco.
- **Partite, secondo giro lo stesso giorno.** Mattia tiene **«Un giorno alla volta»**: «Tutto in elenco» tolto dal
  codice. Le abitudini giorno per giorno gli vanno bene. Chiede icone e parole più corte per le risposte: «Disponibile»
  con la spunta, «No» con la ×, il fumetto su ciò che apre WhatsApp, le frecce su «Cambia risposta». Trova il flusso
  «un po' pesante» (scegli il giorno, scegli a chi…): alleggerito senza togliere la sua conferma — le persone
  dell'ultima partita cercata sono già scelte; la durata è una riga («Per un'ora · cambia»); il pulsante in basso di
  «Voglio giocare» non è più «Prepara» ma **«Scrivi a Lu»**: apre subito WhatsApp per la prima persona e lascia il
  foglio della partita per le altre; dal foglio di un giocatore «Invita» apre «Voglio giocare» con lui già scelto. Il
  vero alleggerimento resta la lettura dei campi (proporre da soli le ore libere). Chiede anche se si potrà **prenotare
  il campo** dall'app: da capire dopo l'esplorazione del sito; per ora, parole sue, «non provare a prenotare».
- **Partite, i campi del circolo letti da soli (15/12 sera).** Mattia ha messo i tre secret: l'accesso al sito
  funziona al primo colpo. Sette giri dell'esploratore (sola struttura nelle annotazioni; scoperto che GitHub taglia
  ogni annotazione a 4096 byte, quindi pezzi da 3600 e i comandi in cima; aggiunti `cerca` nel codice del sito, `dentro`,
  `riassunto` delle chiavi e `liberi`) per arrivare al comando della griglia, `prenotazioni.getPannelloPrenotazioni`
  con `filtroData`: cinque campi, ognuno con la sua griglia (ore tonde, quarti, mezze), i blocchi e le prenotazioni.
  Le ore libere sono ciò che resta: provato sui dati veri (domani, dopodomani a un'ora e mezza, tra sei giorni; tra
  venti il sito non dà niente). Costruito: function `campi` con l'account in `tennis_account` (solo server), riga
  «Il circolo» per collegarlo dall'app e dire quali campi contano (c'è un campo che è sempre libero e uno all'aperto:
  senza esclusione ogni ora risulterebbe «libera»), e in «Voglio giocare» sotto ogni ora «libero», «dalle 19:15» o
  «pieno». Solo letture: prenotare resta fuori finché non lo chiede lui. Resta l'avviso quando si libera un campo.
- **Connettore: letture di tutta l'app e scritture dirette (15/12 notte).** Mattia: Chiedi resta, ma il connettore va
  potenziato, «vorrei fargli poter fare qualsiasi cosa». Tre strade proposte per le scritture (tutto proposta; scrittura
  diretta dalla chat; misto): sceglie la **2, scrittura diretta**, perché in chat claude.ai chiede già il permesso a ogni
  strumento che scrive. Chiede letture «complete di tutta l'app» e si domanda se dovrà aggiornarlo ogni volta; vuole anche
  un assistente dentro l'app che faccia cose, sui crediti API, da sviluppare in parallelo. Fatto (passi 1 e 2 del piano):
  dieci strumenti di lettura nuovi (`src/letture.js`: ricorrenti, congedi, partite, campi liberi, scansioni, banca,
  proposte, revisioni, bozze, profilo), saldo e pareggi nelle spese, codici nella lista — anche per Chiedi; il motore di
  scrittura (`src/azioni.js`) con sette strumenti `scrivi_…`, il registro `mcp_registro` e `annulla`; `proponi` del
  connettore ridotto a eventi, note nuove, ricette, congedi. Per «dovrò aggiornarlo»: la tabella `COPERTURA` e la prova
  che si ferma se una collezione delle regole non è coperta; lato Claude, dopo un deploy che cambia gli strumenti il
  connettore va spento e riacceso. Scelte fatte lavorando: le note nuove restano proposta (l'analisi parte dalla conferma
  nell'app; dal server durerebbe più dei 60 s di Hosting); una nota con foto non si elimina dalla chat; i progetti si
  archiviano, non si eliminano; nessuna voce nuova in rubrica dalle persone di un task. Restano: calendario diretto
  (passo 4), Partite e proposte da accettare in chat (5), ricette e congedi diretti, l'assistente dentro l'app sullo
  stesso motore (da decidere con Mattia se scrive subito con «Annulla» o con la conferma sotto la risposta).

## 16 dicembre

- **Partite: quadro dei campi liberi, ora vera, veste «Tessere».** Mattia ha collegato il circolo dal telefono: «molto
  bello, legge bene le ore». Tre richieste. (1) Scelte le 20, il campo c'era dalle 20:30 ma «Hai scelto» diceva «alle
  20»: ora l'ora scelta diventa l'inizio vero del campo, anche nel messaggio e nella partita (un'ora scritta a mano resta
  com'è). (2) In apertura di Partite un quadro con la prossima disponibilità nelle ore in cui gioca di solito:
  «Prossimo campo libero» grande, poi i cinque successivi; un tocco apre «Voglio giocare» con quell'ora già scelta
  (`prossimiCampi` in core/tennis.js; le ore con un impegno in calendario non contano). (3) Il design: «tutto un po'
  troppo nero, le intestazioni non sono chiare, non capisco cosa posso cliccare», e l'app in generale «troppo
  minimale». Tre vesti a confronto sulle stesse due schermate (A com'è, B Tessere, C Tabellone col giallo): ha scelto
  **Tessere**, applicata a Partite e ai suoi fogli (classe `veste-tessere`, segno `.tessere-segno` nei fogli; scoperto
  che `.tessere` era già la griglia della Lista). Il resto dell'app resta com'è finché non vede le altre sezioni.
- **Tessere su tutta l'app.** Visti Diario, Task e Spese affiancati com'erano e in Tessere, Mattia: «applica Tessere a
  tutta l'app». Il blocco in fondo a base.css non ha più il prefisso di Partite (via la classe `veste-tessere` e il segno
  nei fogli): righe, note del Diario ed eventi sono blocchi su `--tessera` (in scuro e nei fogli `--foglio-2`, in pagina
  sul chiaro il bianco del foglio, dove `--foglio-2` non si vedeva); fasce, reparti della Lista, gruppi del menu e
  sezioni della scheda del prodotto sono la stessa etichetta in maiuscolo color accento; i titoli dei blocchi
  (Notifiche, Modelli, Banca) hanno il colore ma non le maiuscole, perché a volte sono una frase o un indirizzo; i
  filtri in cima alle pagine sono tessere, quella presa piena (del colore del progetto nei filtri per progetto); il
  saldo delle Spese è un blocco verde, o color frutto se devi, con sotto tre tessere; il numero del giorno è color
  accento; un task senza giorno non tiene vuota la colonna. Nelle prove: i testi delle etichette si leggono con
  `text_content` (in pagina sono maiuscoli per CSS), il filtro del progetto preso si riconosce dal fondo.
- **Partite: WhatsApp o Telegram per persona, giorni disponibili, tessere dei campi, via la durata.** Quattro richieste
  di Mattia (una quinta è arrivata tronca). (1) Per ciascun giocatore si sceglie dove gli si scrive: «Gli scrivo su
  WhatsApp · Telegram» nel suo foglio (`tennis_players.canale`), e su Telegram il suo utente (`telegram`) se dal numero
  non si trova; tutti i pulsanti («Scrivi a …», conferma, avviso) aprono la chat giusta (`linkMessaggio` in
  core/tennis.js: `t.me/<utente>?text=` o `t.me/+39…?text=`; senza l'uno né l'altro `t.me/share/url`). «A tutti insieme»
  resta su WhatsApp, salvo che chi manca sia tutto su Telegram. (2) Nel quadro in cima, i campi dopo il primo sono
  tessere verticali strette (giorno sopra, ora sotto), sei in una riga, come i giorni di «Voglio giocare». (3) In
  «Voglio giocare» i giorni in cui può sono in verde: col circolo letto quelli con un campo libero nelle sue ore senza
  impegni, con «2 liberi» sotto; senza circolo quelli con ore senza impegni. (4) La durata non si sceglie più, né in
  «Voglio giocare» né nelle abitudini: sempre un'ora (`abitudini()` dà 60; le partite vecchie tengono la loro).
- **D&D e TC Matchmaking collegati, nei due sensi.** Mattia ha chiesto di guardare TC Matchmaking (la sua app per i soci
  del circolo, repository a parte) e di collegarla a D&D; scelta «nei due sensi». In TC Matchmaking: nella scheda
  «App collegata» fa un codice personale (`tcm:<progetto>:<chiave>`, di là solo l'impronta, revocabile) e una function
  HTTP `dd` con le azioni per un'app del socio. In D&D: Partite → «TC Matchmaking» col codice (function `matchmaking`,
  codice in `tc_account`, solo server); «Voglio giocare» pubblica anche sulla bacheca (si può togliere nel foglio del
  collegamento); nell'Agenda i propri match di là e, nella partita, chi si è unito con «Gioca con …», che conferma di là e
  fissa qui; «Riapri» ed «Elimina» si riflettono di là; notifiche «Partite su TC Matchmaking» dal giro dei 5 minuti. Dei
  giocatori arrivano solo i nomi. Scelto l'indirizzo cloudfunctions.net e non una riscrittura dell'hosting di là, perché
  il deploy di TC Matchmaking pubblica l'hosting prima delle functions. Va pubblicato prima TC Matchmaking.

## 26 dicembre

- **Ritocchi dal telefono (quattro schermate di Mattia).** (1) Cucina: «torna a 6» stava a destra del + e, comparendo,
  spostava − e + sotto il dito; ora sta a sinistra, sotto «Porzioni», e il numero ha una larghezza fissa: − e + non si
  muovono mai. (2) Menu: tolte le righe di spiegazione accanto alle voci («domande all'AI…», «ricette con le dosi…»),
  che andavano a capo in modo diverso (Partite). (3) Il pulsante di una fascia («la settimana dopo» in «Voglio giocare»,
  «Nascondi» nella Lista) scendeva sopra le tessere sotto (margine negativo della veste Quaderno rimasto con lo sfondo
  della veste Tessere): ora sta nella sua riga. (4) Lista: una tessera con nome su due righe e marca cresceva oltre le
  altre (`aspect-ratio` cede al contenuto senza `min-height: 0`): ora sono tutte uguali, e con la marca l'icona si fa
  piccola. Nella stessa richiesta: la veste Tessere «ha già un po' stancato, piuttosto pesante» → alternative più leggere
  da vedere su una tela, niente ancora nel codice.
- **Prova di Partite che si fermava di sabato.** Sceglieva il settimo giorno della striscia, che di sabato è un venerdì
  senza ore nelle abitudini della prova: ora l'ultimo giorno con delle ore.
- **Veste «Righe» su tutta l'app.** Sulla tela (Diario e «Voglio giocare» in scuro: com'è oggi, 1 · Righe, 2 · Gruppi
  con un velo per sezione, 3 · Contorni col bordo senza riempimento) Mattia ha scelto «Righe» e «pubblica tutto». Il
  blocco «Veste Tessere» in fondo a base.css è diventato «Veste Righe»: via gli sfondi da righe, note, eventi, filtri,
  saldo, giorni e ore di Partite, così tornano i filetti della Quaderno; restano le etichette in maiuscolo d'accento, il
  giorno e la freccia d'accento, il verde per ciò che è libero; pieno d'accento solo il giorno aperto e le ore scelte.
  I filtri in cima tornano parole sottolineate (d'accento, o del colore del progetto: la prova lo controlla). Un task
  senza giorno tiene di nuovo vuota la colonna del giorno, per l'allineamento. Non toccati: tessere della Lista e
  quadro «Prossimo campo libero».

## 29 dicembre

- **Congedi con la manovra 2027** (richiesta di Mattia: aggiornare la sezione, mettere nel piano e tra le scadenze i
  sostegni che spettano secondo l'ISEE, e il suo parentale nella linea del primo anno). Nei «Dati del piano» tre campi
  nuovi: mesi di parentale, da quando (vuoto = a maternità finita) e fascia ISEE; i valori veri stanno solo in
  `leave_plans`. La linea mostra il parentale con la sua durata, i riposi interrotti in quei mesi, il contributo per
  autonomi, l'assegno unico e il nido; tra le scadenze domanda, inizio e rientro del parentale e una voce per sostegno, al
  posto di «Assegno unico e bonus nuovi nati». Sopra 40.000 euro di ISEE spariscono bonus nuovi nati e Nidi gratis, elencati
  in «Cosa non vi spetta»; restano assegno unico al minimo, bonus nido da 1.500 euro, fondo «Valore nuovi nati»,
  contributo per autonomi e i 500 euro annunciati dalla Toscana.
- Fonti: dalla sessione i siti dell'INPS e dei giornali non si aprono, si sono usati i risultati della ricerca. Il giorno
  del lavoro il Senato non aveva ancora finito di votare. Scoperto: i mesi all'80% sono della coppia, e sul quarto a un
  genitore solo i giornali non concordano (il testo dice «ulteriori due mesi»): il piano conta su 3.
- Il connettore (`proponi` di tipo congedo) accetta `parentale_mesi`, `parentale_dal` e `isee`; ciò che non dice resta com'è.
