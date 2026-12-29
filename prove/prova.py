import re
import http.server, threading, functools, os, sys, json, base64
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(HERE, "_sito")
OUT = os.path.join(HERE, "_schermate")
os.makedirs(OUT, exist_ok=True)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self):
        self.send_header("Cache-Control", "no-store"); super().end_headers()
    def translate_path(self, path):
        # Come il rewrite di Firebase Hosting: una pagina senza file (es. /banca) serve index.html.
        p = super().translate_path(path)
        if not os.path.exists(p) and "." not in os.path.basename(p):
            return os.path.join(SITE, "index.html")
        return p

srv = http.server.ThreadingHTTPServer(("127.0.0.1", 8766), functools.partial(Quiet, directory=SITE))
threading.Thread(target=srv.serve_forever, daemon=True).start()

errors = []
step = ["avvio"]
completo = False
def shot(pg, name): pg.screenshot(path=f"{OUT}/{name}.png")
def conferma(pg): pg.click("#foglio .btn--conferma")

def tocca_testo(pg, selettore, pezzo):
    """Tocca a metà di `pezzo`, dentro l'elemento (il primo nodo di testo che lo contiene), portandolo in vista."""
    p = pg.evaluate("""([sel, pezzo]) => {
      const radice = document.querySelector(sel);
      const giro = document.createTreeWalker(radice, NodeFilter.SHOW_TEXT);
      for (let t = giro.nextNode(); t; t = giro.nextNode()) {
        const i = t.textContent.indexOf(pezzo);
        if (i < 0) continue;
        const r = document.createRange(), m = i + Math.floor(pezzo.length / 2);
        r.setStart(t, m); r.setEnd(t, m + 1);
        const corpo = radice.closest('.foglio__corpo');
        let b = r.getBoundingClientRect();
        if (corpo && (b.top < 120 || b.bottom > innerHeight - 140)) { corpo.scrollTop += b.top - 240; b = r.getBoundingClientRect(); }
        return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      }
      return null;
    }""", [selettore, pezzo])
    assert p, f"«{pezzo}» in {selettore}"
    pg.mouse.click(p["x"], p["y"])

def cursore(pg):
    """Dove sta il cursore nel campo col fuoco: riga, se `pezzo` lo contiene, e se la riga si vede nel foglio."""
    return pg.evaluate("""(() => {
      const a = document.activeElement;
      if (!/^(INPUT|TEXTAREA)$/.test(a.tagName)) return { fuoco: false };
      const i = a.selectionStart, prima = a.value.slice(0, i);
      const riga = a.value.slice(prima.lastIndexOf('\\n') + 1).split('\\n')[0];
      const s = getComputedStyle(a), c = a.closest('.foglio__corpo').getBoundingClientRect();
      const y = a.getBoundingClientRect().top + parseFloat(s.paddingTop) + (prima.split('\\n').length - 1) * parseFloat(s.lineHeight);
      return { fuoco: true, campo: a.tagName + '.' + a.className, i, riga, valore: a.value, vista: y >= c.top && y <= c.top + c.height / 2 };
    })()""")

def dentro(c, pezzo):
    """Il cursore sta dentro la prima volta che `pezzo` compare nel campo."""
    j = c["valore"].find(pezzo)
    return j >= 0 and j <= c["i"] <= j + len(pezzo)
# Microfono sintetico (14/11): un tono per `voce` secondi, poi silenzio per `pausa`, a ripetizione, al posto del
# microfono finto di Chromium (che fa un bip ogni mezzo secondo e non ha pause).
MICROFONO = """([schema]) => {
  navigator.mediaDevices.getUserMedia = async () => {
    const c = new AudioContext(); const o = c.createOscillator(); const v = c.createGain(); o.frequency.value = 220;
    o.connect(v); const d = c.createMediaStreamDestination(); v.connect(d); o.start();
    let t = c.currentTime; v.gain.setValueAtTime(0, t);
    for (let k = 0; k < 20; k++) for (const [voce, pausa] of schema) { v.gain.setValueAtTime(0.2, t); t += voce; v.gain.setValueAtTime(0, t); t += pausa; }
    window.__flussi = (window.__flussi || []).concat([d.stream]);
    return d.stream;
  };
}"""
# Quante registrazioni e quanti pezzi d'audio restano sul telefono (IndexedDB, core/archivio.js).
ARCHIVIO = """new Promise((ok) => { const r = indexedDB.open('dd-archivio'); r.onsuccess = () => { const t = r.result.transaction(['sessioni', 'audio']);
  const a = t.objectStore('sessioni').count(), b = t.objectStore('audio').count(); t.oncomplete = () => ok([a.result, b.result]); }; })"""

def menu(pg, voce):
    pg.click("button[aria-label='Menu']")
    pg.click(f".menu__voce >> text={voce}")

with sync_playwright() as p:
    # Microfono finto (un tono) per la nota vocale, con il permesso già dato.
    b = p.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"])
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=False, permissions=["microphone", "camera"])
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errors.append(f"[{step[0]}] pageerror: {e}"))
    pg.on("console", lambda m: errors.append(f"[{step[0]}] console.{m.type}: {m.text}") if m.type in ("error","warning","log") else None)
    try:
        pg.goto("http://127.0.0.1:8766/")
        step[0] = "onboarding"
        pg.wait_for_selector("text=Crea casa", timeout=6000)
        pg.click("text=Crea casa")
        pg.wait_for_selector(".schede a", timeout=6000)

        # ── Si apre sul Diario ──
        step[0] = "avvio sul diario"
        pg.wait_for_selector(".schede a[aria-current='page'][href='#/diario']")
        assert pg.locator(".schede a").count() == 4, "quattro sezioni in basso"

        # ── Scorrendo la pagina a sinistra si va alla sezione dopo, a destra a quella prima: la pagina
        #    segue il dito, quella accanto è montata a lato, al rilascio si assesta ──
        step[0] = "scorrimento tra le sezioni"
        TOCCO = """([tipo, x, y, fine]) => {
          const v = document.getElementById("view");
          const mk = () => new Touch({ identifier: 1, target: v, clientX: x, clientY: y });
          v.dispatchEvent(new TouchEvent(tipo, { bubbles: true, cancelable: true, touches: fine ? [] : [mk()], changedTouches: [mk()] }));
        }"""
        def tocco(tipo, x, y, fine=False): pg.evaluate(TOCCO, [tipo, x, y, fine])
        def scorri(dx, dy=0, durante=None, lento=False):
            # Un gesto simulato è istantaneo, cioè un colpo deciso: con `lento` si ferma prima di lasciare.
            x0, y0 = 180, 400
            tocco("touchstart", x0, y0); tocco("touchmove", x0 + dx / 3, y0 + dy / 3); tocco("touchmove", x0 + dx, y0 + dy)
            if durante: durante()
            if lento: pg.wait_for_timeout(200)
            tocco("touchend", x0 + dx, y0 + dy, True)
            pg.wait_for_function("!document.documentElement.hasAttribute('data-scorro')")
        def accanto_e(testo, dx):
            st = pg.evaluate("""() => ({ verso: document.documentElement.dataset.scorro, dx: document.documentElement.style.getPropertyValue("--scorro-dx"),
              figli: document.querySelector(".scorro .vista")?.childElementCount || 0, fab: !!document.querySelector(".scorro .fab:not([style*='display'])") })""")
            assert st["verso"] == ("avanti" if dx < 0 else "indietro") and st["dx"] == f"{dx}px" and st["figli"] > 0, f"la pagina accanto è a lato e si segue il dito: {st}"
            pg.wait_for_selector(f".scorro >> text={testo}", timeout=3000)
        def sezione(): return pg.locator(".schede a[aria-current='page']").get_attribute("href")
        scorri(-120, durante=lambda: accanto_e("Da comprare", -120))
        pg.wait_for_selector(".schede a[aria-current='page'][href='#/lista']")
        assert pg.locator(".scorro").count() == 0, "il pannello a lato se ne va dopo il passaggio"
        scorri(-120)
        pg.wait_for_selector(".schede a[aria-current='page'][href='#/spese']")
        scorri(120, durante=lambda: accanto_e("Da comprare", 120))
        pg.wait_for_selector(".schede a[aria-current='page'][href='#/lista']")
        scorri(-40, lento=True)  # troppo corto e senza slancio: si torna a posto
        scorri(-120, 150)    # più verticale che orizzontale: è uno scorrimento della pagina
        assert sezione() == "#/lista" and pg.locator(".scorro").count() == 0, "un gesto corto o verticale non cambia sezione"
        scorri(120)
        pg.wait_for_selector(".schede a[aria-current='page'][href='#/diario']")
        scorri(-50)          # un colpo corto ma deciso basta
        pg.wait_for_selector(".schede a[aria-current='page'][href='#/lista']")
        scorri(120)
        pg.wait_for_selector(".schede a[aria-current='page'][href='#/diario']")
        scorri(120)          # dalla prima sezione a destra: resta
        assert sezione() == "#/diario", "dal Diario a destra non si va da nessuna parte"
        assert pg.locator("#view .fab").count() >= 1, "il + della pagina c'è ancora"

        # ── Lista: il + apre «Mi serve», Invio aggiunge e resta aperto ──
        step[0] = "lista"
        pg.click(".schede a[href='#/lista']")
        pg.click("button.fab")
        inp = "#foglio input[aria-label='Aggiungi alla lista']"
        pg.wait_for_selector(inp)
        pg.fill(inp, "latte, uova; pane, pesce: spada, pasta sfoglia, gelato alla crema")
        pg.keyboard.press("Enter")
        pg.wait_for_selector("#foglio .pillola >> text=Pane")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector(".tessera >> text=Pane")
        assert pg.locator(".tessera:not(.tessera--verde)").count() == 6, "6 tessere rosse attese"
        # Divise per reparto, nell'ordine del giro; «gelato» va nei surgelati, il pesce prima dei latticini.
        reparti = pg.locator(".reparto__nome").all_text_contents()
        assert [r.strip().lower() for r in reparti] == ["pane e dispensa", "carne e pesce", "latticini e uova", "surgelati"], f"reparti: {reparti}"
        pg.locator(".tessera:not(.tessera--verde) >> text=Latte").click()
        pg.locator(".tessera:not(.tessera--verde) >> text=Uova").click()
        pg.wait_for_selector(".tessera--verde >> text=Latte")
        pg.wait_for_timeout(300)
        shot(pg, "1-lista")
        pg.click("button.fab")
        pg.fill(inp, "lat")
        pg.wait_for_selector("#foglio .tessera >> text=Latte")
        pg.wait_for_timeout(300)
        shot(pg, "1b-mi-serve")
        pg.click("#foglio .tessera >> text=Latte")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector(".tessera:not(.tessera--verde) >> text=Latte")
        # Il foglio si chiude in dissolvenza: finché c'è, la sua tessera «Latte» conta anche lei.
        pg.wait_for_selector("#foglio", state="hidden")
        assert pg.locator(".tessera >> text=Latte").count() == 1, "Latte non deve duplicarsi"
        # Reparto scelto a mano: la pasta sfoglia sta nel banco frigo, non in dispensa.
        step[0] = "lista, reparto a mano"
        pg.locator(".tessera:not(.tessera--verde)", has_text="Pasta sfoglia").locator("button.altro").click()
        pg.wait_for_selector("#foglio .pillola.on >> text=Pane e dispensa")
        pg.click("#foglio .pillola >> text=Latticini e uova")
        conferma(pg)
        pg.wait_for_selector("section.reparto[aria-label='Latticini e uova'] .tessera >> text=Pasta sfoglia")
        pg.wait_for_selector("#foglio", state="hidden")
        shot(pg, "1c-lista-reparti")

        # ── Lista, codice a barre: in Chromium senza fotocamera si scrive il codice ──
        step[0] = "lista, scansione"
        pg.click("button.fab")
        pg.wait_for_selector(inp)
        pg.click("#foglio .foglio__secondarie button >> text=Scansiona")
        codice = "#foglio input[aria-label='Codice a barre']"
        pg.wait_for_selector(codice)
        assert pg.locator("#foglio .scanner").count() == 0, "senza BarcodeDetector niente mirino"
        pg.fill(codice, "8076809513753")
        pg.keyboard.press("Enter")
        pg.wait_for_selector("#foglio .prodotto__nome >> text=Spaghetti n.5")
        assert pg.locator("#foglio .prodotto__indice.indice--eccellente b").inner_text() == "90", "indice 90"
        assert "Nutri-Score" not in pg.locator("#foglio").inner_text(), "niente Nutri-Score nella scheda (31/10)"
        assert pg.input_value("#foglio input[aria-label='In lista come']") == "Spaghetti", "in lista come la categoria"
        # Come in Yuka: Positivo con frase e pallino; niente Negativo se non c'è nulla; al tocco la scala.
        sezioni = pg.locator("#foglio .prodotto__sezione h3").all_text_contents()
        assert sezioni == ["Positivo", "Additivi", "Trasformazione"], f"sezioni: {sezioni}"
        assert "Quantità eccellente" in pg.locator("#foglio .nutr--proteine").inner_text(), "proteine 12,5 g eccellenti"
        assert pg.locator("#foglio .nutr--proteine .indice-pallino.liv--1").count() == 1, "pallino verde scuro"
        assert "Senza sale" in pg.locator("#foglio .nutr--sale").inner_text(), "sale 0 → senza sale"
        assert "Basso impatto" in pg.locator("#foglio .nutr--kcal").inner_text(), "359 kcal → basso impatto"
        pg.click("#foglio .nutr--kcal")
        pg.wait_for_selector("#foglio .nutr--kcal .scala__soglie >> text=360 kcal")
        pg.click("#foglio button.nota__apri >> text=Tutti i valori per 100 g")
        pg.wait_for_selector("#foglio .valori .riga >> text=Energia")
        pg.wait_for_timeout(300)
        shot(pg, "1d-prodotto")
        pg.click("#foglio .btn--conferma >> text=Preso")
        pg.wait_for_selector(".tessera--verde:has(.tessera__indice .indice--eccellente) >> text=Spaghetti")
        pg.wait_for_selector("#foglio", state="hidden")
        voce = pg.evaluate("(() => { const s = JSON.parse(sessionStorage.getItem('finto.firestore')); return [...new Map(s.store.find(([c]) => c === 'shopping_items')[1]).values()].find((v) => v.text === 'Spaghetti'); })()")
        assert voce["ean"] == "8076809513753" and voce["prodotto"]["fascia"] == "eccellente" and voce["detail"] == "Barilla" and voce["done"] and voce["count"] == 1, f"voce dal prodotto: {voce}"
        # Un prodotto a rischio, messo «Da comprare», unito alla voce «Würstel» scritta a mano.
        pg.click("button.fab")
        pg.fill(inp, "würstel")
        pg.keyboard.press("Enter")
        pg.wait_for_selector("#foglio .pillola >> text=Würstel")
        pg.click("#foglio .foglio__secondarie button >> text=Scansiona")
        pg.fill(codice, "8001234567890")
        conferma(pg)
        pg.wait_for_selector("#foglio .prodotto__nome >> text=Würstel di pollo")
        assert pg.locator("#foglio .additivo.rischio--alto").count() == 2, "due additivi a rischio alto"
        assert "49" in pg.locator("#foglio .prodotto__avviso").inner_text(), "avviso del tetto a 49"
        assert pg.locator("#foglio .nutr--saturi .indice-pallino.liv--4").count() == 1 and pg.locator("#foglio .nutr--sale .indice-pallino.liv--4").count() == 1, "saturi e sale rossi"
        # NOVA spiegato: i quattro gruppi, il 4 evidenziato, e cosa lo ha deciso.
        pg.click("#foglio .nutr--nova")
        pg.wait_for_selector("#foglio .nova li.on >> text=Ultra-trasformati")
        assert "Nitrito di sodio" in pg.locator("#foglio .nova__perche").inner_text(), "marcatori del NOVA 4"
        pg.locator("#foglio .nutr--nova").scroll_into_view_if_needed()
        pg.wait_for_timeout(200)
        shot(pg, "1e-prodotto-rischio")
        pg.click("#foglio .foglio__secondarie button >> text=Da comprare")
        pg.wait_for_selector(".tessera:not(.tessera--verde):has(.tessera__indice .indice--scarso) >> text=Würstel")
        pg.wait_for_selector("#foglio", state="hidden")
        assert pg.locator(".tessera >> text=Würstel").count() == 1, "la voce scritta a mano e quella scansionata sono una sola"
        pg.wait_for_timeout(300)
        shot(pg, "1f-lista-prodotti")
        # Il pallino della tessera apre la scheda (29/10: prima solo dai tre puntini e dal foglio Modifica); l'angolo
        # che si tocca è largo anche se il pallino è piccolo.
        wurstel = pg.locator(".tessera", has_text="Würstel")
        box = wurstel.locator("button.tessera__indice").bounding_box()
        assert box["width"] >= 34 and box["height"] >= 34, f"angolo del pallino: {box}"
        box = wurstel.locator("button.altro").bounding_box()
        assert box["width"] >= 34 and box["height"] >= 34, f"angolo dei tre puntini: {box}"
        wurstel.locator("button.tessera__indice").click()
        pg.wait_for_selector("#foglio .prodotto__nome >> text=Würstel di pollo")
        assert pg.input_value("#foglio input[aria-label='In lista come']") == "Würstel", "la scheda è quella della voce"
        assert pg.locator("#foglio .btn--conferma >> text=Preso").count() == 1
        pg.wait_for_timeout(250)
        shot(pg, "1f2-scheda-dal-pallino")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector("#foglio", state="hidden")
        assert pg.locator(".tessera:not(.tessera--verde)", has_text="Würstel").count() == 1, "aprire la scheda non compra"
        # Dal foglio Modifica la riga del prodotto sta in cima e riapre la scheda; un codice sconosciuto dice che non c'è.
        wurstel.locator("button.altro").click()
        pg.wait_for_selector("#foglio .riga >> text=Würstel di pollo")
        assert pg.evaluate("document.querySelector('#foglio .riga').getBoundingClientRect().top < document.querySelector('#foglio input').getBoundingClientRect().top"), "il prodotto prima del nome"
        pg.click("#foglio .riga >> text=Würstel di pollo")
        pg.wait_for_selector("#foglio .prodotto__nome >> text=Würstel di pollo")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector("#foglio", state="hidden")
        pg.click("button.fab")
        pg.click("#foglio .foglio__secondarie button >> text=Scansiona")
        pg.fill(codice, "8001111111116")
        conferma(pg)
        # Biologico = solo la foglia accanto al nome; frutta 95% tra i positivi.
        pg.wait_for_selector("#foglio .prodotto__nome .prodotto__bio")
        assert "95%" in pg.locator("#foglio .nutr--frutta").inner_text(), "frutta e verdura 95%"
        assert pg.locator("#foglio .prodotto__sezione h3", has_text="Biologico").count() == 0, "niente riga del bio"
        pg.wait_for_timeout(200)
        shot(pg, "1e2-prodotto-bio")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector("#foglio", state="hidden")
        # Scheda OFF senza nome né ingredienti (il cracker del 31/10): titolo dalla marca, additivi e NOVA non noti.
        pg.click("button.fab")
        pg.click("#foglio .foglio__secondarie button >> text=Scansiona")
        pg.fill(codice, "8002222222225")
        conferma(pg)
        pg.wait_for_selector("#foglio .prodotto__nome b >> text=Galbusera Belle Buone")
        assert "Un po' troppo calorico" in pg.locator("#foglio .nutr--kcal").inner_text() and "Un po' troppo salato" in pg.locator("#foglio .nutr--sale").inner_text(), "480 kcal e 1,1 g di sale tra i negativi"
        assert "non ha gli ingredienti" in pg.locator("#foglio").inner_text(), "additivi non noti detti"
        assert "valori nutrizionali, " not in pg.locator("#foglio .prodotto__avviso").inner_text(), "con i valori la nutrizione è nota"
        pg.wait_for_timeout(200)
        shot(pg, "1e3-prodotto-incompleto")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector("#foglio", state="hidden")
        # Cosmetico (Open Beauty Facts, 31/10 sera): ingredienti segnalati, lista INCI, nota sui limiti, fonte OBF.
        step[0] = "lista, cosmetico"
        pg.click("button.fab")
        pg.click("#foglio .foglio__secondarie button >> text=Scansiona")
        pg.fill(codice, "3600000000004")
        conferma(pg)
        pg.wait_for_selector("#foglio .prodotto__nome b >> text=Crema mani alla lavanda")
        assert pg.locator("#foglio .prodotto__bio").count() == 1, "foglia del bio"
        sezioni = pg.locator("#foglio .prodotto__sezione h3").all_text_contents()
        assert sezioni == ["Da sapere", "Ingredienti"], f"sezioni del cosmetico: {sezioni}"
        assert pg.locator("#foglio .additivo.rischio--moderato").count() == 2 and pg.locator("#foglio .additivo.rischio--basso").count() == 5, "2 moderati, 5 bassi"
        assert pg.locator("#foglio .additivo").first.locator("b").inner_text() in ("Propylparaben", "Benzyl Salicylate"), "i moderati per primi"
        assert "non supera 49" in pg.locator("#foglio .prodotto__avviso").inner_text(), "avviso del tetto"
        assert "Open Beauty Facts" in pg.locator("#foglio .prodotto__fonte").inner_text(), "fonte OBF"
        assert "Positivo" not in pg.locator("#foglio").inner_text(), "niente sezioni degli alimenti"
        pg.wait_for_timeout(200)
        shot(pg, "1e4-cosmetico")
        pg.click("#foglio .foglio__secondarie button >> text=Da comprare")
        pg.wait_for_selector("section.reparto[aria-label='Casa e persona'] .tessera >> text=Creme per le mani")
        pg.wait_for_selector("#foglio", state="hidden")
        pg.click("button.fab")
        pg.click("#foglio .foglio__secondarie button >> text=Scansiona")
        pg.fill(codice, "4000000000001")
        conferma(pg)
        pg.wait_for_selector("#foglio >> text=Prodotto non trovato")
        # «Completa» (1/11): tre foto con la fotocamera finta, lettura, riepilogo, account la prima volta, scheda.
        step[0] = "lista, completa su Open Food Facts"
        pg.click("#foglio .contributo__riga")
        pg.wait_for_selector("#foglio .contributo__passo >> text=1 di 3 · Fronte")
        pg.wait_for_function("document.querySelector('#foglio video')?.readyState >= 2", timeout=5000)
        conferma(pg)
        pg.wait_for_selector("#foglio .contributo__passo >> text=2 di 3 · Ingredienti")
        conferma(pg)
        pg.wait_for_selector("#foglio .contributo__passo >> text=3 di 3 · Valori nutrizionali")
        assert pg.locator("#foglio .foto-miniature img").count() == 2, "due miniature"
        pg.wait_for_timeout(200)
        shot(pg, "1i-completa-foto")
        conferma(pg)
        pg.wait_for_selector("#foglio .foglio__testa h2 >> text=Da aggiungere")
        assert pg.input_value("#foglio input[aria-label='Nome']") == "Gallette di riso", "nome letto"
        assert pg.input_value("#foglio input[aria-label='Sale']") == "0,2", "sale con la virgola"
        assert pg.locator("#foglio .contributo__account").is_visible(), "la prima volta si chiede l'account"
        pg.fill("#foglio input[aria-label='Nome']", "Gallette di riso integrale")
        conferma(pg)
        assert pg.evaluate("document.activeElement?.getAttribute('aria-label')") == "Nome utente di Open Food Facts", "senza account Invia porta al nome utente"
        pg.fill("#foglio input[aria-label='Nome utente di Open Food Facts']", "sbagliato")
        pg.fill("#foglio input[aria-label='Password di Open Food Facts']", "x")
        pg.wait_for_timeout(200)
        shot(pg, "1j-completa-riepilogo")
        conferma(pg)
        pg.wait_for_selector("#foglio .contributo__rifiutato")
        assert pg.input_value("#foglio input[aria-label='Nome']") == "Gallette di riso integrale", "le correzioni restano dopo il rifiuto"
        pg.fill("#foglio input[aria-label='Nome utente di Open Food Facts']", "mattia")
        pg.fill("#foglio input[aria-label='Password di Open Food Facts']", "giusta")
        conferma(pg)
        pg.wait_for_selector("#foglio .prodotto__nome b >> text=Gallette di riso integrale")
        assert pg.locator("#foglio .contributo__riga").count() == 0, "scheda completa: niente più «Completa»"
        chiamate = pg.evaluate("JSON.parse(sessionStorage.getItem('finto.contributi'))")
        invii = [c for c in chiamate if c["azione"] == "invia"]
        assert [c["azione"] for c in chiamate][0] == "leggi" and len(invii) == 2, f"una lettura e due invii: {chiamate}"
        assert invii[-1]["foto"] == ["front", "ingredients", "nutrition"] and invii[-1]["campi"]["nutrizione"]["sale"] == 0.2, f"foto e valori inviati: {invii[-1]}"
        pg.wait_for_timeout(200)
        shot(pg, "1k-completa-fatto")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector("#foglio", state="hidden")
        # La seconda volta l'account non si chiede più: «Invio come mattia».
        pg.evaluate("sessionStorage.removeItem('finto.off.aggiunte')")
        pg.click("button.fab")
        pg.click("#foglio .foglio__secondarie button >> text=Scansiona")
        pg.fill(codice, "4000000000003")
        conferma(pg)
        pg.wait_for_selector("#foglio .contributo__riga")
        pg.click("#foglio .contributo__riga")
        pg.wait_for_selector("#foglio .contributo__passo >> text=1 di 3")
        pg.wait_for_function("document.querySelector('#foglio video')?.readyState >= 2", timeout=5000)
        conferma(pg)
        pg.click("#foglio .foglio__secondarie button >> text=Salta")
        pg.click("#foglio .foglio__secondarie button >> text=Salta")
        pg.wait_for_selector("#foglio .contributo__chi >> text=Invio come mattia")
        assert not pg.locator("#foglio .contributo__account").is_visible(), "account già dato: campi nascosti"
        # Valori come la tabella dell'etichetta: i «di cui» rientrati sotto la loro voce, cifre allineate a destra.
        rientri = pg.evaluate("""[...document.querySelectorAll('#foglio .contributo__valore')].map((r) => ({
          nome: r.querySelector('span').textContent, x: Math.round(r.querySelector('span').getBoundingClientRect().left
            + parseFloat(getComputedStyle(r.querySelector('span')).paddingLeft)), destra: Math.round(r.querySelector('input').getBoundingClientRect().right) }))""")
        assert [r["nome"] for r in rientri][:3] == ["Energia", "Grassi", "di cui saturi"], rientri
        assert len({r["destra"] for r in rientri}) == 1, f"cifre in colonna: {rientri}"
        assert rientri[2]["x"] > rientri[1]["x"] and rientri[4]["x"] == rientri[2]["x"], f"«di cui» rientrati: {rientri}"
        shot(pg, "1l-completa-valori")
        # OFF lento: la rilettura dopo l'invio dà ancora la scheda di prima → in cima «Contributo inviato» con l'anello,
        # niente «Completa», e la scheda si rilegge da sola finché arriva quella nuova (1/11: «Rileggi» in fondo era scomodo).
        pg.evaluate("sessionStorage.setItem('finto.off.lento', '1')")
        conferma(pg)
        pg.wait_for_selector("#foglio .contributo__inviato .contributo__segno--gira")
        assert pg.locator("#foglio .contributo__riga:not(.contributo__inviato)").count() == 0, "contributo appena inviato: niente «Completa»"
        assert pg.locator("#foglio .foglio__secondarie .btn--rileggi").is_visible(), "Rileggi nella barra in basso"
        pg.wait_for_timeout(200)
        shot(pg, "1m-completa-in-pubblicazione")
        pg.wait_for_function("Number(sessionStorage.getItem('finto.off.lento.letture')) >= 1", timeout=6000)
        assert pg.locator("#foglio .contributo__inviato").count() == 1, "ancora la scheda di prima: la riga resta"
        pg.evaluate("sessionStorage.removeItem('finto.off.lento')")
        pg.wait_for_selector("#foglio .prodotto__nome b >> text=Gallette di riso", timeout=8000)
        assert pg.locator("#foglio .contributo__inviato").count() == 0, "arrivata la scheda nuova: niente più riga"
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector("#foglio", state="hidden")

        # ── Scansiona sopra il +: fotocamera finta che legge il codice. La ricerca è lenta (come una
        # function fredda) e il foglio resta sull'attesa finché la scheda non arriva (29/10: prima lo
        # scanner chiudeva con un history.back() che chiudeva anche l'attesa, e la lista restava ferma).
        step[0] = "lista, scansiona diretto"
        assert pg.locator("button.fab--sopra[aria-label='Scansiona un prodotto']").count() == 1, "Scansiona sopra il +"
        assert pg.evaluate("document.documentElement.hasAttribute('data-fab-doppio')"), "toast e spazio in fondo spostati"
        pg.evaluate("""() => { sessionStorage.setItem('finto.prodotto.ritardo', '1500');
            window.BarcodeDetector = class { constructor() { this.n = 0; } async detect() { return ++this.n > 3 ? [{ rawValue: '8076809513753' }] : []; } }; }""")
        pg.click("button.fab--sopra")
        pg.wait_for_selector("#foglio .scanner")
        pg.wait_for_selector("#foglio .prodotto__indice--attesa")
        pg.wait_for_timeout(500)
        assert pg.locator("#foglio .prodotto__indice--attesa").count() == 1, "l'attesa resta visibile finché la scheda non arriva"
        assert "8076809513753" in pg.locator("#foglio .prodotto__nome").inner_text(), "l'attesa mostra il codice letto"
        shot(pg, "1g-prodotto-attesa")
        pg.wait_for_selector("#foglio .prodotto__nome >> text=Spaghetti n.5")
        assert "foglio--sostituisce" not in (pg.get_attribute("#foglio", "class") or ""), "la scheda prende il posto dell'attesa senza dissolvenza"
        # «Rileggi» (dopo aver corretto la scheda su OFF): di nuovo l'attesa, poi la scheda, col nome scritto.
        pg.fill("#foglio input[aria-label='In lista come']", "Spaghettini")
        pg.click("#foglio .foglio__secondarie .btn--rileggi")
        pg.wait_for_selector("#foglio .prodotto__indice--attesa")
        pg.wait_for_selector("#foglio .prodotto__nome >> text=Spaghetti n.5")
        assert pg.input_value("#foglio input[aria-label='In lista come']") == "Spaghettini", "Rileggi tiene il nome scritto"
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector("#foglio", state="hidden")
        # Indietro durante l'attesa: la scheda non ricompare da sola quando arriva.
        pg.click("button.fab--sopra")
        pg.wait_for_selector("#foglio .prodotto__indice--attesa")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector("#foglio", state="hidden")
        pg.wait_for_timeout(1700)
        assert pg.locator("#foglio").is_hidden(), "chiusa l'attesa, la scheda non si riapre"
        pg.evaluate("() => { sessionStorage.removeItem('finto.prodotto.ritardo'); delete window.BarcodeDetector; }")
        # Errore della ricerca nello stesso foglio, «Riprova» in basso a destra.
        pg.click("button.fab--sopra")
        pg.fill(codice, "4000000000002")
        conferma(pg)
        pg.wait_for_selector("#foglio .btn--conferma >> text=Riprova")
        assert "non risponde" in pg.locator("#foglio .prodotto__nome").inner_text(), "il foglio dice l'errore"
        conferma(pg)
        pg.wait_for_selector("#foglio >> text=Prodotto non trovato")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector("#foglio", state="hidden")
        pg.wait_for_timeout(300)
        shot(pg, "1h-lista-scansiona")
        # Pallino calcolato col modello 1 dell'indice: rientrando nella Lista la voce si rilegge e si aggiorna.
        step[0] = "lista, pallini del modello vecchio"
        pg.evaluate("""async () => { const { update } = await import('/js/core/db.js');
            const s = JSON.parse(sessionStorage.getItem('finto.firestore'));
            const [id] = [...new Map(s.store.find(([c]) => c === 'shopping_items')[1]).entries()].find(([, v]) => v.text === 'Spaghetti');
            await update('shopping_items', id, { prodotto: { nome: 'Spaghetti n.5', marca: 'Barilla', indice: 60, fascia: 'buono' } }); }""")
        pg.wait_for_selector(".tessera:has(.tessera__indice .indice--buono) >> text=Spaghetti")
        pg.click(".schede a[href='#/spese']")
        pg.click(".schede a[href='#/lista']")
        pg.wait_for_selector(".tessera:has(.tessera__indice .indice--eccellente) >> text=Spaghetti", timeout=5000)
        voce = pg.evaluate("(() => { const s = JSON.parse(sessionStorage.getItem('finto.firestore')); return [...new Map(s.store.find(([c]) => c === 'shopping_items')[1]).values()].find((v) => v.text === 'Spaghetti'); })()")
        assert voce["prodotto"]["v"] == 2 and voce["prodotto"]["indice"] == 90, f"riassunto aggiornato: {voce['prodotto']}"

        # ── Cronologia dei prodotti scansionati: l'orologio in testata della Lista ──
        step[0] = "lista, cronologia"
        # Una scheda letta prima che la cronologia esistesse (solo nella cache `prodotti`, con lettoDa).
        pg.evaluate("""async () => { const f = await import('/firebase-stub.js'); const { session } = await import('/js/core/auth.js');
            await f.setDoc(f.doc({}, 'prodotti', '8000000000009'), { ean: '8000000000009', trovato: true, nome: 'Biscotti al farro', marca: 'Mulino',
              indice: 55, fascia: 'buono', letto: new Date('2026-09-20T10:00:00'), lettoDa: session.user.uid }); }""")
        pg.click(".testata button[aria-label='Prodotti scansionati']")
        pg.wait_for_selector("#page-title >> text=Prodotti scansionati")
        pg.wait_for_selector(".lezione__titolo >> text=Würstel di pollo")
        titoli = pg.locator(".lezione__titolo").all_inner_texts()
        assert titoli[-1] == "Biscotti al farro", f"la scheda vecchia in fondo: {titoli}"
        assert titoli.count("Spaghetti n.5") == 1, f"un prodotto una volta sola: {titoli}"
        assert "Prodotto non trovato" in titoli, titoli
        spaghetti = pg.locator(".voce-nota", has_text="Spaghetti n.5")
        assert "volte" in spaghetti.inner_text(), "scansionato più volte"
        assert pg.locator(".voce-nota", has_text="Würstel di pollo").locator(".lezione__stato >> text=in lista").count() == 1
        assert pg.locator(".fascia >> text=Settembre 2026").count() == 1
        assert pg.locator(".testata button[aria-label='Prodotti scansionati']").count() == 0, "l'orologio sta solo nella Lista"
        pg.wait_for_timeout(250)
        shot(pg, "1i-scansioni")
        # Dalla cronologia la scheda, con la voce della lista già scelta
        spaghetti.locator("button.lezione").click()
        pg.wait_for_selector("#foglio .prodotto__nome >> text=Spaghetti n.5")
        assert pg.input_value("#foglio input[aria-label='In lista come']") == "Spaghetti"
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector("#foglio", state="hidden")
        pg.click(".schede a[href='#/lista']")
        pg.wait_for_selector(".testata button[aria-label='Prodotti scansionati']")

        # ── Spese ──
        step[0] = "spese"
        pg.click(".schede a[href='#/spese']")
        pg.click("button.fab")
        pg.wait_for_selector("#foglio #spesa-descrizione")
        pg.fill("#foglio #spesa-descrizione", "Gpl")
        pg.keyboard.press("Enter")
        pg.keyboard.type("25")
        pg.wait_for_timeout(150)
        shot(pg, "2-spesa-foglio")
        pg.keyboard.press("Enter")
        pg.wait_for_selector(".riga >> text=Gpl")
        # Multa pagata dall'altra persona
        pg.click("button.fab")
        pg.fill("#foglio #spesa-descrizione", "Multa")
        pg.fill("#foglio input[placeholder='0,00']", "15")
        # Chi ha pagato e come si divide sono due parole della frase (1/12): toccando «te» paga l'altra persona
        assert pg.inner_text("#foglio .frase").strip() == "Pagato da te, diviso in parti uguali.", pg.inner_text("#foglio .frase")
        pg.click("#foglio .frase button[aria-label='Come si divide']")
        assert "tutto a carico di" in pg.inner_text("#foglio .frase"), pg.inner_text("#foglio .frase")
        pg.click("#foglio .frase button[aria-label='Come si divide']")
        pg.click("#foglio .frase button[aria-label='Chi ha pagato']")
        assert pg.inner_text("#foglio .frase").strip().endswith(", diviso in parti uguali.") and "Pagato da te" not in pg.inner_text("#foglio .frase"), pg.inner_text("#foglio .frase")
        conferma(pg)
        pg.wait_for_selector(".riga >> text=Multa")
        # Internet ricorrente
        pg.click("button.fab")
        pg.fill("#foglio #spesa-descrizione", "Internet")
        pg.fill("#foglio input[placeholder='0,00']", "38")
        pg.select_option("#foglio select[aria-label='Ripeti']", "month")
        conferma(pg)
        pg.wait_for_selector(".riga >> text=Internet")
        txt = pg.inner_text("main")
        assert "12,50" in txt and "devi restituire" in txt and "hai prestato" in txt, "importi Splitwise"
        # saldo: 12,50 - 7,50 + 19,00 = 24,00
        assert "24,00" in txt, f"saldo atteso 24,00: {txt[:200]}"
        pg.wait_for_timeout(300)
        shot(pg, "3-spese")
        # Ricorrenti → modello: il secondo foglio sostituisce il primo e resta aperto
        pg.click("button.pillola >> text=Ricorrenti")
        pg.wait_for_selector("#foglio >> text=Internet")
        pg.click("#foglio .riga >> text=Internet")
        pg.wait_for_timeout(300)
        assert pg.is_visible("#foglio"), "il foglio del modello deve restare aperto"
        assert "foglio--sostituisce" in pg.get_attribute("#foglio", "class"), "il modello cambia solo il contenuto"
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_timeout(200)
        assert not pg.is_visible("#foglio"), "indietro chiude il foglio"
        pg.click("button.pillola >> text=Pareggia")
        assert pg.inner_text("#foglio .btn--conferma").strip() == "Registra"
        conferma(pg)
        pg.wait_for_selector("text=siete in pari")
        # Dal menu: «Spese ricorrenti» apre il foglio, anche stando già su Spese
        menu(pg, "Spese ricorrenti")
        pg.wait_for_selector("#foglio h2 >> text=Ricorrenti")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_timeout(200)
        assert not pg.is_visible("#foglio")

        # ── Task: progetto leggero nella riga, persone dalla rubrica ──
        step[0] = "task"
        pg.click(".schede a[href='#/task']")
        pg.click("button.pillola >> text=Progetto")
        pg.wait_for_timeout(150)
        # Una cosa nuova invece si apre con la tastiera sul primo campo
        assert pg.evaluate("document.activeElement === document.querySelector(\"#foglio input[placeholder='Nome del progetto']\")"), "progetto nuovo con la tastiera"
        pg.fill("#foglio input[placeholder='Nome del progetto']", "Circolo")
        pg.keyboard.press("Enter")
        pg.wait_for_selector("button.pillola.on >> text=Circolo")
        pg.click("button.fab")
        pg.fill("#foglio input[placeholder=\"Cosa c'è da fare\"]", "Mandare il verbale")
        pg.keyboard.press("Enter")
        pg.wait_for_selector(".riga >> text=Mandare il verbale")
        pg.click("button.fab")
        pg.fill("#foglio input[placeholder=\"Cosa c'è da fare\"]", "Prenotare la sala")
        pg.fill("#foglio input[placeholder='Scrivi un nome']", "marco")
        pg.keyboard.press("Enter")
        pg.wait_for_selector("#foglio button.pillola.on >> text=Marco")
        pg.keyboard.press("Enter")  # Invio a campo vuoto: salva
        pg.wait_for_selector(".riga >> text=Prenotare la sala")
        pg.click("button.pillola >> text=Tutti")
        pg.click("button.fab")
        pg.fill("#foglio input[placeholder=\"Cosa c'è da fare\"]", "Rinnovare la carta d'identità")
        pg.keyboard.press("Enter")
        pg.wait_for_selector(".riga >> text=Rinnovare")
        riga_sala = pg.locator(".riga", has_text="Prenotare la sala")
        assert riga_sala.locator(".progetto >> text=Circolo").count() == 1, "progetto nella riga"
        assert "Marco" in riga_sala.inner_text(), "persone nella riga"
        pg.locator(".riga", has_text="Mandare il verbale").locator("button.spunta").click()
        pg.wait_for_selector("text=Completati · 1")
        # Un secondo task con Marco: deve ritrovare la stessa persona
        pg.click("button.fab")
        pg.fill("#foglio input[placeholder=\"Cosa c'è da fare\"]", "Chiedere le chiavi")
        pg.fill("#foglio input[placeholder='Scrivi un nome']", "mar")
        pg.wait_for_selector("#foglio button.pillola:not(.on) >> text=Marco")
        pg.click("#foglio button.pillola:not(.on) >> text=Marco")
        conferma(pg)
        pg.wait_for_selector(".riga >> text=Chiedere le chiavi")
        pg.wait_for_timeout(200)
        shot(pg, "4-task")

        # ── Giorno a sinistra come nel Diario (5/11): numero in serif, sotto «oggi» / giorno della settimana / mese;
        #    solo sulla prima riga del giorno; in ritardo del colore delle cose in ritardo; senza scadenza la colonna è vuota ──
        step[0] = "task con il giorno a sinistra"
        import datetime as _dt
        oggi = _dt.date.today()
        def task_datato(testo, giorno):
            pg.click("button.fab")
            pg.fill("#foglio input[placeholder=\"Cosa c'è da fare\"]", testo)
            pg.locator("#foglio input[type='date']").evaluate("(i, v) => { i.value = v; i.dispatchEvent(new Event('change')); }", giorno.isoformat())
            conferma(pg)
            pg.wait_for_selector(f".riga >> text={testo}")
        task_datato("Chiamare il commercialista", oggi - _dt.timedelta(days=3))
        task_datato("Pagare il bollo", oggi)
        task_datato("Comprare il regalo", oggi + _dt.timedelta(days=2))
        task_datato("Prenotare il ristorante", oggi + _dt.timedelta(days=2))
        task_datato("Dentista", oggi + _dt.timedelta(days=20))
        GB = ["lun", "mar", "mer", "gio", "ven", "sab", "dom"]
        MB = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"]
        def giorno_di(testo): return pg.locator(".riga", has_text=testo).locator(".riga__giorno")
        g = giorno_di("Chiamare il commercialista"); tardi = oggi - _dt.timedelta(days=3)
        assert g.locator("b").inner_text() == str(tardi.day) and g.locator("small").inner_text().lower() == MB[tardi.month - 1] and "tardi" in g.get_attribute("class"), "in ritardo: giorno, mese, colore"
        g = giorno_di("Pagare il bollo")
        assert g.locator("b").inner_text() == str(oggi.day) and g.locator("small").inner_text().lower() == "oggi", "oggi"
        tra2 = oggi + _dt.timedelta(days=2)
        g = giorno_di("Comprare il regalo")
        assert g.locator("b").inner_text() == str(tra2.day) and g.locator("small").inner_text().lower() == GB[tra2.weekday()], "entro la settimana: giorno della settimana"
        assert giorno_di("Prenotare il ristorante").inner_text().strip() == "", "stesso giorno della riga sopra: colonna vuota"
        tra20 = oggi + _dt.timedelta(days=20)
        g = giorno_di("Dentista")
        assert g.locator("b").inner_text() == str(tra20.day) and g.locator("small").inner_text().lower() == MB[tra20.month - 1], "più avanti: mese"
        assert giorno_di("Chiedere le chiavi").inner_text().strip() == "", "senza scadenza: colonna vuota"
        assert "era per" not in pg.locator(".riga", has_text="Chiamare il commercialista").inner_text(), "la data non si ripete nel testo"
        pg.wait_for_timeout(400)
        shot(pg, "4b-task-giorni")

        # ── Manuale: categorie della casa, mappa automatica, persone, Google Contatti ──
        step[0] = "manuale"
        # Google Contatti finto: il numero di Giulia si cambia a metà prova per vedere l'aggiornamento.
        google = {"giulia": "333 1234567"}
        letture = [0]
        def people(r):
            letture[0] += 1
            assert r.request.headers.get("authorization") == "Bearer token-finto", r.request.headers
            r.fulfill(status=200, content_type="application/json", body=json.dumps({"connections": [
                {"resourceName": "people/c1", "names": [{"displayName": "Giulia Bianchi"}], "phoneNumbers": [{"value": google["giulia"]}], "organizations": [{"name": "Circolo"}]},
                {"resourceName": "people/c2", "names": [{"displayName": "Marco"}], "emailAddresses": [{"value": "marco@example.com"}], "phoneNumbers": [{"value": "333 5550000"}]},
                {"resourceName": "people/c3", "names": [{"displayName": "Giuseppe Verdi"}], "nicknames": [{"value": "Beppe"}], "phoneNumbers": [{"value": "+39 347 0000000"}]},
                {"resourceName": "people/c4", "names": [{"displayName": "Anna Rossetti"}], "nicknames": [{"value": "Ani"}]},
            ]}))
        pg.route("https://people.googleapis.com/**", people)
        # Google Calendar finto: quattro calendari (il personale, la casa, la band in sola lettura, l'associazione),
        # eventi in memoria per calendario (GET/POST/PATCH/DELETE, move). Nella band le prove di domani e un concerto
        # a cui Mattia è invitato, che compare anche nel suo personale (stesso iCalUID); nel personale anche un invito.
        import datetime as _dt
        domani = (_dt.date.today() + _dt.timedelta(days=1)).isoformat()
        CAL_MIO, CAL_CASA, CAL_BAND, CAL_ASS = "mattia@example.com", "casa@group.calendar.google.com", "band@group.calendar.google.com", "ass@group.calendar.google.com"
        concerto = {"summary": "Concerto al circolo", "iCalUID": "concerto@band", "start": {"dateTime": f"{domani}T22:00:00Z"}, "end": {"dateTime": f"{domani}T23:30:00Z"}, "status": "confirmed"}
        cal = {"eventi": {
            CAL_MIO: {
                "inv1": {"id": "inv1", "summary": "Cena da Giulia", "iCalUID": "inv1@g", "start": {"dateTime": f"{domani}T19:00:00Z"}, "end": {"dateTime": f"{domani}T21:00:00Z"}, "organizer": {"email": "giulia@example.com"}, "htmlLink": "https://calendar.google.com/event?eid=inv1", "status": "confirmed"},
                "conc": {**concerto, "id": "conc", "organizer": {"email": CAL_BAND}, "htmlLink": "https://calendar.google.com/event?eid=conc"},
            },
            CAL_CASA: {},
            CAL_BAND: {
                "prove": {"id": "prove", "summary": "Prove con la band", "iCalUID": "prove@band", "location": "Sala prove", "start": {"dateTime": f"{domani}T18:00:00Z"}, "end": {"dateTime": f"{domani}T20:00:00Z"}, "organizer": {"email": CAL_BAND, "self": True}, "htmlLink": "https://calendar.google.com/event?eid=prove", "status": "confirmed"},
                "conc": {**concerto, "id": "conc", "organizer": {"email": CAL_BAND, "self": True}, "htmlLink": "https://calendar.google.com/event?eid=conc"},
            },
            CAL_ASS: {},
        }, "n": 0, "letti": []}
        from urllib.parse import unquote, urlparse, parse_qs
        def calendar(r):
            req = r.request
            assert req.headers.get("authorization") == "Bearer token-finto", req.headers
            url = req.url
            if "/users/me/calendarList" in url:
                r.fulfill(status=200, content_type="application/json", body=json.dumps({"items": [
                    {"id": CAL_MIO, "summary": CAL_MIO, "primary": True, "accessRole": "owner"},
                    {"id": CAL_CASA, "summary": "Casa", "accessRole": "owner", "backgroundColor": "#f6bf26"},
                    {"id": CAL_BAND, "summary": "Band", "accessRole": "reader"},
                    {"id": CAL_ASS, "summary": "Associazione", "accessRole": "writer"},
                ]}))
                return
            parti = urlparse(url).path.split("/calendars/", 1)[1].split("/")
            cid = unquote(parti[0])
            assert parti[1] == "events", url
            eventi = cal["eventi"][cid]
            eid = unquote(parti[2]) if len(parti) > 2 else None
            if req.method == "GET" and eid:  # un evento solo (le modifiche proposte da Chiedi lo rileggono)
                r.fulfill(status=200, content_type="application/json", body=json.dumps(eventi[eid])) if eid in eventi else r.fulfill(status=404, body="{}")
            elif req.method == "GET":
                cal["letti"].append(cid)
                r.fulfill(status=200, content_type="application/json", body=json.dumps({"items": list(eventi.values())}))
            elif req.method == "POST" and len(parti) > 3 and parti[3] == "move":
                verso = parse_qs(urlparse(url).query)["destination"][0]
                e = eventi.pop(eid)
                cal["eventi"][verso][eid] = e
                r.fulfill(status=200, content_type="application/json", body=json.dumps(e))
            elif req.method == "POST":
                assert cid in (CAL_MIO, CAL_CASA), f"l'app scrive solo nella casa e nel personale, non in {cid}"
                cal["n"] += 1
                e = {**json.loads(req.post_data), "id": f"ev{cal['n']}", "iCalUID": f"ev{cal['n']}@google.com", "htmlLink": f"https://calendar.google.com/event?eid=ev{cal['n']}", "creator": {"email": "mattia@example.com", "self": True}, "organizer": {"email": cid, "self": True}, "status": "confirmed"}
                eventi[e["id"]] = e
                r.fulfill(status=200, content_type="application/json", body=json.dumps(e))
            elif req.method == "PATCH":
                e = eventi[eid]
                for k, v in json.loads(req.post_data).items():
                    e[k] = {kk: vv for kk, vv in v.items() if vv is not None} if isinstance(v, dict) else v
                r.fulfill(status=200, content_type="application/json", body=json.dumps(e))
            elif req.method == "DELETE":
                del eventi[eid]
                r.fulfill(status=204, body="")
        pg.route("https://www.googleapis.com/calendar/**", calendar)
        # Google Drive finto: tre file, ricerca per nome.
        drive_files = [
            {"id": "doc1", "name": "Programma allenamenti tennis", "mimeType": "application/vnd.google-apps.document", "webViewLink": "https://docs.google.com/document/d/doc1", "modifiedTime": "2026-10-20T10:00:00Z", "owners": [{"displayName": "Mattia"}]},
            {"id": "pdf1", "name": "Contratto caldaia", "mimeType": "application/pdf", "webViewLink": "https://drive.google.com/file/d/pdf1", "modifiedTime": "2026-09-01T10:00:00Z", "owners": [{"displayName": "Mattia"}]},
            {"id": "doc2", "name": "Appunti programma circolo", "mimeType": "application/vnd.google-apps.document", "webViewLink": "https://docs.google.com/document/d/doc2", "modifiedTime": "2026-10-01T10:00:00Z", "owners": [{"displayName": "Giulia"}]},
        ]
        def drive(r):
            req = r.request
            assert req.headers.get("authorization") == "Bearer token-finto", req.headers
            q = req.url
            import urllib.parse
            qs = urllib.parse.parse_qs(urllib.parse.urlparse(q).query).get("q", [""])[0]
            m = [x for x in drive_files if ("name contains" not in qs) or (qs.split("'")[1].lower() in x["name"].lower())]
            r.fulfill(status=200, content_type="application/json", body=json.dumps({"files": m}))
        pg.route("https://www.googleapis.com/drive/v3/files**", drive)
        # I Documenti Google aperti dall'app (22/11, «Apri come documento»): una pagina finta, senza rete
        ctx.route("https://docs.google.com/**", lambda r: r.fulfill(status=200, content_type="text/html", body="<p>Documento Google</p>"))
        menu(pg, "Manuale e rubrica")
        pg.wait_for_selector("h1 >> text=Manuale")
        pg.click("button.fab")
        pg.fill("#foglio input[placeholder='Nome']", "Ferramenta Rossi")
        pg.click("#foglio button.pillola >> text=Vernici e ferramenta")
        pg.fill("#foglio input[placeholder='Via, paese']", "Via Roma 3, Leccio")
        pg.fill("#foglio textarea", "Vernici, viti, consegna a domicilio")
        conferma(pg)
        pg.wait_for_selector(".riga >> text=Ferramenta Rossi")
        href = pg.locator(".riga", has_text="Ferramenta Rossi").locator("a[aria-label='Apri in Google Maps']").get_attribute("href")
        assert "Ferramenta%20Rossi%2C%20Via%20Roma%203" in href, href
        # Categoria nuova dal foglio
        pg.click("button.fab")
        pg.fill("#foglio input[placeholder='Nome']", "Bici Sport")
        pg.click("#foglio button.pillola >> text=Nuova")
        pg.fill("#foglio input[placeholder='Nuova categoria']", "ciclismo")
        pg.keyboard.press("Enter")
        pg.wait_for_selector("#foglio button.pillola.on >> text=Ciclismo")
        conferma(pg)
        pg.wait_for_selector(".riga >> text=Bici Sport")
        # Rinomina dalla gestione: la voce segue
        pg.click("button.pillola >> text=Negozi")
        pg.wait_for_selector(".fascia >> text=Ciclismo")
        pg.click("text=Gestisci le categorie")
        ultima = pg.locator("#foglio .riga input").last  # le categorie nuove vanno in fondo
        assert ultima.input_value() == "Ciclismo", ultima.input_value()
        ultima.fill("Biciclette")
        conferma(pg)
        pg.wait_for_selector(".fascia >> text=Biciclette")
        shot(pg, "5-manuale-negozi")
        # Persone: Marco c'è una volta sola, arrivato dai task
        pg.click("button.pillola >> text=Persone")
        pg.wait_for_selector(".riga >> text=Marco")
        assert pg.locator(".riga", has_text="Marco").count() == 1, "Marco una volta sola"
        # Google: si collega una volta dalla pagina Google (dal manuale ci si arriva da «Collega Google»),
        # passando dalla pagina di Google, e si torna sulla pagina Google; i contatti si aprono da lì.
        step[0] = "collega google"
        assert letture[0] == 0, "nessuna lettura prima del collegamento"
        pg.click("text=Collega Google")
        pg.wait_for_selector("h1 >> text=Google")
        pg.wait_for_selector("button.fab >> text=Collega")
        pg.wait_for_timeout(200)
        shot(pg, "5b-google-da-collegare")
        pg.click("button.fab >> text=Collega")
        pg.wait_for_selector(".blocco h3 >> text=mattia@example.com", timeout=8000)
        assert pg.url.endswith("/#/google"), pg.url
        pg.wait_for_selector("text=Scegli il calendario della casa")
        assert pg.locator(".riga", has_text="Cartelle dei progetti").locator("text=Una cartella per progetto").count() == 1, "permesso dei file dell'app (22/11)"
        pg.wait_for_timeout(200)
        shot(pg, "5b2-google")
        pg.click(".riga >> text=Contatti")
        pg.wait_for_selector("#foglio >> text=Collegato come mattia@example.com", timeout=8000)
        assert pg.url.endswith("/#/manuale"), pg.url
        pg.wait_for_selector("#foglio .riga >> text=Giulia Bianchi")
        assert "non collegata" in pg.locator("#foglio .riga", has_text="Marco").inner_text(), "Marco riconosciuto per nome"
        pg.fill("#foglio input[placeholder='Cerca tra i contatti']", "beppe")
        pg.wait_for_selector("#foglio .riga >> text=Giuseppe Verdi")
        assert pg.locator("#foglio .riga").count() == 1, "ricerca per soprannome"
        pg.fill("#foglio input[placeholder='Cerca tra i contatti']", "")
        pg.wait_for_timeout(200)
        shot(pg, "5c-contatti")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_timeout(200)
        assert pg.locator(".riga", has_text="Giulia").count() == 0, "in rubrica solo chi colleghi"
        step[0] = "manuale persone"
        # Scheda di Marco: i suoi task, e la mail per le bozze (prima un numero per le scorciatoie)
        pg.click(".riga >> text=Marco")
        pg.wait_for_selector("#foglio >> text=Task con questa persona")
        assert pg.locator("#foglio .riga").count() == 2, "due task aperti con Marco"
        pg.fill("#foglio input[type='email']", "marco@example.com")
        pg.wait_for_timeout(300)
        shot(pg, "6-persona")
        conferma(pg)
        # «Chiedere le chiavi» non dice di chiamare: niente scorciatoia; un task «Chiamare Marco» sì
        pg.click(".schede a[href='#/task']")
        pg.click("button.fab")
        pg.fill("#foglio input[placeholder=\"Cosa c'è da fare\"]", "Chiamare Marco per la sala")
        # Marco è in rubrica senza numero e in Google con il numero: un solo suggerimento, che lo collega
        pg.fill("#foglio input[placeholder='Scrivi un nome']", "marco")
        pg.wait_for_selector("#foglio button.pillola:not(.on) >> text=Marco")
        assert pg.locator("#foglio button.pillola:not(.on):not(.pillola--accento)", has_text="Marco").count() == 1, "Marco una volta sola"
        pg.keyboard.press("Enter")
        pg.keyboard.press("Enter")
        pg.wait_for_selector(".riga >> text=Chiamare Marco per la sala")
        tel = pg.locator(".riga", has_text="Chiamare Marco per la sala").locator("a.tondo")
        assert tel.get_attribute("href") == "tel:3335550000", tel.get_attribute("href")
        rubrica = pg.evaluate("""() => JSON.parse(sessionStorage.getItem('finto.firestore')).store.find(([c]) => c === 'manual_entries')[1].map(([, d]) => d)""")
        marchi = [d for d in rubrica if d.get("name") == "Marco"]
        assert len(marchi) == 1 and marchi[0].get("googleId") == "people/c2", marchi
        assert pg.locator(".riga", has_text="Chiedere le chiavi").locator("a.tondo").count() == 0
        pg.click(".riga >> text=Chiamare Marco per la sala")
        wa = pg.locator("#foglio a.pillola", has_text="WhatsApp").get_attribute("href")
        assert wa == "https://wa.me/393335550000", wa
        pg.wait_for_timeout(250)
        shot(pg, "6b-task-contatti")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_timeout(200)

        # Una persona da Google mentre scrivi il nome: entra in rubrica collegata, col numero di Google
        step[0] = "task con contatto google"
        pg.click("button.fab")
        pg.fill("#foglio input[placeholder=\"Cosa c'è da fare\"]", "Chiamare Giulia per le chiavi")
        pg.fill("#foglio input[placeholder='Scrivi un nome']", "giu")
        pg.wait_for_selector("#foglio button.pillola:not(.on) >> text=Giulia Bianchi")
        assert pg.locator("#foglio button.pillola:not(.on)", has_text="Giuseppe Verdi").count() == 1
        pg.wait_for_timeout(150)
        shot(pg, "6c-task-google")
        pg.click("#foglio button.pillola:not(.on) >> text=Giulia Bianchi")
        pg.keyboard.press("Enter")  # campo vuoto: salva
        pg.wait_for_selector(".riga >> text=Chiamare Giulia per le chiavi")
        tel = pg.locator(".riga", has_text="Chiamare Giulia per le chiavi").locator("a.tondo")
        assert tel.get_attribute("href") == "tel:3331234567", tel.get_attribute("href")

        # Nel manuale: Giulia collegata, recapiti in sola lettura; un numero cambiato in Google arriva da solo
        step[0] = "persona collegata"
        menu(pg, "Manuale e rubrica")
        pg.wait_for_selector(".riga >> text=Giulia Bianchi")
        pg.click(".riga >> text=Giulia Bianchi")
        pg.wait_for_selector("#foglio .nota-campo >> text=Da Google Contatti")
        assert pg.locator("#foglio input[type='tel']").get_attribute("readonly") is not None, "numero in sola lettura"
        assert pg.input_value("#foglio input[type='tel']") == "333 1234567"
        assert pg.input_value("#foglio textarea") == "Circolo", "azienda nelle note"
        pg.wait_for_timeout(200)
        shot(pg, "6d-persona-google")
        pg.click("#foglio button[aria-label='Indietro']")
        google["giulia"] = "333 7654321"
        pg.reload()
        pg.wait_for_selector(".riga >> text=333 7654321", timeout=8000)
        # Persona nuova dal manuale: il nome cerca tra i contatti
        pg.click("button.fab")
        pg.fill("#foglio input[placeholder='Nome']", "bep")
        pg.wait_for_selector("#foglio button.pillola >> text=Giuseppe Verdi")
        pg.click("#foglio button.pillola >> text=Giuseppe Verdi")
        assert pg.input_value("#foglio input[placeholder='Nome']") == "Giuseppe Verdi"
        assert pg.input_value("#foglio input[type='tel']") == "+39 347 0000000"
        conferma(pg)
        pg.wait_for_selector(".riga >> text=Giuseppe Verdi")
        pg.wait_for_timeout(200)
        shot(pg, "7-manuale-persone")

        # ── Diario: il + apre la nota; una nota diventa subito un task ──
        step[0] = "diario"
        pg.click(".schede a[href='#/diario']")
        pg.click("button.fab")
        pg.fill("#foglio textarea", "Chiamare l'idraulico")
        pg.click("#foglio button.pillola >> text=Task")
        pg.wait_for_selector("#foglio h2 >> text=Nuovo task")
        assert pg.locator("#foglio input.linea-input").first.input_value() == "Chiamare l'idraulico"
        pg.wait_for_timeout(150)
        # Testo già scritto: niente tastiera all'apertura (31/10); toccando il campo, Invio salva.
        assert pg.evaluate("!/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)"), "task dalla nota aperto senza tastiera"
        pg.click("#foglio input.linea-input")
        pg.keyboard.press("Enter")
        pg.wait_for_timeout(200)
        assert not pg.is_visible("#foglio"), "task salvato con Invio"
        pg.click("button.fab")
        pg.fill("#foglio textarea", "Devo preparare l'assemblea del circolo entro venerdì con Marco, scrivergli una mail. Comprare lampadine.")
        pg.wait_for_timeout(300)
        shot(pg, "8-nota")
        conferma(pg)
        pg.wait_for_selector(".azione >> text=Comprare lampadine", timeout=6000)
        pg.wait_for_timeout(300)
        shot(pg, "9-diario")
        pg.wait_for_selector(".voce-nota .lezione__ora >> text=· Sonnet")  # il modello che ha letto la nota
        pg.wait_for_selector(".lezione__titolo >> text=Assemblea del circolo con Marco")  # il titolo scritto dall'AI
        mailto = pg.locator(".azione a.pillola", has_text="Apri nella mail").get_attribute("href")
        assert mailto.startswith("mailto:marco%40example.com"), mailto
        # Le azioni come le righe delle altre sezioni (7/11): il giorno a sinistra, il titolo da solo, l'importo a destra
        assemblea = pg.locator(".azione").filter(has=pg.locator(".azione__titolo", has_text="Preparare l'assemblea"))
        assert assemblea.locator(".riga__giorno b").inner_text() == "30" and assemblea.locator(".azione__titolo").inner_text() == "Preparare l'assemblea", assemblea.inner_text()
        assert pg.locator(".azione", has_text="Comprare lampadine").locator(".riga__giorno b").count() == 0, "senza giorno, l'icona del tipo"
        pg.wait_for_timeout(200)
        shot(pg, "8b-azioni")
        assemblea.locator("button.sì").click()
        pg.wait_for_timeout(400)
        pg.locator(".azione", has_text="Comprare lampadine").locator("button.sì").click()
        pg.wait_for_timeout(400)
        # L'evento proposto: senza il calendario della casa la conferma non passa e la proposta resta
        assert "tutto il giorno" not in pg.locator(".azione", has_text="Cena con i Rossi").inner_text()
        pg.locator(".azione", has_text="Cena con i Rossi").locator("button.sì").click()
        pg.wait_for_selector("text=Scegli prima il calendario della casa")
        pg.wait_for_timeout(400)
        assert pg.locator(".azione").count() == 2, "restano la bozza e l'evento"
        pg.click(".schede a[href='#/task']")
        pg.click("button.pillola >> text=Tutti")
        pg.wait_for_selector(".riga >> text=Preparare l'assemblea")
        pg.wait_for_selector(".riga >> text=Chiamare l'idraulico")
        assert pg.locator("button.pillola", has_text="Circolo").count() == 1, "il progetto non deve duplicarsi"
        assert "Marco" in pg.locator(".riga", has_text="Preparare l'assemblea").inner_text()
        menu(pg, "Manuale e rubrica")
        pg.click("button.pillola >> text=Persone")
        pg.wait_for_selector(".riga >> text=Giulia Bianchi")
        assert pg.locator(".riga", has_text="Marco").count() == 1, "la proposta non deve duplicare Marco"
        pg.click(".schede a[href='#/lista']")
        pg.wait_for_selector(".tessera >> text=Lampadine")

        # ── Titolo e persone: l'AI intitola la nota e mette le persone nominate (rubrica o Google Contatti) ──
        step[0] = "titolo e persone"
        pg.click(".schede a[href='#/diario']")
        pg.click("button.fab")
        pg.fill("#foglio textarea", "Oggi al circolo si parlava di smartphone e adolescenti: non toglierli, ma insegnare a usarli. Ani Rossetti vorrebbe organizzare dei big talk, ne parlo con Giulia.")
        conferma(pg)
        riga = pg.locator(".voce-nota", has=pg.locator(".lezione__titolo", has_text="Smartphone e adolescenti"))
        riga.wait_for(timeout=6000)
        riga.locator(".persona >> text=Anna Rossetti").wait_for()
        assert riga.locator(".persona >> text=Giulia Bianchi").count() == 1, "Giulia, in rubrica"
        assert riga.locator(".lezione__giorno small").inner_text().lower() == "oggi"
        pg.evaluate("window.scrollTo(0, 0)")
        pg.wait_for_timeout(300)
        shot(pg, "9b-diario-persone")
        # Il foglio di lettura: dal 14/11 ogni persona porta alle sue note nel Diario (da lì la scheda in rubrica, o
        # Google Contatti per Anna, che in rubrica non entra da sola)
        riga.locator("button.lezione").click()
        pg.wait_for_selector("#foglio h2 >> text=Smartphone e adolescenti")
        assert pg.locator("#foglio .lettura__persone button.pillola", has_text="Anna Rossetti").get_attribute("title") == "Note con Anna Rossetti"
        assert pg.locator("#foglio .lettura__persone button.pillola", has_text="Giulia Bianchi").count() == 1
        pg.wait_for_timeout(150)
        shot(pg, "9c-nota-lettura")
        # Modifica: titolo e persone cambiati a mano restano anche rianalizzando
        conferma(pg)
        pg.wait_for_selector("#foglio h2 >> text=Nota")
        assert pg.locator("#foglio input.nota__titolo-campo").input_value() == "Smartphone e adolescenti"
        pg.fill("#foglio input.nota__titolo-campo", "Big talk al circolo")
        pg.click("#foglio button[aria-label='Togli Anna Rossetti']")
        pg.wait_for_timeout(150)
        shot(pg, "9d-nota-modifica")
        conferma(pg)
        riga = pg.locator(".voce-nota", has=pg.locator(".lezione__titolo", has_text="Big talk al circolo"))
        riga.wait_for()
        assert riga.locator(".persona >> text=Anna Rossetti").count() == 0
        riga.locator("button.lezione").click()
        pg.click("#foglio button >> text=Rianalizza")
        pg.wait_for_timeout(800)
        assert riga.locator(".lezione__titolo").inner_text() == "Big talk al circolo", "il titolo scritto a mano resta"
        assert riga.locator(".persona >> text=Anna Rossetti").count() == 0, "le persone corrette a mano restano"
        assert riga.locator(".persona >> text=Giulia Bianchi").count() == 1
        # Telefono bloccato durante l'analisi (7/11, Mattia): la risposta si perde ma il server finisce. La riga dice
        # «Analizzo…» (stato scritto dal server sulla nota), non «non analizzata»; nel foglio niente seconda analisi;
        # quando il server ha finito l'esito compare da solo.
        pg.evaluate("sessionStorage.setItem('finto.analisi.persa', '1'); sessionStorage.setItem('finto.analisi.ritardo', '2500')")
        riga.locator("button.lezione").click()
        pg.click("#foglio button >> text=Rianalizza")
        pg.wait_for_selector("text=l'analisi continua")
        pg.wait_for_timeout(300)
        assert riga.locator(".lezione__stato", has_text="Analizzo").count() == 1, riga.inner_text()
        assert riga.locator(".lezione__stato--errore").count() == 0, "non è «non analizzata»"
        riga.locator("button.lezione").click()
        rian = pg.locator("#foglio .foglio__barra button", has_text="Analizzo")
        assert rian.count() == 1 and rian.is_disabled(), "in analisi: niente seconda analisi"
        shot(pg, "9e-analisi-in-corso")
        pg.click("#foglio button[aria-label='Indietro']")
        riga.locator(".lezione__stato", has_text="Analizzo").wait_for(state="detached", timeout=5000)
        assert riga.locator(".lezione__stato--errore").count() == 0
        nid = riga.get_attribute("data-id")
        assert pg.evaluate(f"window.__finto.coll('journal_entries').get('{nid}').analisi.stato") == "fatta"
        # Un'analisi rimasta «in corso» oltre il tempo massimo (funzione interrotta) torna «non analizzata»
        pg.evaluate(f"""() => {{ const n = window.__finto.coll('journal_entries').get('{nid}');
          n.analyzed = false; n.analisi = {{ stato: 'in_corso', inizio: new Date(Date.now() - 340e3) }}; window.__finto.notify(); }}""")
        riga.locator(".lezione__stato--errore").wait_for(timeout=3000)
        pg.evaluate("sessionStorage.removeItem('finto.analisi.ritardo')")
        riga.locator("button.lezione").click()
        pg.click("#foglio button >> text=Analizza")
        riga.locator(".lezione__stato--errore").wait_for(state="detached", timeout=3000)
        assert pg.evaluate(f"window.__finto.coll('journal_entries').get('{nid}').analyzed") is True
        # Una nota nuova con il titolo scritto da te: l'AI non lo cambia
        pg.click("button.fab")
        pg.fill("#foglio input.nota__titolo-campo", "Idee per il giardino")
        pg.keyboard.press("Enter")
        assert pg.evaluate("document.activeElement === document.querySelector('#foglio textarea')"), "Invio nel titolo porta al testo"
        pg.keyboard.type("Spostare il rosmarino vicino al muro")
        conferma(pg)
        pg.wait_for_timeout(800)
        assert pg.locator(".lezione__titolo >> text=Idee per il giardino").count() == 1

        # ── Foto nelle note (4/11, richiesta di Mattia): dal foglio della nota «Aggiungi foto»; nell'elenco la
        # fotocamera col numero, nel foglio di lettura la striscia delle miniature, il tocco apre la foto intera ──
        step[0] = "foto nelle note"
        riga = pg.locator(".voce-nota", has=pg.locator(".lezione__titolo", has_text="Idee per il giardino"))
        riga.locator("button.lezione").click()
        pg.wait_for_selector("#foglio h2 >> text=Idee per il giardino")
        assert pg.locator("#foglio .foto-striscia").count() == 0, "senza foto niente striscia"
        conferma(pg)  # Modifica
        pg.wait_for_selector("#foglio h2 >> text=Nota")
        # «Scatta» apre la fotocamera (campo con capture, una foto), «Galleria» il selettore (più foto)
        assert pg.get_attribute("#foglio input[aria-label='Scatta una foto']", "capture") == "environment"
        assert pg.get_attribute("#foglio input[aria-label='Scegli le foto']", "capture") is None
        pg.set_input_files("#foglio input[aria-label='Scegli le foto']", [os.path.join(HERE, "finto", "foto.jpg")])
        pg.wait_for_selector("#foglio .foto-striscia--scelta .foto-striscia__foto img")
        pg.set_input_files("#foglio input[aria-label='Scatta una foto']", [os.path.join(HERE, "finto", "foto-alta.jpg")])
        pg.wait_for_selector("#foglio .foto-striscia--scelta .foto-striscia__foto img >> nth=1")
        assert pg.locator("#foglio .foto-striscia__foto").count() == 2
        pg.wait_for_timeout(150)
        shot(pg, "9e-nota-foto-scelta")
        conferma(pg)
        riga.locator(".lezione__foto >> text=2").wait_for(timeout=4000)
        riga.locator("button.lezione").click()
        pg.wait_for_selector("#foglio h2 >> text=Idee per il giardino")
        pg.wait_for_selector("#foglio .foto-striscia__foto img >> nth=1")
        larghezze = pg.eval_on_selector_all("#foglio .foto-striscia__foto", "ns => ns.map((n) => n.getBoundingClientRect().width)")
        assert larghezze[0] > larghezze[1], f"miniature con le proporzioni delle foto: {larghezze}"
        pg.wait_for_timeout(150)
        shot(pg, "9f-nota-foto-lettura")
        pg.click("#foglio .foto-striscia__foto >> nth=0")
        pg.wait_for_selector(".visore img")
        pg.wait_for_timeout(150)
        shot(pg, "9g-nota-foto-intera")
        pg.click(".visore")
        assert pg.locator(".visore").count() == 0, "il visore si chiude al tocco"
        assert pg.is_visible("#foglio"), "il foglio di lettura resta"
        # Togliere una foto dal foglio della nota
        conferma(pg)
        pg.wait_for_selector("#foglio .foto-striscia--scelta .foto-striscia__foto img")
        pg.click("#foglio .foto-striscia__togli >> nth=0")
        assert pg.locator("#foglio .foto-striscia__foto").count() == 1
        conferma(pg)
        pg.wait_for_timeout(400)
        assert riga.locator(".lezione__foto").count() == 1 and "2" not in riga.locator(".lezione__foto").inner_text(), "resta una foto, senza numero"
        assert pg.evaluate("[...window.__finto.coll('journal_photos').values()].length") == 1, "la foto tolta non resta in journal_photos"
        menu(pg, "Manuale e rubrica")
        pg.click("button.pillola >> text=Persone")
        pg.wait_for_selector(".riga >> text=Giulia Bianchi")
        assert pg.locator(".riga", has_text="Anna Rossetti").count() == 0, "una persona nominata non entra in rubrica"

        # ── Diario per progetto: Tennis con istruzioni, riepilogo sotto la nota, trascrizione ripiegata ──
        step[0] = "diario per progetto"
        pg.click(".schede a[href='#/task']")
        pg.click("button.pillola >> text=Progetto")
        pg.fill("#foglio input[placeholder='Nome del progetto']", "Tennis")
        pg.fill("#foglio textarea", "Riassumi cosa mi ha insegnato il maestro e cosa ricordare.")
        # Le istruzioni si dettano come una nota: la trascrizione si aggiunge al campo
        pg.click("#foglio button[aria-label='Registra le istruzioni']")
        ferma_istr = pg.locator("#foglio button[aria-label='Ferma la registrazione']")
        ferma_istr.wait_for(timeout=4000)
        pg.wait_for_timeout(1300)
        ferma_istr.click()
        pg.wait_for_function("document.querySelector('#foglio textarea').value.includes('split step')", timeout=8000)
        assert pg.locator("#foglio textarea").input_value().startswith("Riassumi cosa mi ha insegnato il maestro e cosa ricordare.\n\n"), "si aggiunge a quello scritto"
        pg.evaluate("sessionStorage.removeItem('finto.trascrizioni')")
        assert pg.locator("#foglio .colore").count() == 12, "undici colori e nessuno"
        pg.click("#foglio .colore[data-colore='giallo']")
        assert pg.locator("#foglio .colore[data-colore='giallo'][aria-pressed='true']").count() == 1
        pg.wait_for_timeout(150)
        shot(pg, "15-progetto-istruzioni")
        conferma(pg)
        pg.wait_for_selector("button.pillola.on >> text=Tennis")
        # La cartella su Drive del progetto nuovo (22/11): chiesta da sola, perché Google è collegato con la spunta dei file dell'app
        pg.wait_for_function("JSON.parse(sessionStorage.getItem('finto.cartelle') || '[]').some((c) => c.azione === 'crea')", timeout=4000)
        pg.click("button.btn--piatto >> text=Diario")
        pg.wait_for_selector(".schede a[aria-current='page'][href='#/diario']")
        pg.wait_for_selector("button.pillola.on >> text=Tennis")
        pg.wait_for_selector("text=Nessuna nota in questo progetto")
        assert pg.locator("button.pillola >> text=Circolo").count() == 0, "Circolo senza note né istruzioni: niente filtro"
        pg.click("button.fab")
        pg.wait_for_selector("#foglio button.pillola.on >> text=Tennis")  # progetto già scelto dal filtro
        pg.fill("#foglio textarea", "oggi il maestro mi ha fatto lavorare sul dritto, chiudere prima la spalla, e sul rovescio a due mani con i piedi più larghi. devo comprare le corde")
        conferma(pg)
        # Nel Diario la nota è una riga come le lezioni: titolo dell'AI, anteprima dal riepilogo, temi
        pg.wait_for_selector(".lezione__titolo >> text=Spalla chiusa sul dritto", timeout=6000)
        riga = pg.locator(".voce-nota", has_text="Spalla chiusa sul dritto")
        # La copia leggibile su Drive (22/11): qualche secondo dopo, l'app la chiede per il progetto della nota
        tennis_id = pg.evaluate("[...window.__finto.coll('projects')].find(([, p]) => p.name === 'Tennis')[0]")
        pg.wait_for_function(f"JSON.parse(sessionStorage.getItem('finto.cartelle') || '[]').some((c) => c.azione === 'copia' && c.projectId === '{tennis_id}')", timeout=9000)
        assert pg.evaluate(f"!!window.__finto.coll('projects').get('{tennis_id}').copiaRichiesta"), "la richiesta di copia resta sul progetto"
        assert "Dritto: chiudere prima la spalla" in riga.locator(".lezione__anteprima").inner_text(), "anteprima dal riepilogo"
        assert riga.locator(".lezione__temi .etichetta >> text=Dritto").count() == 1
        assert pg.locator("text=oggi il maestro").count() == 0, "il testo si legge solo aprendo la nota"
        assert riga.locator(".azione >> text=Comprare le corde nuove").count() == 1, "le azioni restano proposte, sotto la riga"
        pg.wait_for_timeout(250)
        shot(pg, "16-tennis-riepilogo")
        # Toccandola: foglio di lettura con il riepilogo e la trascrizione ripiegata
        riga.locator("button.lezione").click()
        pg.wait_for_selector("#foglio .lezione__riepilogo h4 >> text=Cosa ho imparato")
        assert pg.locator("#foglio .lezione__riepilogo b >> text=chiudere prima").count() == 1, "grassetto nel riepilogo"
        assert pg.locator("#foglio .nota__testo--trascrizione").is_hidden(), "trascrizione ripiegata"
        pg.click("#foglio button.nota__apri")
        pg.wait_for_selector("#foglio .nota__testo--trascrizione >> text=oggi il maestro")
        pg.wait_for_timeout(150)
        shot(pg, "16b-tennis-trascrizione")
        # Il riepilogo si corregge toccandolo: foglio della nota con il cursore lì (31/10; prima si passava da Modifica)
        tocca_testo(pg, "#foglio .lezione__riepilogo", "chiudere prima")
        pg.wait_for_selector("#foglio label >> text=Riepilogo")
        c = cursore(pg)
        assert c["fuoco"] and dentro(c, "chiudere prima") and "**" in c["valore"], f"cursore nel riepilogo, sul grassetto toccato: {c}"
        r = pg.locator("#foglio .campo textarea")
        assert "Cosa ho imparato" in r.input_value(), r.input_value()
        r.fill(r.input_value() + "\n- Servizio: lancio più avanti")
        pg.wait_for_timeout(150)
        shot(pg, "17-tennis-nota")
        conferma(pg)
        pg.wait_for_timeout(300)
        riga.locator("button.lezione").click()
        pg.wait_for_selector("#foglio .lezione__riepilogo li >> text=Servizio: lancio più avanti")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_timeout(300)
        # Il task proposto finisce nel progetto Tennis
        pg.locator(".azione", has_text="Comprare le corde nuove").locator("button.sì").click()
        pg.wait_for_timeout(300)
        # La sintesi del progetto è una proposta: si legge ripiegata, poi la spunta la mette nel progetto
        prop = pg.locator(".azione", has_text="Prima sintesi di Tennis")
        assert prop.locator(".sintesi-proposta").is_hidden(), "la sintesi proposta parte ripiegata"
        prop.locator("button.nota__apri").click()
        pg.wait_for_selector(".sintesi-proposta h4 >> text=Rovescio a due mani")
        pg.wait_for_timeout(150)
        shot(pg, "17b-tennis-sintesi-proposta")
        prop.locator("button.sì").click()
        pg.wait_for_timeout(300)
        assert pg.locator(".azione", has_text="Prima sintesi di Tennis").count() == 0, "la proposta confermata sparisce"
        # ── Pagina del progetto: Sintesi per temi, Lezioni con titolo, Da fare ──
        step[0] = "pagina del progetto"
        pg.click("button.btn--piatto >> text=Pagina del progetto")
        pg.wait_for_selector("#page-title >> text=Tennis")
        # In testata «Drive» apre la cartella del progetto (22/11)
        drive = pg.locator(".progetto__riga a[aria-label='Apri la cartella su Drive']")
        drive.wait_for(timeout=4000)
        assert drive.get_attribute("href") == "https://drive.google.com/drive/folders/cartella-" + pg.evaluate("[...window.__finto.coll('projects')].find(([, p]) => p.name === 'Tennis')[0]"), drive.get_attribute("href")
        assert drive.get_attribute("target") == "_blank"
        pg.wait_for_selector("html[data-colore='giallo'] .pagina-progetto")
        pg.wait_for_selector(".tema__nome >> text=Dritto")
        assert pg.locator(".tema", has_text="Dritto").locator(".tema__stato--bene >> text=migliora").count() == 1, "stato del tema"
        assert "1 nota" in pg.locator(".tema", has_text="Dritto").inner_text(), "la nota è collegata al tema"
        assert pg.locator(".tema", has_text="Da provare").locator(".meta").count() == 0, "tema senza lezioni"
        pg.click(".tema__testa >> text=Dritto")
        pg.wait_for_selector(".tema--aperto .tema__corpo li >> text=Chiudere la spalla")
        # Rubriche come etichette con l'elenco sotto, non come voci dello stesso elenco
        corpo = pg.locator(".tema--aperto .tema__corpo")
        assert corpo.locator("h5").all_text_contents() == ["Acquisito", "In lavorazione"], corpo.locator("h5").all_text_contents()
        assert corpo.locator("li >> text=Acquisito").count() == 0, "«Acquisito:» non è una voce"
        assert corpo.locator("ul").count() == 2 and corpo.locator("li").count() == 3, "due elenchi sotto le due rubriche"
        pg.wait_for_timeout(200)
        shot(pg, "17c-progetto-sintesi")
        # La sintesi come Documento Google (22/11): la finestra si apre al tocco e riceve il documento quando è pronto
        with ctx.expect_page() as nuova:
            pg.click("button.btn--piatto >> text=Apri come documento")
        nuova.value.wait_for_url(f"https://docs.google.com/document/d/doc-{tennis_id}-sintesi/edit", timeout=5000)
        nuova.value.close()
        # Toccando il testo della sintesi si scrive lì
        tocca_testo(pg, ".tema--aperto .tema__corpo", "Mano sinistra per la distanza")
        pg.wait_for_selector("#foglio >> text=Sintesi di Tennis")
        c = cursore(pg)
        assert c["fuoco"] and dentro(c, "Mano sinistra per la distanza"), f"cursore sulla voce toccata della sintesi: {c}"
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_timeout(300)
        # Dal tema alla lezione: foglio di lettura con riepilogo e trascrizione ripiegata
        pg.click(".tema--aperto .tema__lezioni button.pillola")
        pg.wait_for_selector("#foglio >> text=Spalla chiusa sul dritto")
        # Anche la nota, dal suo foglio di lettura (22/11)
        nota_id = pg.evaluate("[...window.__finto.coll('journal_entries')].find(([, n]) => n.titolo === 'Spalla chiusa sul dritto, piedi larghi sul rovescio')[0]")
        with ctx.expect_page() as nuova:
            pg.click("#foglio button >> text=Apri come documento")
        nuova.value.wait_for_url(f"https://docs.google.com/document/d/doc-{tennis_id}-{nota_id}/edit", timeout=5000)
        nuova.value.close()
        assert pg.locator("#foglio .lezione__riepilogo h4 >> text=Cosa ho imparato").count() == 1
        assert pg.locator("#foglio .nota__testo--trascrizione").is_hidden()
        pg.click("#foglio button.nota__apri")
        pg.wait_for_selector("#foglio .nota__testo--trascrizione >> text=oggi il maestro")
        pg.wait_for_timeout(150)
        shot(pg, "17d-progetto-lezione")
        pg.click("#foglio .btn--conferma")  # Modifica: apre il foglio della nota
        pg.wait_for_selector("#foglio label >> text=Riepilogo")
        r = pg.locator("#foglio .campo textarea")
        r.fill(r.input_value() + "\n- Servizio: lancio più avanti")
        conferma(pg)
        pg.wait_for_timeout(200)
        # Vista Note (prima «Lezioni», che valeva solo per il tennis): giorno grande, titolo, temi
        assert pg.locator("button.pillola >> text=Lezioni").count() == 0
        pg.click("button.pillola >> text=\"Note\"")
        pg.wait_for_selector(".lezione__titolo >> text=Spalla chiusa sul dritto")
        assert pg.locator(".lezione__temi .etichetta >> text=Rovescio a due mani").count() == 1
        # Una lezione passata: dal + con la data cambiata finisce in fondo, nel suo mese
        pg.click("button.fab")
        pg.wait_for_selector("#foglio textarea")
        pg.fill("#foglio textarea", "prima lezione, solo palleggio da fondo")
        assert pg.locator("#foglio button.pillola", has_text="Oggi").count() == 1
        pg.locator("#foglio input[type=date]").evaluate("i => { i.value = '2026-09-29'; i.dispatchEvent(new Event('change')); }")
        assert pg.locator("#foglio button.pillola", has_text="29 set").count() == 1, "la pillola mostra la data scelta"
        conferma(pg)
        pg.wait_for_selector(".fascia >> text=Settembre 2026")
        assert pg.locator(".lezione").count() == 2
        assert pg.locator(".lezione").last.locator(".lezione__giorno b").inner_text() == "29", "la nota retrodatata è in fondo, nel suo mese"
        assert pg.locator(".fascia").count() >= 1, "fascia del mese"
        pg.wait_for_timeout(200)
        shot(pg, "17e-progetto-lezioni")
        # Vista Da fare: il task confermato è qui
        pg.click("button.pillola >> text=Da fare")
        pg.wait_for_selector(".riga >> text=Comprare le corde nuove")
        # Sintesi corretta a mano dal suo foglio
        pg.click("button.pillola >> text=Sintesi")
        pg.click("button.btn--piatto >> text=Modifica la sintesi")
        pg.wait_for_selector("#foglio >> text=Sintesi di Tennis")
        t = pg.locator("#foglio textarea")
        assert "Piedi più larghi" in t.input_value()
        pg.wait_for_timeout(150)
        assert pg.evaluate("!/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)"), "sintesi aperta senza tastiera"
        t.fill(t.input_value() + "\n\n## Volée\n- Racchetta davanti")
        conferma(pg)
        pg.wait_for_selector(".tema__nome >> text=Volée")
        # Storico: la versione dell'AI è tra le versioni, si rilegge e si ripristina
        pg.click("button.btn--piatto >> text=Versioni")
        pg.wait_for_selector("#foglio .versione")
        assert pg.locator("#foglio .versione").count() == 1, "una versione precedente (quella dell'AI)"
        assert "dall'AI" in pg.locator("#foglio .versione__testa").inner_text()
        pg.click("#foglio .versione__testa")
        pg.wait_for_selector("#foglio .versione__testo h4 >> text=Dritto")
        assert pg.locator("#foglio .versione__testo h4 >> text=Volée").count() == 0, "la versione vecchia non ha Volée"
        pg.wait_for_timeout(150)
        shot(pg, "17f-sintesi-versioni")
        pg.click("#foglio button >> text=Ripristina questa versione")
        pg.wait_for_timeout(300)
        assert pg.locator(".tema__nome >> text=Volée").count() == 0, "ripristinata la versione senza Volée"
        pg.click("button.btn--piatto >> text=Versioni")
        pg.wait_for_selector("#foglio .versione")
        assert pg.locator("#foglio .versione").count() == 2, "l'attuale è finita nello storico"
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_timeout(200)
        # Documenti di Drive collegati al progetto: dal foglio del progetto si cerca per nome
        step[0] = "documenti del progetto"
        pg.click("button[aria-label='Modifica progetto']")
        pg.wait_for_selector("#foglio label >> text=Documenti da Drive")
        pg.wait_for_timeout(150)
        # Un progetto già scritto si apre senza tastiera (31/10, dal video di Mattia)
        assert pg.evaluate("!/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)"), "progetto aperto senza tastiera"
        pg.fill("#foglio input[placeholder='Cerca nel tuo Drive per nome']", "programma")
        pg.wait_for_selector("#foglio .etichetta-campo >> text=Risultati")
        pg.wait_for_selector("#foglio .riga >> text=Programma allenamenti tennis")
        assert pg.locator("#foglio .riga", has_text="Contratto caldaia").count() == 0, "la ricerca filtra per nome"
        pg.click("#foglio .riga >> text=Programma allenamenti tennis")
        pg.wait_for_selector("#foglio .riga >> text=l'agente ne legge il testo")
        pg.wait_for_timeout(150)
        shot(pg, "17g-progetto-documenti")
        conferma(pg)
        pg.wait_for_selector(".fascia >> text=Documenti")
        assert pg.locator("#view .riga a", has_text="Programma allenamenti tennis").get_attribute("href") == "https://docs.google.com/document/d/doc1"
        # Dal menu si torna alla pagina; il Diario del progetto dal pulsante
        menu(pg, "Tennis")
        pg.wait_for_selector("#page-title >> text=Tennis")
        pg.click("button.btn--piatto >> text=Diario")
        pg.wait_for_selector(".schede a[aria-current='page'][href='#/diario']")
        assert pg.locator("html[data-colore]").count() == 0, "fuori dalla pagina del progetto il colore se ne va"
        pg.wait_for_selector("button.pillola.on >> text=Tennis")
        pg.wait_for_selector(".lezione__titolo >> text=Spalla chiusa sul dritto")
        # Rianalisi di una nota già entrata nella sintesi: nessuna proposta, ma la nota lo dice
        lezione = pg.locator(".voce-nota").first  # la più recente: quella che ha proposto la sintesi
        assert lezione.locator(".lezione__stato--muto").count() == 0, "la nota che ha proposto la sintesi non dice «invariata»"
        lezione.locator("button.lezione").click()
        pg.click("#foglio button >> text=Rianalizza")
        lezione.locator(".lezione__stato--muto >> text=sintesi invariata").wait_for(timeout=6000)
        assert pg.locator(".azione", has_text="Sintesi di Tennis").count() == 0, "nessuna sintesi proposta"
        lezione.locator("button.lezione").click()
        pg.wait_for_selector("#foglio .nota__esito >> text=Sintesi del progetto invariata")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_timeout(200)
        shot(pg, "17h-sintesi-invariata")
        # In «Tutte» la nota porta il nome del progetto; le altre note restano
        pg.click("button.pillola >> text=Tutte")
        pg.wait_for_selector(".voce-nota .progetto >> text=Tennis")
        assert pg.locator(".voce-nota").count() >= 2, "in Tutte ci sono anche le altre note"
        # Etichetta del progetto e temi nel colore del progetto (Tennis giallo: testo #6E7A00)
        tennis = pg.locator(".voce-nota[data-colore='giallo']").first
        assert tennis.locator(".progetto").evaluate("e => getComputedStyle(e).color") == "rgb(110, 122, 0)", "etichetta gialla"
        assert tennis.locator(".lezione__temi .etichetta").first.evaluate("e => getComputedStyle(e).color") == "rgb(110, 122, 0)", "temi gialli"
        pg.wait_for_timeout(200)
        shot(pg, "18-diario-tutte")
        pg.click(".schede a[href='#/task']")
        pg.click("button.pillola >> text=Tennis")
        pg.wait_for_selector(".riga >> text=Comprare le corde nuove")
        assert pg.locator("button.pillola", has_text="Tennis").count() == 1, "il progetto non deve duplicarsi"
        assert pg.locator("button.btn--piatto", has_text="Progetto").filter(has_not_text="Modifica").count() == 1, "dai Task si va alla pagina del progetto"
        # Il filtro del Diario torna su Tutte per il resto della prova
        pg.click(".schede a[href='#/diario']")
        pg.click("button.pillola >> text=Tutte")

        # ── Cartella su Drive di un progetto nato prima del collegamento (22/11): un tocco su «Drive» la crea. Circolo non ha
        # istruzioni, quindi niente pagina del progetto: «Drive» sta nei Task, accanto a «Modifica progetto» ──
        step[0] = "cartella di un progetto che c'era"
        pg.click(".schede a[href='#/task']")
        pg.click("button.pillola >> text=Circolo")
        crea = pg.locator("#view .segmenti button[aria-label='Crea la cartella su Drive']")
        crea.wait_for(timeout=4000)
        assert pg.evaluate("document.documentElement.scrollWidth") <= 390, "la pagina sta nello schermo"
        pg.wait_for_timeout(150)
        shot(pg, "17i-progetto-senza-cartella")
        # Un rifiuto del server (spunta dei file dell'app non data): il messaggio, e la cartella resta da creare
        pg.evaluate("sessionStorage.setItem('finto.cartelle.errore', 'cartelle')")
        crea.click()
        pg.wait_for_selector("#toast >> text=Ricollega Google e lascia la spunta per i file creati dall'app")
        assert crea.count() == 1
        crea.click()
        pg.wait_for_selector("#toast >> text=Cartella su Drive: D&D/Circolo")
        pg.wait_for_selector("#view .segmenti a[aria-label='Apri la cartella su Drive']")
        pg.wait_for_timeout(150)
        shot(pg, "17j-progetto-cartella")
        pg.click(".schede a[href='#/diario']")
        pg.click("button.pillola >> text=Tutte")

        # ── Proposte da Drive (22/11, passo 3): un file della cartella di Tennis cambiato → nella pagina del progetto ──
        step[0] = "proposte da drive"
        pg.evaluate(f"""() => {{
          const F = window.__finto, hid = [...F.coll('households').keys()][0], pid = '{tennis_id}';
          const base = {{ ownerUid: 'uid-test', householdId: hid, visibility: 'private', source: 'drive', status: 'pending', sourceEntryId: null,
            projectId: pid, driveFile: {{ id: 'f9', nome: 'Programma allenamenti', link: 'https://docs.google.com/document/d/f9' }}, createdAt: new Date() }};
          F.coll('proposals').set('drive1', {{ ...base, kind: 'journal_entry', summary: 'Avanzamento da Drive: Programma aggiornato',
            payload: {{ projectId: pid, titolo: 'Programma aggiornato', text: 'Aggiunto il lavoro sul servizio in kick.', giorno: '2026-11-20', analizza: false,
              fonte: {{ tipo: 'drive', fileId: 'f9', nome: 'Programma allenamenti', link: 'https://docs.google.com/document/d/f9' }} }} }});
          F.coll('proposals').set('drive2', {{ ...base, kind: 'task', summary: 'Provare il servizio in kick',
            payload: {{ text: 'Provare il servizio in kick', due: '', project: 'Tennis', people: '', visibilita: 'private' }} }});
          F.notify();
        }}""")
        menu(pg, "Tennis")
        pg.wait_for_selector("#page-title >> text=Tennis")
        pg.wait_for_selector("#view .fascia >> text=Da confermare")
        da_drive = pg.locator("#view .azione", has_text="Programma aggiornato")
        assert "Nota · da Drive" in da_drive.locator(".testo > small").text_content(), da_drive.inner_text()
        assert "da «Programma allenamenti»" in da_drive.inner_text()
        assert "da «Programma allenamenti»" in pg.locator("#view .azione", has_text="Provare il servizio").inner_text()
        da_drive.locator("button.nota__apri").click()
        pg.wait_for_selector("#view .sintesi-proposta >> text=Aggiunto il lavoro sul servizio")
        pg.wait_for_timeout(150)
        shot(pg, "17k-progetto-da-drive")
        da_drive.locator("button.sì").click()
        pg.wait_for_selector("#toast >> text=Nota aggiunta a Tennis")
        nuova_nota = pg.evaluate("[...window.__finto.coll('journal_entries')].map(([id, n]) => ({ id, ...n })).find((n) => n.titolo === 'Programma aggiornato')")
        assert nuova_nota and nuova_nota["projectId"] == tennis_id and nuova_nota["analyzed"] and nuova_nota["titoloAMano"], nuova_nota
        assert nuova_nota["fonte"]["tipo"] == "drive" and str(nuova_nota["createdAt"]).startswith("2026-11-20"), nuova_nota
        pg.locator("#view .azione", has_text="Provare il servizio").locator("button.no").click()
        pg.wait_for_function("!document.querySelector('#view .fascia') || ![...document.querySelectorAll('#view .fascia')].some((f) => f.textContent.includes('Da confermare'))", timeout=4000)
        # La nota confermata non resta per il resto della prova (i conteggi delle note di Tennis)
        pg.evaluate(f"window.__finto.coll('journal_entries').delete('{nuova_nota['id']}'); window.__finto.notify()")
        pg.click(".schede a[href='#/diario']")
        pg.click("button.pillola >> text=Tutte")

        # ── Pillole dei progetti tornando al Diario filtrato (2/11, dal video di Mattia): un progetto senza
        # istruzioni ma con note (là LAMA) spariva riaprendo il Diario con il filtro su un altro progetto ──
        step[0] = "pillole del diario filtrato"
        assert pg.locator("#view button.fab--sopra").is_hidden(), "senza un calendario in cui scrivere, niente tondo dell'evento"
        assert not pg.evaluate("document.documentElement.hasAttribute('data-fab-doppio')"), "un solo tondo: niente spazio in più"
        pg.click("button.fab")
        pg.wait_for_selector("#foglio >> text=Oppure trasformala subito in")
        assert pg.locator("#foglio button.pillola >> text=Evento").count() == 0, "senza calendari niente «Evento» tra le trasformazioni"
        pg.fill("#foglio textarea", "Direttivo del circolo: rivedere il regolamento della sala")
        pg.click("#foglio button.pillola >> text=Circolo")
        conferma(pg)
        pg.wait_for_selector("button.pillola >> text=Circolo")
        pg.click("button.pillola >> text=Tennis")
        pg.wait_for_selector("button.pillola.on >> text=Tennis")
        pg.click(".schede a[href='#/spese']")
        pg.wait_for_selector(".schede a[aria-current='page'][href='#/spese']")
        pg.click(".schede a[href='#/diario']")
        pg.wait_for_selector("button.pillola.on >> text=Tennis")
        assert pg.locator(".segmenti button.pillola", has_text="Circolo").count() == 1, "il progetto con note resta tra le pillole: " + pg.locator(".segmenti").last.inner_text()
        pg.wait_for_timeout(150)
        shot(pg, "18b-diario-filtrato-ritorno")
        pg.click("button.pillola >> text=Tutte")

        # ── Niente «vuoto» di passaggio: cambiando filtro o sezione la pagina non dice «vuoto»
        # nemmeno per un fotogramma prima che arrivino i dati (video di Mattia, 26/10) ──
        step[0] = "niente vuoto di passaggio"
        pg.wait_for_selector(".voce-nota .progetto >> text=Tennis")
        pg.evaluate("""() => { window.lampi = []; new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) {
            if (n.nodeType !== 1) continue;
            const v = n.matches('.vuoto') ? n : n.querySelector('.vuoto');
            if (v) lampi.push(location.hash + ' ' + v.querySelector('b').textContent); } })
          .observe(document.getElementById('view'), { childList: true, subtree: true }); }""")
        for f in ["Tennis", "Tutte", "Tennis", "Tutte"]:
            pg.click(f"button.pillola >> text={f}")
            pg.wait_for_selector(f"button.pillola.on >> text={f}")
            pg.wait_for_timeout(150)
        for sezione in ["task", "spese", "lista", "diario", "task", "diario"]:
            pg.click(f".schede a[href='#/{sezione}']")
            pg.wait_for_selector(f".schede a[aria-current='page'][href='#/{sezione}']")
            pg.wait_for_timeout(150)
        lampi = pg.evaluate("lampi")
        assert not lampi, f"«vuoto» comparso per un attimo: {lampi}"
        # Tornando a una sezione già vista, la pagina è piena al primo fotogramma (ascolti condivisi in db.js)
        for sezione, sel in [("task", ".riga"), ("lista", ".tessera"), ("spese", ".riga"), ("diario", ".voce-nota")]:
            piena = pg.evaluate("""([s, sel]) => new Promise((ok) => {
                addEventListener('hashchange', () => requestAnimationFrame(() => ok(!!document.querySelector('#view ' + sel))), { once: true });
                document.querySelector(`.schede a[href='#/${s}']`).click(); })""", [sezione, sel])
            assert piena, f"{sezione}: pagina vuota al primo fotogramma"
            pg.wait_for_timeout(100)

        # ── Calendari: la casa e gli altri tuoi (1/11), agenda, evento nuovo, modifica, proposta ──
        step[0] = "calendario"
        menu(pg, "Calendario")
        pg.wait_for_selector("#view .vuoto b >> text=Nessun calendario")
        pg.click("button.btn >> text=Scegli i calendari")
        pg.wait_for_selector("#foglio h2 >> text=Calendari")
        pg.wait_for_selector('#foglio .riga b:text-is("Casa")')
        assert "principale" in pg.locator("#foglio .riga", has=pg.locator('b:text-is("Personale")')).first.inner_text(), "il principale si chiama Personale"
        pg.click('#foglio .riga b:text-is("Casa")')
        # La casa scelta resta su una riga; sotto, gli altri calendari da vedere (la casa non c'è più)
        pg.wait_for_selector("#foglio .riga >> text=Tocca per cambiarlo")
        assert pg.locator('#foglio .riga b:text-is("Casa")').count() == 1
        pg.click('#foglio .riga b:text-is("Personale")')
        pg.click('#foglio .riga b:text-is("Band")')
        personale = pg.locator("#foglio .riga", has=pg.locator('b:text-is("Personale")'))
        band = pg.locator("#foglio .riga", has=pg.locator('b:text-is("Band")'))
        assert "Lo modifichi anche dall'app" in personale.inner_text(), personale.inner_text()
        assert "si legge soltanto" in band.inner_text(), band.inner_text()
        assert personale.locator(".pallino--colore").get_attribute("data-colore") == "blu", "primo colore proposto"
        assert band.locator(".pallino--colore").get_attribute("data-colore") == "viola", "il secondo è un altro colore"
        band.locator(".colore[data-colore=verde]").click()
        assert band.locator(".pallino--colore").get_attribute("data-colore") == "verde"
        assert pg.locator("#foglio .riga", has=pg.locator('b:text-is("Associazione")')).locator(".colori").count() == 0, "non scelto: niente colori"
        pg.wait_for_timeout(150)
        shot(pg, "19a-calendari")
        conferma(pg)
        pg.wait_for_selector("text=Calendario della casa: Casa")
        scelti = pg.evaluate("(() => { const s = JSON.parse(sessionStorage.getItem('finto.firestore')); return [...new Map(s.store.find(([c]) => c === 'users')[1]).values()].find((u) => u.calendari).calendari; })()")
        assert [(c["nome"], c["colore"], c["modificabile"]) for c in scelti] == [("Personale", "blu", True), ("Band", "verde", False)], scelti
        # Agenda con tutti i calendari: pillole per vederne uno solo; la band col suo nome nel suo colore
        pg.wait_for_selector(".evento >> text=Prove con la band")
        assert [t.strip() for t in pg.locator(".filtri-calendari .pillola").all_inner_texts()] == ["Tutti", "Casa", "Personale", "Band"], pg.locator(".filtri-calendari").inner_text()
        prove_band = pg.locator(".evento", has_text="Prove con la band")
        assert prove_band.get_attribute("data-colore") == "verde"
        assert prove_band.locator(".progetto").inner_text().lower() == "band"
        concerto_riga = pg.locator(".evento", has_text="Concerto al circolo")
        assert concerto_riga.count() == 1, "lo stesso evento in due calendari compare una volta"
        assert concerto_riga.locator(".progetto").inner_text().lower() == "band", "dal calendario a cui appartiene, non dall'invito"
        assert set(cal["letti"]) == {CAL_CASA, CAL_MIO, CAL_BAND}, cal["letti"]
        pg.wait_for_timeout(150)
        shot(pg, "19a2-calendario-tutti")
        # Un evento della band si legge soltanto: niente Salva, il link a Google
        prove_band.click()
        pg.wait_for_selector("#foglio h2 >> text=Prove con la band")
        assert pg.locator("#foglio .btn--conferma").count() == 0, "sola lettura: niente Salva"
        assert "sola lettura" in pg.locator("#foglio").inner_text()
        assert pg.locator("#foglio a >> text=Apri in Google").count() == 1
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_timeout(200)
        # Un invito nel personale: si legge soltanto, perché l'evento è di qualcun altro
        pg.click(".evento >> text=Cena da Giulia")
        pg.wait_for_selector("#foglio >> text=È un invito")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_timeout(200)
        # Con il filtro sulla casa: solo i suoi eventi, senza il nome del calendario
        pg.click(".filtri-calendari .pillola >> text=Casa")
        pg.wait_for_selector("text=Nessun evento nei prossimi 60 giorni in Casa")
        assert pg.locator("#view .vuoto").count() == 0, "calendario vuoto: una riga, non la pagina vuota"
        import datetime
        pg.click("button.fab")
        pg.wait_for_selector("#foglio h2 >> text=Nuovo evento")
        pg.fill("#foglio input[placeholder='Aggiungi titolo']", "Lezione di tennis")
        # Dove scrivere: la casa (il filtro) o il personale; gli altri calendari non ci sono
        assert [t.strip() for t in pg.locator("#foglio .ev-calendari .pillola").all_inner_texts()] == ["Casa", "Personale"]
        assert "on" in pg.locator("#foglio .pillola >> text=Casa").get_attribute("class")
        # Come in Google Calendar (7/11): titolo e calendari, poi «Tutto il giorno», inizio e fine con la data a sinistra e
        # l'ora a destra, la ripetizione; poi luogo e descrizione. Un evento nuovo è con orario e dura un'ora.
        gruppi = pg.locator("#foglio .ev-gruppo")
        assert gruppi.count() == 3, gruppi.all_inner_texts()
        assert [t.strip() for t in gruppi.nth(1).locator(".ev-riga").all_inner_texts()][0] == "Tutto il giorno"
        assert gruppi.nth(1).locator(".ev-riga").last.inner_text().strip() == "Non si ripete"
        assert pg.locator("#foglio .ev-riga .spunta.on").count() == 0, "un evento nuovo è con orario"
        SET = "(i, v) => { i.value = v; i.dispatchEvent(new Event('change')); }"
        oggi_iso = datetime.date.today().isoformat()
        pg.locator("#foglio input[type=date]").first.evaluate(SET, oggi_iso)
        pg.locator("#foglio input[type=time]").first.evaluate(SET, "18:00")
        assert pg.locator("#foglio .ev-valore--ora").all_inner_texts() == ["18:00", "19:00"], "la fine segue l'inizio, un'ora dopo"
        date = pg.locator("#foglio .ev-riga--rientro .ev-valore:not(.ev-valore--ora)").all_inner_texts()
        import re as _re
        assert date[0] == date[1] and _re.match(r"^[A-Z][a-zì]{2} \d{1,2} [a-z]{3} \d{4}$", date[0]), date
        pg.fill("#foglio input[placeholder='Aggiungi luogo']", "Circolo")
        # Il progetto dell'evento (7/11): le pillole dei progetti col loro colore, «Nessun progetto» di partenza
        assert "on" in pg.locator("#foglio .ev-progetti .pillola >> text=Nessun progetto").get_attribute("class")
        pg.click("#foglio .ev-progetti .pillola >> text=Tennis")
        pg.wait_for_timeout(150)
        shot(pg, "19-evento-nuovo")
        pg.locator("#foglio input[placeholder='Aggiungi luogo']").press("Enter")
        pg.wait_for_selector(".evento >> text=Lezione di tennis")
        riga = pg.locator(".evento", has_text="Lezione di tennis")
        # Come le lezioni: il giorno in serif con «oggi» sotto, una fascia per mese
        assert riga.locator(".evento__giorno b.display").inner_text() == str(datetime.date.today().day), riga.inner_text()
        assert riga.locator(".evento__giorno small").inner_text().lower() == "oggi"
        assert riga.locator(".evento__quando").inner_text().endswith("18:00 – 19:00 · Circolo"), riga.inner_text()
        tennis_id = pg.evaluate("[...window.__finto.coll('projects')].find(([, p]) => p.name === 'Tennis')[0]")
        assert cal["eventi"][CAL_CASA]["ev1"]["extendedProperties"]["shared"]["ddProgetto"] == tennis_id, cal["eventi"][CAL_CASA]["ev1"]
        etichetta = riga.locator(".progetto--evento")
        assert etichetta.inner_text().lower() == "tennis" and etichetta.get_attribute("data-colore") == "giallo", "il progetto nella riga, nel suo colore"
        assert pg.locator("#view .fascia").count() == 1, "una fascia, quella del mese"
        assert cal["eventi"][CAL_CASA]["ev1"]["start"]["timeZone"] == "Europe/Rome", cal["eventi"][CAL_CASA]
        assert riga.locator(".progetto:not(.progetto--evento)").count() == 0, "con il filtro sulla casa niente nome del calendario"
        # Modifica: tutto il giorno, titolo nuovo
        riga.click()
        pg.wait_for_selector("#foglio h2 >> text=Evento")
        assert pg.locator("#foglio .ev-valore--ora").all_inner_texts() == ["18:00", "19:00"], "si riapre con i suoi orari"
        pg.fill("#foglio input[placeholder='Aggiungi titolo']", "Torneo")
        pg.click("#foglio .ev-riga >> text=Tutto il giorno")
        assert pg.locator("#foglio .ev-riga .spunta.on").count() == 1 and pg.locator("#foglio .ev-valore--ora:visible").count() == 0, "tutto il giorno: niente ore"
        conferma(pg)
        pg.wait_for_selector(".evento >> text=Torneo")
        assert pg.locator(".evento", has_text="Torneo").locator(".evento__quando").inner_text().endswith("Tutto il giorno · Circolo")
        assert pg.locator(".evento", has_text="Torneo").locator(".progetto--evento").inner_text().lower() == "tennis", "il progetto resta"
        assert "date" in cal["eventi"][CAL_CASA]["ev1"]["start"] and "dateTime" not in cal["eventi"][CAL_CASA]["ev1"]["start"], cal["eventi"][CAL_CASA]["ev1"]
        # La proposta dell'agente ora passa: l'evento compare tra tre giorni
        step[0] = "prossimi giorni nel diario"
        pg.click(".schede a[href='#/diario']")
        pg.locator(".azione", has_text="Cena con i Rossi").locator("button.sì").click()
        pg.wait_for_selector("text=Evento nel calendario della casa")
        assert cal["eventi"][CAL_CASA]["ev2"]["summary"] == "Cena con i Rossi" and cal["eventi"][CAL_CASA]["ev2"]["location"] == "Da noi", cal["eventi"]
        # In cima al Diario: oggi e i due giorni dopo. Il torneo di oggi c'è, la cena tra tre giorni no.
        pg.wait_for_selector(".prossimi .fascia >> text=Prossimi giorni")
        assert pg.locator(".prossimi .evento", has_text="Torneo").count() == 1
        assert pg.locator(".prossimi .evento", has_text="Cena con i Rossi").count() == 0, "oltre i due giorni non compare"
        # Anche gli altri calendari (scelta di Mattia, 1/11), con il nome del calendario
        assert pg.locator(".prossimi .evento", has_text="Prove con la band").locator(".progetto").inner_text().lower() == "band"
        # (sopra, dopo il titolo della pagina, può stare solo «Note vocali da salvare», quando ce ne sono: qui è nascosta)
        assert pg.evaluate("[...document.querySelectorAll('#view > *')].find((n) => !n.hidden && !n.classList.contains('intestazione')).classList.contains('prossimi')"), "la striscia sta in cima"
        assert "null" not in pg.locator(".prossimi").inner_text(), pg.locator(".prossimi").inner_text()
        pg.evaluate("window.scrollTo(0, 0)")
        pg.wait_for_timeout(200)
        shot(pg, "19c-diario-prossimi")
        # Dalla striscia: un evento si apre nel suo foglio, «Calendario» porta alla pagina
        pg.click(".prossimi .evento >> text=Torneo")
        pg.wait_for_selector("#foglio h2 >> text=Evento")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_timeout(200)
        pg.click(".prossimi .fascia button >> text=Calendario")
        pg.wait_for_selector("#page-title >> text=Calendario")
        pg.wait_for_selector(".evento >> text=Cena con i Rossi")
        cena = pg.locator(".evento", has_text="Cena con i Rossi")
        assert cena.locator(".evento__quando").inner_text() == "20:00 – 21:00 · Da noi", cena.inner_text()
        assert cena.locator(".evento__giorno b").count() == 1, "altro giorno: ha il suo numero"
        pg.wait_for_timeout(200)
        shot(pg, "19b-calendario")
        # Elimina
        pg.click(".evento >> text=Torneo")
        pg.click("#foglio button >> text=Elimina")
        pg.wait_for_selector("text=Evento eliminato")
        pg.wait_for_timeout(300)
        assert pg.locator(".evento", has_text="Torneo").count() == 0 and "ev1" not in cal["eventi"][CAL_CASA]
        # Un evento nel personale, poi spostato nella casa
        pg.click(".filtri-calendari .pillola >> text=Tutti")
        pg.click("button.fab")
        pg.wait_for_selector("#foglio h2 >> text=Nuovo evento")
        pg.fill("#foglio input[placeholder='Aggiungi titolo']", "Dentista")
        pg.click("#foglio .pillola >> text=Personale")
        conferma(pg)
        pg.wait_for_selector("text=Evento in Personale")
        dentista = pg.locator(".evento", has_text="Dentista")
        assert dentista.locator(".progetto").inner_text().lower() == "personale" and dentista.get_attribute("data-colore") == "blu"
        nuovo = next(k for k, e in cal["eventi"][CAL_MIO].items() if e["summary"] == "Dentista")
        dentista.click()
        pg.wait_for_selector("#foglio h2 >> text=Evento")
        pg.click("#foglio .pillola >> text=Casa")
        conferma(pg)
        pg.wait_for_selector("text=Evento spostato in Casa")
        assert nuovo in cal["eventi"][CAL_CASA] and nuovo not in cal["eventi"][CAL_MIO], cal["eventi"]
        pg.wait_for_timeout(300)
        assert pg.locator(".evento", has_text="Dentista").locator(".progetto").count() == 0, "ora è della casa"
        pg.click(".evento >> text=Dentista")
        pg.click("#foglio button >> text=Elimina")
        pg.wait_for_selector("text=Evento eliminato")
        # Ripetizione e fine dopo mezzanotte, come in Google Calendar: 22:00 → 01:00 finisce il giorno dopo
        pg.click("button.fab")
        pg.wait_for_selector("#foglio h2 >> text=Nuovo evento")
        pg.fill("#foglio input[placeholder='Aggiungi titolo']", "Corso di yoga")
        giorni_ev = lambda: pg.locator("#foglio .ev-riga--rientro .ev-valore:not(.ev-valore--ora)").all_inner_texts()
        # Alle 23 un'ora finisce a mezzanotte del giorno dopo; la fine alle 23:45 riporta allo stesso giorno (come Google)
        pg.locator("#foglio input[type=time]").nth(0).evaluate(SET, "23:00")
        assert pg.locator("#foglio .ev-valore--ora").all_inner_texts() == ["23:00", "00:00"] and giorni_ev()[0] != giorni_ev()[1], giorni_ev()
        pg.locator("#foglio input[type=time]").nth(1).evaluate(SET, "23:45")
        assert giorni_ev()[0] == giorni_ev()[1], f"23:00 → 23:45 nello stesso giorno: {giorni_ev()}"
        pg.locator("#foglio input[type=time]").nth(1).evaluate(SET, "00:00")
        pg.click("#foglio .ev-riga >> text=Tutto il giorno")
        assert giorni_ev()[0] == giorni_ev()[1], f"fino a mezzanotte, per tutto il giorno è un giorno solo: {giorni_ev()}"
        pg.click("#foglio .ev-riga >> text=Tutto il giorno")
        pg.locator("#foglio input[type=time]").nth(0).evaluate(SET, "22:00")
        pg.locator("#foglio input[type=time]").nth(1).evaluate(SET, "01:00")
        date = pg.locator("#foglio .ev-riga--rientro .ev-valore:not(.ev-valore--ora)").all_inner_texts()
        assert date[0] != date[1], f"la fine passa al giorno dopo: {date}"
        pg.click("#foglio .ev-riga >> text=Non si ripete")
        assert pg.locator("#foglio .ev-opzione").count() == 6
        pg.click("#foglio .ev-opzione >> text=Ogni settimana")
        assert pg.locator("#foglio .ev-opzioni").is_hidden(), "scelta la ripetizione, l'elenco si chiude"
        assert pg.locator("#foglio .ev-riga[aria-expanded]").inner_text().startswith("Ogni settimana, "), pg.locator("#foglio .ev-riga[aria-expanded]").inner_text()
        pg.wait_for_timeout(150)
        shot(pg, "19g-evento-ripetuto")
        conferma(pg)
        pg.wait_for_selector("text=Evento nel calendario della casa")
        yoga = next(e for e in cal["eventi"][CAL_CASA].values() if e["summary"] == "Corso di yoga")
        assert yoga["recurrence"] == ["RRULE:FREQ=WEEKLY"], yoga
        assert yoga["end"]["dateTime"][:10] > yoga["start"]["dateTime"][:10] and yoga["end"]["dateTime"][11:16] == "01:00", yoga
        pg.click(".evento >> text=Corso di yoga")
        pg.click("#foglio button >> text=Elimina")
        pg.wait_for_selector("text=Evento eliminato")
        pg.click(".schede a[href='#/diario']")
        pg.wait_for_selector(".stato-ai")
        pg.wait_for_timeout(300)
        assert pg.locator(".prossimi .evento", has_text="Torneo").count() == 0, "l'evento eliminato non resta nella striscia"

        # ── Evento dal Diario (2/11, scelte B e C di Mattia tra tre schermate): il tondo col calendario sopra il +,
        # come «Scansiona» nella Lista, e «Evento» tra le trasformazioni del foglio della nota ──
        step[0] = "evento dal diario"
        doppio = lambda: pg.evaluate("document.documentElement.hasAttribute('data-fab-doppio')")
        tondo = pg.locator("#view button.fab--sopra[aria-label='Nuovo evento']")
        tondo.wait_for(state="visible", timeout=3000)
        assert doppio(), "con il doppio tondo toast e spazio in fondo salgono"
        pg.evaluate("window.scrollTo(0, 0)")
        pg.wait_for_timeout(200)
        shot(pg, "19e-diario-tondo-evento")
        tondo.click()
        pg.wait_for_selector("#foglio h2 >> text=Nuovo evento")
        pg.wait_for_timeout(150)
        assert pg.evaluate("document.activeElement.placeholder") == "Aggiungi titolo", "si scrive subito il titolo"
        pg.fill("#foglio input[placeholder='Aggiungi titolo']", "Idraulico")
        pg.keyboard.press("Enter")
        pg.wait_for_selector("text=Evento nel calendario della casa")
        assert any(e["summary"] == "Idraulico" for e in cal["eventi"][CAL_CASA].values()), cal["eventi"][CAL_CASA]
        pg.wait_for_selector(".prossimi .evento >> text=Idraulico")
        # Da una nota: la prima riga è il titolo, il resto le note; la nota non si salva
        pg.click("button.fab.fab--tondo")
        pg.wait_for_selector("#foglio h2 >> text=Nuova nota")
        pg.fill("#foglio textarea", "Aperitivo da Luca\nportare il vino")
        pg.click("#foglio button.pillola >> text=Evento")
        pg.wait_for_selector("#foglio h2 >> text=Nuovo evento")
        assert pg.input_value("#foglio input[placeholder='Aggiungi titolo']") == "Aperitivo da Luca"
        assert pg.input_value("#foglio textarea[placeholder='Aggiungi descrizione']") == "portare il vino"
        pg.wait_for_timeout(200)
        shot(pg, "19f-evento-dalla-nota")
        conferma(pg)
        pg.wait_for_selector(".prossimi .evento >> text=Aperitivo da Luca")
        aperitivo = next(e for e in cal["eventi"][CAL_CASA].values() if e["summary"] == "Aperitivo da Luca")
        assert aperitivo.get("description") == "portare il vino", aperitivo
        assert pg.locator(".voce-nota", has_text="Aperitivo da Luca").count() == 0, "trasformata: la nota non resta"
        # Scorrendo tra Diario e Lista, che hanno entrambe il doppio tondo, lo spazio in più resta; altrove no
        pg.wait_for_selector("#foglio", state="hidden")
        scorri(-120)
        pg.wait_for_selector(".schede a[aria-current='page'][href='#/lista']")
        assert doppio(), "la Lista tiene il suo spazio anche se il Diario si è smontato dopo"
        scorri(120)
        pg.wait_for_selector(".schede a[aria-current='page'][href='#/diario']")
        assert doppio() and tondo.is_visible(), "tornando al Diario c'è ancora il tondo"
        pg.click(".schede a[href='#/spese']")
        pg.wait_for_selector(".schede a[aria-current='page'][href='#/spese']")
        assert not doppio(), "nelle Spese un solo tondo"
        pg.click(".schede a[href='#/diario']")
        pg.wait_for_selector(".stato-ai")

        # ── Scollegare Google ──
        step[0] = "scollega"
        menu(pg, "Google")
        pg.wait_for_selector(".blocco h3 >> text=mattia@example.com")
        pg.click("button.btn--pericolo >> text=Scollega")
        pg.wait_for_selector("#foglio .btn--conferma >> text=Scollega")
        conferma(pg)
        pg.wait_for_selector("text=Google scollegato")
        pg.wait_for_selector("button.fab >> text=Collega")
        assert pg.evaluate("localStorage.getItem('macroapp.calendario.eventi')") is None, "scollegando si dimenticano gli eventi"
        menu(pg, "Calendario")
        pg.wait_for_selector("#page-title >> text=Calendario")
        pg.wait_for_selector("#view .vuoto >> text=Google non collegato")
        pg.wait_for_timeout(400)  # fine del passaggio, prima di contare i passaggi del tema

        # ── Tema scuro ──
        step[0] = "tema"
        # Passaggi tra le pagine (data-passaggio su <html>): dal menu si entra, verso la barra si
        # torna, tra le sezioni della barra niente.
        pg.evaluate("""() => { window.passaggi = []; new MutationObserver(() => {
            const p = document.documentElement.dataset.passaggio; if (p) passaggi.push(p); })
          .observe(document.documentElement, { attributes: true, attributeFilter: ["data-passaggio"] }); }""")
        pg.click("button[aria-label='Menu']")
        pg.wait_for_timeout(250)
        shot(pg, "10-menu")
        pg.click(".menu__voce >> text=Casa, tema e account")
        pg.click("button.pillola >> text=Scuro")
        shot(pg, "6-impostazioni")
        pg.click(".schede a[href='#/lista']")
        pg.wait_for_timeout(300)
        shot(pg, "7-lista-scuro")
        pg.click(".schede a[href='#/spese']")
        pg.wait_for_timeout(300)
        shot(pg, "8-spese-scuro")
        pg.click(".schede a[href='#/diario']")
        pg.wait_for_timeout(300)
        shot(pg, "9-diario-scuro")
        assert pg.locator("#view button.fab--sopra").is_hidden() and not pg.evaluate("document.documentElement.hasAttribute('data-fab-doppio')"), "Google scollegato: niente tondo dell'evento"
        assert pg.evaluate("passaggi") == ["entra", "torna"], pg.evaluate("passaggi")
        pg.click("button[aria-label='Menu']")
        pg.click(".menu__voce >> text=Casa, tema e account")
        pg.click("button.pillola >> text=Chiaro")

        # ── Banca: dal menu, scelta della banca, ritorno con il codice, stato del collegamento, lettura ──
        step[0] = "banca"
        menu(pg, "Banca")
        pg.wait_for_selector("text=Nessuna banca collegata")
        pg.wait_for_timeout(300)
        shot(pg, "11-banca-vuota")
        pg.click("button[aria-label='Collega una banca']")
        pg.wait_for_selector("#foglio .riga >> text=Banca di Prova")
        pg.fill("#foglio input", "prova")
        assert pg.locator("#foglio .riga").count() == 1, "il filtro lascia una banca"
        assert "null" not in pg.locator("#foglio").inner_text(), "foglio senza barra: niente null in fondo"
        pg.wait_for_timeout(300)
        shot(pg, "12-banca-scelta")
        pg.click("#foglio .riga >> text=Banca di Prova")
        # Lo stub rimanda subito su /banca?code=…: la pagina si ricarica (i dati finti restano, come in
        # Firestore), poi va su #/banca e conclude il collegamento.
        pg.wait_for_selector("text=Consenso valido fino al", timeout=8000)
        assert pg.url.endswith("/#/banca"), f"dopo il ritorno l'indirizzo è {pg.url}"
        assert pg.locator("button[aria-label='Collega una banca']").is_hidden(), "collegata: niente +"
        assert "null" not in pg.locator("#view").inner_text(), "nessun null disegnato"
        # Nomi dei conti dal tipo, non dall'intestatario ripetuto
        pg.wait_for_selector(".riga b >> text=Conto corrente")
        pg.wait_for_selector(".riga b >> text=Carta")
        assert pg.locator(".riga b", has_text="ROSSI MARIO").count() == 0, "l'intestatario non fa da nome del conto"
        pg.wait_for_timeout(300)
        shot(pg, "13-banca-collegata")
        pg.click("button.pillola >> text=Leggi ora")
        pg.wait_for_selector("text=3 movimenti nuovi")
        pg.wait_for_selector("text=3 proposte nuove")
        # Gli acquisti della carta non ancora contabilizzati si vedono, ma non sono proposte
        pg.wait_for_selector("text=In attesa di contabilizzazione")
        pg.wait_for_selector(".riga >> text=RISTORANTE DA PINO")
        pg.wait_for_selector("text=6 movimenti letti · 2 in attesa")
        # Toccando il conto: gli ultimi movimenti letti con l'esito di ciascuno
        pg.click(".riga >> text=Carta")
        pg.wait_for_selector("#foglio h2 >> text=Carta")
        pg.wait_for_selector("#foglio >> text=la banca ha dato 6 movimenti: 3 uscite contabilizzate, 2 uscite in attesa, 1 entrata contabilizzata")
        pg.wait_for_selector("#foglio .riga >> text=Proposta nuova")
        pg.wait_for_selector("#foglio .riga >> text=Entrata: non è una spesa")
        pg.wait_for_timeout(400)
        shot(pg, "13c-banca-conto")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector("#foglio", state="hidden")
        assert pg.locator(".azione", has_text="RISTORANTE DA PINO").count() == 0
        # Il saldo della carta non diventa una proposta: compare tra gli scartati, col motivo
        pg.wait_for_selector("text=Scartati, non sono spese")
        pg.wait_for_selector(".riga >> text=ADDEBITO SALDO E/C CARTA 9876")
        pg.wait_for_selector(".riga >> text=Saldo della carta, importo abbinato")
        pg.locator("text=In attesa di contabilizzazione").scroll_into_view_if_needed()
        pg.wait_for_timeout(5500)  # il toast se ne va
        shot(pg, "13b-banca-scartati")
        # Le uscite da confermare stanno in Spese (7/11, richiesta di Mattia): «Dalla banca» accanto a «Ricorrenti», col numero
        # in un pallino; la pagina Banca ci porta col foglio già aperto
        pg.click("button.pillola >> text=Da confermare in Spese")
        pg.wait_for_selector(".schede a[aria-current='page'][href='#/spese']")
        pg.wait_for_selector("#foglio h2 >> text=Dalla banca")
        voci = pg.locator("#foglio .banca-voce")
        voci.first.wait_for()
        assert voci.count() == 3, "tre uscite dalla banca"
        assert pg.locator("#foglio .banca-voce", has_text="AMAZON EU").locator(".testo span").inner_text() == "Carta", "l'acquisto con la carta dice da quale conto viene"
        assert pg.locator("button.pillola", has_text="Dalla banca").locator(".contatore").inner_text() == "3", "il pallino col numero"
        pg.wait_for_timeout(300)
        shot(pg, "14-banca-proposte")
        # «Dividi a metà»: la spesa entra, divisa
        pg.locator("#foglio .banca-voce", has_text="ESSELUNGA FIRENZE").locator("button >> text=Dividi a metà").click()
        pg.wait_for_selector("text=Spesa aggiunta")
        pg.wait_for_function("document.querySelectorAll('#foglio .banca-voce').length === 2")
        # Una riga toccata: il foglio della spesa già compilato; cambio la divisione e la aggiungo
        pg.locator("#foglio .banca-voce", has_text="Enel Energia").locator(".riga").click()
        pg.wait_for_selector("#foglio h2 >> text=Aggiungi spesa")
        assert pg.input_value("#foglio #spesa-descrizione") == "Enel Energia" and pg.input_value("#foglio input[placeholder='0,00']") == "61,3"
        pg.click("#foglio .frase button[aria-label='Come si divide']")
        assert "tutto a carico di" in pg.inner_text("#foglio .frase"), pg.inner_text("#foglio .frase")
        conferma(pg)
        pg.wait_for_selector(".riga >> text=Enel Energia")
        spese_db = pg.evaluate("[...window.__finto.coll('expenses').values()].map((e) => ({ d: e.description, split: e.split, source: e.source, bankTxId: e.bankTxId || null }))")
        enel = next(e for e in spese_db if e["d"] == "Enel Energia")
        assert enel == {"d": "Enel Energia", "split": "full", "source": "bank", "bankTxId": "eb_prova_2"}, enel
        assert pg.evaluate("window.__finto.coll('proposals').get('eb_prova_2').status") == "accepted", "la proposta della riga è confermata"
        assert pg.locator("button.pillola", has_text="Dalla banca").locator(".contatore").inner_text() == "1"
        # «Solo mia»: la toglie da qui, senza spesa; il pallino se ne va
        pg.click("button.pillola >> text=Dalla banca")
        pg.locator("#foglio .banca-voce", has_text="AMAZON EU").locator("button >> text=Solo mia").click()
        pg.wait_for_selector("#foglio >> text=Niente da confermare")
        assert pg.locator("button.pillola", has_text="Dalla banca").locator(".contatore").count() == 0
        assert not any(e["d"] == "AMAZON EU" for e in pg.evaluate("[...window.__finto.coll('expenses').values()].map((e) => ({ d: e.description }))"))
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector(".riga >> text=ESSELUNGA FIRENZE")

        # ── Banca: la banca chiude il consenso prima della scadenza → stato interrotto e rinnovo ──
        step[0] = "banca interrotta"
        menu(pg, "Banca")
        pg.click("button.pillola >> text=Leggi ora")
        pg.wait_for_selector("text=Collegamento interrotto oggi")
        pg.wait_for_selector("text=La banca ha chiuso il consenso: rinnovalo")
        assert pg.locator("button.fab[aria-label='Rinnova il consenso']").is_visible(), "rinnovo in basso a destra"
        assert pg.locator("button[aria-label='Collega una banca']").is_hidden(), "niente + mentre è collegata"
        assert pg.locator("button.pillola", has_text="Leggi ora").count() == 0, "niente Leggi ora a consenso chiuso"
        assert pg.locator("text=Consenso valido fino al").count() == 0, "niente scadenza ingannevole"
        assert pg.locator(".errore", has_text="EXPIRED_SESSION").count() == 0, "niente errore grezzo"
        pg.wait_for_selector("text=Lettura sospesa: riprende dopo il rinnovo.")
        box = pg.locator("button.fab[aria-label='Rinnova il consenso']").bounding_box()
        assert box["x"] + box["width"] > 390 - 30 and box["y"] > 844 - 200, f"rinnovo nella zona del pollice destro: {box}"
        pg.wait_for_timeout(5500)  # il toast se ne va
        shot(pg, "15-banca-interrotta")
        pg.click("button.fab[aria-label='Rinnova il consenso']")
        pg.wait_for_selector("text=Consenso valido fino al", timeout=8000)
        assert pg.locator("button.fab[aria-label='Rinnova il consenso']").is_hidden(), "rinnovato: niente pulsante di rinnovo"
        pg.wait_for_selector("button.pillola >> text=Leggi ora")

        pg.click("button.btn--pericolo >> text=Scollega")
        pg.wait_for_selector("#foglio h2 >> text=Scollega la banca")
        conferma(pg)
        pg.wait_for_selector("text=Nessuna banca collegata")

        # ── Notifiche: le scritture condivise di prima sono state segnalate alla funzione `avvisa` ──
        step[0] = "notifiche, segnalazioni"
        avvisi = pg.evaluate("JSON.parse(sessionStorage.getItem('finto.avvisi') || '[]')")
        print("AVVISI:", json.dumps(avvisi))
        tipi = {(a.get("coll"), a.get("evento")) for a in avvisi}
        assert ("expenses", "nuovo") in tipi, f"spesa condivisa segnalata: {tipi}"
        assert any(c == "shopping_items" for c, _ in tipi), f"lista segnalata: {tipi}"
        assert not any(c in ("journal_entries", "proposals", "manual_entries", "notes") for c, _ in tipi), f"niente avvisi per il resto: {tipi}"
        # La lista manda una chiamata sola per più voci aggiunte di seguito.
        n_lista = sum(1 for a in avvisi if a.get("coll") == "shopping_items")
        pg.evaluate("sessionStorage.removeItem('finto.avvisi')")
        pg.click(".schede a[href='#/lista']")
        pg.click("button.fab")
        pg.fill("#foglio input[aria-label='Aggiungi alla lista']", "zucchine, basilico, ceci")
        pg.keyboard.press("Enter")
        pg.wait_for_timeout(2200)
        avvisi = pg.evaluate("JSON.parse(sessionStorage.getItem('finto.avvisi') || '[]')")
        assert len(avvisi) == 1 and avvisi[0]["coll"] == "shopping_items", f"una chiamata per tre voci: {avvisi}"
        voce = pg.evaluate("(() => { const s = JSON.parse(sessionStorage.getItem('finto.firestore')); const m = new Map(s.store.find(([c]) => c === 'shopping_items')[1]); return m.get(%s); })()" % json.dumps(avvisi[0]["id"]))
        assert voce["addedBy"] == "uid-test" and voce["text"].lower() == "ceci", f"l'ultima voce, con chi l'ha aggiunta: {voce}"
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector("#foglio", state="hidden")
        # Spesa modificata: la segnalazione porta i campi di prima; spesa eliminata: una copia (il server non la rilegge).
        pg.evaluate("sessionStorage.removeItem('finto.avvisi')")
        pg.click(".schede a[href='#/spese']")
        pg.click(".riga >> text=Multa")
        pg.wait_for_selector("#foglio h2 >> text=Modifica spesa")
        pg.fill("#foglio input[placeholder='0,00']", "18")
        conferma(pg)
        pg.wait_for_selector(".riga:has-text('Multa') >> text=18,00")
        pg.click(".riga >> text=Gpl")
        pg.wait_for_selector("#foglio h2 >> text=Modifica spesa")
        pg.click("#foglio button >> text=Elimina")
        pg.wait_for_selector(".riga >> text=Gpl", state="detached")
        pg.wait_for_timeout(300)
        avvisi = pg.evaluate("JSON.parse(sessionStorage.getItem('finto.avvisi') || '[]')")
        mod = [a for a in avvisi if a.get("evento") == "modificata"]
        eli = [a for a in avvisi if a.get("evento") == "eliminata"]
        assert len(mod) == 1 and mod[0]["coll"] == "expenses" and mod[0]["prima"]["amount"] == 15 and mod[0]["prima"]["description"] == "Multa" and len(mod[0]["prima"]["date"]) == 10, f"modifica segnalata con i campi di prima: {avvisi}"
        assert len(eli) == 1 and eli[0]["copia"] == {"description": "Gpl", "amount": 25, "type": "", "visibility": "shared"}, f"eliminazione segnalata con la copia: {avvisi}"

        # ── Notifiche: pagina dal menu, attivazione in basso a destra, categorie, prova ──
        step[0] = "notifiche, pagina"
        # Chromium senza finestra nega sempre le notifiche: il permesso del browser si simula
        # (prima «default», poi «granted» alla richiesta, che deve partire dal tocco su Attiva).
        pg.evaluate("""() => {
          window.__permesso = 'default';
          Object.defineProperty(Notification, 'permission', { configurable: true, get: () => window.__permesso });
          Notification.requestPermission = async () => (window.__permesso = 'granted');
        }""")
        menu(pg, "Notifiche")
        pg.wait_for_selector("text=Spente su questo telefono")
        attiva = pg.locator("button.fab[aria-label='Attiva le notifiche']")
        pg.wait_for_timeout(500)  # fine del passaggio dal menu
        shot(pg, "16a-notifiche-spente")
        box = attiva.bounding_box()
        assert box["x"] + box["width"] > 390 - 30 and box["y"] > 844 - 200, f"Attiva nella zona del pollice destro: {box}"
        attiva.click()
        pg.wait_for_selector("text=Attive su questo telefono.")
        assert attiva.is_hidden(), "attive: niente pulsante Attiva"
        pg.wait_for_selector(".riga >> text=questo telefono")
        utente = pg.evaluate("(() => { const s = JSON.parse(sessionStorage.getItem('finto.firestore')); return new Map(s.store.find(([c]) => c === 'users')[1]).get('uid-test'); })()")
        disp = list((utente.get("dispositivi") or {}).values())
        assert len(disp) == 1 and disp[0]["token"] == "token-finto", f"token salvato: {utente.get('dispositivi')}"
        assert pg.locator(".spunta.on").count() == 11, "dieci categorie (dal 14/11 anche la revisione della settimana, dal 16/12 le partite su TC Matchmaking) e il silenzio di notte, accesi all'inizio"
        titoli = pg.locator(".blocco h3").all_text_contents()
        assert titoli[:4] == ["Questo telefono", "Dall'altra persona", "Per te", "Di notte"], f"gruppi: {titoli}"
        assert pg.locator(".blocco:has(h3:text-is(\"Dall'altra persona\")) .riga").count() == 4 and pg.locator(".blocco:has(h3:text-is('Per te')) .riga").count() == 6
        assert pg.locator(".riga:has-text('Promemoria degli eventi') .anticipo .pillola.on").inner_text() == "1 ora", "anticipo predefinito: un'ora"
        pg.click(".riga:has-text('Lista della spesa')")
        pg.wait_for_selector(".riga:has-text('Lista della spesa') .spunta:not(.on)")
        assert pg.locator(".spunta.on").count() == 10
        # Anticipo: la pillola cambia la scelta e non spegne la categoria
        pg.click(".anticipo .pillola >> text=30 min")
        pg.wait_for_selector(".anticipo .pillola.on >> text=30 min")
        assert pg.locator(".riga:has-text('Promemoria degli eventi') .spunta.on").count() == 1, "promemoria ancora accesi"
        utente = pg.evaluate("(() => { const s = JSON.parse(sessionStorage.getItem('finto.firestore')); return new Map(s.store.find(([c]) => c === 'users')[1]).get('uid-test'); })()")
        assert utente["notifiche"] == {"lista": False, "anticipo": 30}, f"preferenze salvate: {utente.get('notifiche')}"
        # Promemoria spenti: le pillole spariscono
        pg.click(".riga:has-text('Promemoria degli eventi') .spunta")
        pg.wait_for_selector(".anticipo", state="detached")
        pg.click(".riga:has-text('Promemoria degli eventi') .spunta")
        pg.wait_for_selector(".anticipo .pillola.on >> text=30 min")
        # Le descrizioni si leggono intere (vanno a capo)
        desc = pg.locator(".riga:has-text('Promemoria degli eventi') .testo span").first
        assert desc.evaluate("e => e.scrollWidth <= e.clientWidth + 1"), "descrizione non troncata"
        assert pg.locator(".anticipo").evaluate("e => e.scrollWidth <= e.clientWidth + 1"), "le quattro pillole dell'anticipo stanno nella riga"
        pg.wait_for_timeout(2700)  # i toast se ne vanno
        shot(pg, "16-notifiche")
        pg.evaluate("window.scrollTo(0, document.body.scrollHeight)")
        pg.wait_for_timeout(150)
        shot(pg, "16b-notifiche-fondo")
        pg.evaluate("window.scrollTo(0, 0)")
        pg.click("button.pillola >> text=Manda una prova")
        pg.wait_for_selector("text=Prova inviata")
        pg.click("button.pillola >> text=Spegni qui")
        pg.wait_for_selector("text=Spente su questo telefono")
        utente = pg.evaluate("(() => { const s = JSON.parse(sessionStorage.getItem('finto.firestore')); return new Map(s.store.find(([c]) => c === 'users')[1]).get('uid-test'); })()")
        assert not utente.get("dispositivi"), f"telefono tolto: {utente.get('dispositivi')}"
        assert attiva.is_visible(), "spente: torna Attiva"

        # ── Modelli AI: Sonnet per le note semplici e Opus per i progetti, cambio al tocco ──
        step[0] = "modelli"
        menu(pg, "Modelli AI")
        pg.wait_for_selector("h3 >> text=Note dei progetti")
        blocchi = pg.locator(".blocco")
        assert blocchi.nth(0).locator(".riga:has-text('Sonnet') .spunta.on").count() == 1, "note semplici: Sonnet"
        assert blocchi.nth(1).locator(".riga:has-text('Opus') .spunta.on").count() == 1, "progetti: Opus"
        assert blocchi.nth(2).locator(".riga:has-text('Sonnet') .spunta.on").count() == 1, "domande: Sonnet"
        assert pg.locator(".spunta.on").count() == 3, "una scelta per tipo"
        # Quanto è costata l'AI questo mese (14/11): Claude rispetto ai crediti del piano, per voce, e Gemini a parte
        consumi = pg.locator(".blocco", has=pg.locator("h3 >> text=Questo mese"))
        assert "dei 100 $ del piano" in consumi.inner_text(), consumi.inner_text()
        assert consumi.locator(".riga", has_text="Note dei progetti").count() == 1 and consumi.locator(".riga", has_text="Trascrizione").count() == 1, consumi.inner_text()
        blocchi.nth(0).locator(".riga:has-text('Haiku')").click()
        pg.wait_for_selector("text=Note semplici: Haiku")
        assert blocchi.nth(0).locator(".riga:has-text('Haiku') .spunta.on").count() == 1
        assert pg.locator(".spunta.on").count() == 3, "sempre una scelta per tipo"
        utente = pg.evaluate("(() => { const s = JSON.parse(sessionStorage.getItem('finto.firestore')); return new Map(s.store.find(([c]) => c === 'users')[1]).get('uid-test'); })()")
        assert utente.get("modelli") == {"note": "haiku"}, f"scelta salvata: {utente.get('modelli')}"
        pg.wait_for_timeout(2700)  # il toast se ne va
        pg.evaluate("window.scrollTo(0, 0)")
        shot(pg, "17-modelli")
        # La nota successiva la legge Haiku.
        pg.click(".schede a[href='#/diario']")
        pg.click("button.fab")
        pg.fill("#foglio textarea", "Comprare il caffè")
        conferma(pg)
        pg.wait_for_selector(".lezione__ora >> text=· Haiku", timeout=6000)

        # ── Nota vocale: Registra in basso a sinistra, Ferma, la trascrizione entra nel campo ──
        step[0] = "nota vocale"
        # Si tengono i flussi del microfono per controllare che vengano chiusi.
        pg.evaluate("""() => { const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); window.__flussi = [];
          navigator.mediaDevices.getUserMedia = async (c) => { const f = await g(c); window.__flussi.push(f); return f; }; }""")
        liberi = "window.__flussi.length > 0 && window.__flussi.every((f) => f.getTracks().every((t) => t.readyState === 'ended'))"
        pg.click("button.fab")
        pg.fill("#foglio textarea", "Appunto scritto.")
        pg.click("#foglio button.pillola >> text=Tennis")
        registra = pg.locator("#foglio button[aria-label='Registra una nota vocale']")
        box = registra.bounding_box()
        assert box["y"] > 844 - 160, f"Registra nella barra in basso: {box}"
        registra.click()
        ferma = pg.locator("#foglio button[aria-label='Ferma la registrazione']")
        ferma.wait_for(timeout=4000)
        pg.wait_for_timeout(2300)
        assert "0:02" in ferma.inner_text(), f"il tempo scorre: {ferma.inner_text()}"
        shot(pg, "18a-registra")
        ferma.click()
        pg.wait_for_function("document.querySelector('#foglio textarea').value.includes('split step')", timeout=8000)
        valore = pg.locator("#foglio textarea").input_value()
        assert valore.startswith("Appunto scritto.\n\nLezione di oggi"), f"la trascrizione si aggiunge: {valore!r}"
        viste = pg.evaluate("JSON.parse(sessionStorage.getItem('finto.trascrizioni') || '[]')")
        assert len(viste) == 1 and viste[0]["mimeType"].startswith("audio/webm") and viste[0]["kb"] > 2, f"audio inviato: {viste}"
        assert viste[0]["projectId"], f"con il progetto scelto: {viste}"
        pg.locator("#foglio button[aria-label='Registra una nota vocale']").wait_for()
        assert pg.evaluate(liberi), "microfono liberato dopo Ferma"
        pg.wait_for_timeout(500)
        shot(pg, "18-nota-vocale")
        # Chiudendo il foglio durante la registrazione (14/11) il microfono si libera ma niente si perde: quello che hai
        # detto si trascrive lo stesso e resta in cima al Diario, «Nota vocale da salvare»; la × la butta, con Annulla.
        pg.locator("#foglio button[aria-label='Registra una nota vocale']").click()
        ferma.wait_for(timeout=4000)
        pg.wait_for_timeout(1600)
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector(".vocali__riga", timeout=8000)
        assert len(pg.evaluate("JSON.parse(sessionStorage.getItem('finto.trascrizioni') || '[]')")) == 2, "chiuso: trascritta lo stesso"
        assert pg.evaluate(liberi), "microfono liberato chiudendo il foglio"
        # Una riga sola per foglio, anche con due registrazioni: il testo della prima e il resto
        assert pg.locator(".vocali__riga").count() == 1, pg.locator(".vocali").inner_text()
        assert "Lezione di oggi" in pg.locator(".vocali__riga").inner_text(), pg.locator(".vocali").inner_text()
        pg.wait_for_timeout(300)
        shot(pg, "18b-nota-vocale-da-salvare")
        pg.click(".vocali__riga button[aria-label='Butta la registrazione']")
        pg.wait_for_selector(".vocali", state="hidden")
        pg.click("#toast button >> text=Annulla")
        pg.wait_for_selector(".vocali__riga")
        pg.click(".vocali__riga button[aria-label='Butta la registrazione']")
        pg.wait_for_timeout(5600)
        assert pg.evaluate(ARCHIVIO) == [0, 0], f"buttata: niente resta sul telefono {pg.evaluate(ARCHIVIO)}"

        # ── Nota vocale lunga, con le pause: una trascrizione sola a «Ferma», come il 27/10 (14/11 sera, Mattia: a pezzi
        #    «ci mette molto di più»); una risposta persa si riprova da sola; una seconda registrazione nello stesso
        #    foglio va a capo, con la fine del testo di prima come contesto ──
        step[0] = "nota vocale, una trascrizione alla fine"
        pg.evaluate(MICROFONO, [[[7, 1.2], [3, 2.5]]])
        trascrizioni = lambda: pg.evaluate("JSON.parse(sessionStorage.getItem('finto.trascrizioni') || '[]')")
        gia = len(trascrizioni())
        pg.click("button.fab")
        pg.locator("#foglio button[aria-label='Registra una nota vocale']").click()
        ferma.wait_for(timeout=4000)
        assert "Ti ascolto: quando fermi, trascrivo" in pg.locator("#foglio p.meta").first.inner_text(), pg.locator("#foglio p.meta").first.inner_text()
        pg.wait_for_timeout(12000)  # due pause comprese: niente si trascrive mentre parli
        assert pg.locator("#foglio textarea").input_value() == "", "niente testo prima di Ferma"
        assert len(trascrizioni()) == gia, "nessuna trascrizione mentre registri"
        shot(pg, "18c-nota-vocale-lunga")
        pg.evaluate("sessionStorage.setItem('finto.trascrivi.cade', '1')")  # la risposta si perde: si riprova da sola
        ferma.click()
        pg.wait_for_function("document.querySelector('#foglio textarea').value.includes('Lezione di oggi')", timeout=15000)
        viste = trascrizioni()[gia:]
        assert len(viste) == 1 and viste[0]["pezzo"] == 0 and viste[0]["prima"] == "", f"una richiesta sola, con tutto l'audio: {viste}"
        assert viste[0]["kb"] > 15, f"i 12 secondi interi: {viste}"
        pg.locator("#foglio button[aria-label='Registra una nota vocale']").click()
        ferma.wait_for(timeout=4000)
        pg.wait_for_timeout(2500)
        ferma.click()
        pg.wait_for_function("document.querySelector('#foglio textarea').value.includes('pezzo 1')", timeout=15000)
        valore = pg.locator("#foglio textarea").input_value()
        assert valore == "Lezione di oggi con Marco: rovescio a due mani e split step prima della risposta al servizio.\n\npoi il pezzo 1 della dettatura.", repr(valore)
        assert trascrizioni()[-1]["prima"].endswith("risposta al servizio."), "la seconda con la fine del testo di prima"
        pg.locator("#foglio button[aria-label='Registra una nota vocale']").wait_for(timeout=4000)
        assert pg.evaluate(liberi), "microfono liberato dopo Ferma"
        pg.click("#foglio button[aria-label='Indietro']")  # niente salvato: resta da salvare
        pg.wait_for_selector(".vocali__riga")
        pg.click(".vocali__riga button[aria-label='Butta la registrazione']")
        pg.wait_for_timeout(5600)
        assert pg.evaluate(ARCHIVIO) == [0, 0]

        # ── Nota lunga: riaperta si legge dall'inizio, tutta, scorrendo il foglio ──
        step[0] = "nota lunga"
        righe = [f"Riga {i} della riunione" for i in range(1, 41)]
        pg.click("button.fab")
        pg.fill("#foglio textarea", "\n".join(righe))
        alta = pg.evaluate("(() => { const a = document.querySelector('#foglio textarea'); return a.scrollHeight - a.clientHeight; })()")
        assert alta <= 1, f"mentre scrivi il campo cresce col testo: {alta}px nascosti"
        conferma(pg)
        # Nell'elenco una riga sola: la prima riga fa da titolo, l'anteprima riprende da lì (due righe al più)
        riga = pg.locator(".voce-nota", has=pg.locator(".lezione__titolo", has_text="Riga 1 della riunione"))
        riga.wait_for()
        assert riga.locator(".lezione__anteprima").inner_text().startswith("Riga 2 della riunione"), riga.locator(".lezione__anteprima").inner_text()
        assert riga.locator("button.lezione").bounding_box()["height"] < 120, f"la nota lunga non riempie la pagina: {riga.locator('button.lezione').bounding_box()}"
        pg.wait_for_timeout(300)
        shot(pg, "19a-nota-lunga-elenco")
        # Toccandola si legge tutta, dall'inizio, scorrendo il foglio
        riga.locator("button.lezione").click()
        pg.wait_for_selector("#foglio h2 >> text=Riga 1 della riunione")
        pg.wait_for_selector("#foglio .lettura__testo >> text=Riga 40 della riunione")
        pg.wait_for_timeout(300)
        lettura = pg.evaluate("""(() => { const c = document.querySelector('#foglio .foglio__corpo');
          return { foglio: c.scrollTop, scorre: c.scrollHeight > c.clientHeight }; })()""")
        assert lettura["foglio"] == 0 and lettura["scorre"], f"si legge dall'inizio scorrendo il foglio: {lettura}"
        shot(pg, "19b-nota-lunga-lettura")
        # Modifica: il campo è alto quanto il testo, senza tastiera, dall'inizio
        conferma(pg)
        pg.wait_for_selector("#foglio h2 >> text=Nota")
        pg.wait_for_timeout(300)
        stato = pg.evaluate("""(() => { const a = document.querySelector('#foglio textarea');
          const c = document.querySelector('#foglio .foglio__corpo');
          return { nascosti: a.scrollHeight - a.clientHeight, campo: a.scrollTop, foglio: c.scrollTop,
                   scorre: c.scrollHeight > c.clientHeight, fuoco: document.activeElement === a,
                   cima: a.getBoundingClientRect().top }; })()""")
        assert stato["nascosti"] <= 1 and stato["campo"] == 0, f"la nota intera, senza scorrere il campo: {stato}"
        assert stato["foglio"] == 0 and stato["scorre"], f"si parte dall'inizio e si scorre il foglio: {stato}"
        assert not stato["fuoco"], f"aperta per leggere, senza tastiera: {stato}"
        assert stato["cima"] < 220, f"il testo comincia in alto: {stato}"
        shot(pg, "19-nota-lunga")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_timeout(400)
        # Toccando il testo da leggere si scrive lì (31/10): foglio della nota, tastiera, cursore sulla riga toccata
        step[0] = "tocco sul testo"
        riga.locator("button.lezione").click()
        pg.wait_for_selector("#foglio .lettura__testo >> text=Riga 40 della riunione")
        pg.wait_for_timeout(300)
        tocca_testo(pg, "#foglio .lettura__testo", "Riga 30 della riunione")
        pg.wait_for_selector("#foglio h2 >> text=Nota")
        c = cursore(pg)
        assert c["fuoco"] and c["campo"].startswith("TEXTAREA") and c["riga"] == "Riga 30 della riunione", f"cursore sulla riga toccata: {c}"
        assert dentro(c, "Riga 30 della riunione") and c["vista"], f"riga del cursore in vista, sopra la tastiera: {c}"
        pg.wait_for_timeout(200)
        shot(pg, "19c-nota-tocco")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_timeout(400)
        assert not pg.is_visible("#foglio"), "indietro chiude anche il foglio arrivato dal tocco"
        # Il titolo in testata si tocca anche lui
        riga.locator("button.lezione").click()
        pg.wait_for_selector("#foglio h2 >> text=Riga 1 della riunione")
        pg.wait_for_timeout(300)
        pg.click("#foglio .foglio__testa h2")
        pg.wait_for_selector("#foglio h2 >> text=Nota")
        assert pg.evaluate("document.activeElement.classList.contains('nota__titolo-campo')"), "toccando il titolo si scrive il titolo"
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_timeout(400)
        # ── Note dei progetti condivisi (7/11, richiesta di Mattia): sono della casa, come il progetto; quelle
        # dell'altra persona si leggono col suo nome, senza poterle cambiare. E il colore del progetto anche nel Diario ──
        step[0] = "note dei progetti condivisi"
        note_db = lambda: pg.evaluate("Object.fromEntries([...window.__finto.coll('journal_entries')].map(([k, v]) => [k, { vis: v.visibility, titolo: v.titolo || v.text.slice(0, 30), owner: v.ownerUid, projectId: v.projectId || null }]))")
        pg.click(".schede a[href='#/diario']")
        pg.click("button.pillola >> text=Circolo")
        pg.wait_for_selector("button.pillola.on >> text=Circolo")
        direttivo = next(k for k, v in note_db().items() if v["titolo"].startswith("Direttivo del circolo"))
        assert note_db()[direttivo]["vis"] == "private", "nota di un progetto solo mio: privata"
        # Il progetto diventa condiviso, color terra: la mia nota lo segue
        pg.click("button.btn--piatto >> text=Modifica progetto")
        pg.click("#foglio .pillola >> text=Condiviso")
        pg.click("#foglio .colore[data-colore='terra']")
        conferma(pg)
        pg.wait_for_function(f"window.__finto.coll('journal_entries').get('{direttivo}').visibility === 'shared'", timeout=4000)
        # La cartella su Drive del progetto lo segue (22/11): condivisa con l'altra persona
        pg.wait_for_function("[...window.__finto.coll('projects').values()].some((p) => p.name === 'Circolo' && p.cartella?.condivisaCon === 'giulia@example.com')", timeout=4000)
        assert any(c["azione"] == "allinea" for c in pg.evaluate("JSON.parse(sessionStorage.getItem('finto.cartelle'))")), "visibilità cambiata: la cartella si allinea"
        # Filtrato sul progetto, il Diario ne prende il colore: la tessera scelta, +, giorno delle note (terra: #9C6A4E, testo #7A4D33)
        pg.wait_for_selector("button.pillola--progetto.on[data-colore='terra']")
        segno = pg.locator("button.pillola.on >> text=Circolo").evaluate("e => getComputedStyle(e).boxShadow + ' | ' + getComputedStyle(e).backgroundColor")
        assert "rgb(156, 106, 78)" in segno.split(" | ")[0] and segno.endswith("rgba(0, 0, 0, 0)"), f"il filtro scelto è sottolineato del colore del progetto, senza sfondo (veste Righe, 26/12): {segno}"
        assert pg.locator("#view > button.fab.fab--tondo").evaluate("e => getComputedStyle(e).backgroundColor") == "rgb(156, 106, 78)", "il + nel colore del progetto"
        assert pg.locator(".voce-nota .lezione__giorno b").first.evaluate("e => getComputedStyle(e).color") == "rgb(122, 77, 51)", "il giorno nel colore del progetto"
        # Una nota scritta prima del 7/11 (ancora privata) e una della compagna, già condivisa; una sua privata non si vede
        pg.evaluate(f"""() => {{
          const F = window.__finto, [hid, casa] = [...F.coll('households').entries()][0];
          casa.memberNames = {{ ...(casa.memberNames || {{}}), 'uid-giulia': 'Giulia Bianchi' }};
          const pid = F.coll('journal_entries').get('{direttivo}').projectId;
          F.coll('journal_entries').get('{direttivo}').visibility = 'private';
          const base = {{ ownerUid: 'uid-giulia', householdId: hid, analyzed: false, updatedAt: new Date() }};
          F.coll('journal_entries').set('nota-giulia', {{ ...base, visibility: 'shared', projectId: pid, titolo: 'Sala libera il giovedì',
            text: 'Ho sentito il presidente: la sala è libera il giovedì sera', createdAt: new Date(Date.now() - 3600e3) }});
          F.coll('journal_entries').set('nota-giulia-privata', {{ ...base, visibility: 'private', titolo: 'Privata di Giulia', text: 'solo sua', createdAt: new Date() }});
          F.notify();
        }}""")
        # Riaprendo l'app (dopo qualche ora: l'allineamento all'avvio si fa al più ogni 6) le proprie note dei progetti
        # condivisi tornano condivise
        pg.evaluate("localStorage.removeItem('macroapp.note.allineate')")
        pg.reload()
        pg.wait_for_selector(".schede a[aria-current='page'][href='#/diario']", timeout=8000)
        pg.wait_for_function(f"window.__finto.coll('journal_entries').get('{direttivo}').visibility === 'shared'", timeout=4000)
        pg.wait_for_selector("button.pillola.on >> text=Circolo")
        sala = pg.locator(".voce-nota", has_text="Sala libera il giovedì")
        sala.wait_for(timeout=4000)
        assert sala.locator(".lezione__autore").inner_text().strip() == "Giulia", sala.inner_text()
        assert pg.locator(".voce-nota", has_text="Privata di Giulia").count() == 0, "le note private dell'altra persona non si vedono"
        assert pg.locator(".voce-nota", has_text="Direttivo del circolo").locator(".lezione__autore").count() == 0, "le mie senza nome"
        pg.wait_for_timeout(200)
        shot(pg, "26-diario-progetto-condiviso")
        # La sua nota la modifico anch'io (seconda richiesta del 7/11); in fondo, appena visibile, chi l'ha modificata per ultimo
        sala.locator("button.lezione").click()
        pg.wait_for_selector("#foglio h2 >> text=Sala libera il giovedì")
        assert pg.locator("#foglio .meta").first.inner_text().startswith("di Giulia · "), pg.locator("#foglio .meta").first.inner_text()
        assert pg.locator("#foglio .nota__modifica").count() == 0, "mai modificata a mano: niente riga"
        pg.click("#foglio .btn--conferma")
        pg.wait_for_selector("#foglio h2 >> text=Nota")
        # Solo i progetti condivisi e niente «Nessuno»: la nota resta visibile a Giulia
        assert [t.strip() for t in pg.locator("#foglio .segmenti", has=pg.locator(".pillola--progetto")).first.locator(".pillola").all_inner_texts()] == ["Circolo"]
        pg.fill("#foglio textarea", "Ho sentito il presidente: la sala è libera il giovedì sera e il martedì")
        conferma(pg)
        pg.wait_for_function("window.__finto.coll('journal_entries').get('nota-giulia').text.endsWith('il martedì')")
        g = pg.evaluate("(() => { const n = window.__finto.coll('journal_entries').get('nota-giulia'); return { da: n.modificataDa, at: !!n.modificataAt, owner: n.ownerUid, vis: n.visibility }; })()")
        assert g == {"da": "uid-test", "at": True, "owner": "uid-giulia", "vis": "shared"}, g
        sala.locator("button.lezione").click()
        pg.wait_for_selector("#foglio .nota__modifica")
        assert pg.locator("#foglio .nota__modifica").inner_text().startswith("Ultima modifica: tu, oggi alle "), pg.locator("#foglio .nota__modifica").inner_text()
        assert pg.locator("#foglio .foglio__barra button", has_text="Analizza").count() == 1, "si analizza anche la sua"
        pg.wait_for_timeout(200)
        shot(pg, "26b-nota-di-giulia")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_timeout(300)
        # Una nota nuova nel progetto condiviso nasce condivisa; una senza progetto resta mia
        pg.click("button.fab.fab--tondo")
        pg.wait_for_selector("#foglio button.pillola--progetto.on[data-colore='terra'] >> text=Circolo")
        assert pg.locator("#foglio button.pillola--progetto", has_text="Tennis").get_attribute("data-colore") == "giallo", "i progetti tra le scelte portano il loro colore"
        pg.fill("#foglio textarea", "Preparare l'ordine del giorno del direttivo")
        conferma(pg)
        pg.wait_for_selector(".lezione__titolo >> text=Preparare l'ordine del giorno del direttivo", timeout=6000)
        ordine = next(v for v in note_db().values() if v["titolo"].startswith("Preparare l'ordine"))
        assert ordine["vis"] == "shared" and ordine["owner"] == "uid-test", ordine
        # In «Tutte»: i progetti tra le scelte col loro colore, la nota di Giulia con l'etichetta del progetto nel suo colore
        pg.click("button.pillola >> text=Tutte")
        pg.wait_for_selector(".voce-nota >> text=Sala libera il giovedì")
        assert pg.locator("#view > button.fab.fab--tondo").get_attribute("data-colore") is None, "su Tutte il + torna dell'app"
        pillole_circolo = pg.locator("#view .segmenti button.pillola--progetto", has_text="Circolo")
        assert pillole_circolo.count() == 1 and pillole_circolo.get_attribute("data-colore") == "terra", f"il progetto tra le scelte, col suo colore: {pillole_circolo.evaluate_all('es => es.map((e) => e.outerHTML)')}"
        etichetta = pg.locator(".voce-nota", has_text="Sala libera il giovedì").locator(".progetto")
        colore = etichetta.evaluate("e => getComputedStyle(e).color") if etichetta.count() == 1 else etichetta.count()
        assert colore == "rgb(122, 77, 51)", f"etichetta nel colore del progetto: {colore}"
        pg.evaluate("window.scrollTo(0, 0)")
        pg.wait_for_timeout(200)
        shot(pg, "26c-diario-tutte-colori")
        # Il progetto torna solo mio: le mie note lo seguono, quella di Giulia (non posso cambiarla) resta condivisa
        pg.click("button.pillola >> text=Circolo")
        pg.click("button.btn--piatto >> text=Modifica progetto")
        pg.click("#foglio .pillola >> text=Solo io")
        conferma(pg)
        pg.wait_for_function(f"window.__finto.coll('journal_entries').get('{direttivo}').visibility === 'private'", timeout=4000)
        assert all(v["vis"] == "private" for v in note_db().values() if v["owner"] == "uid-test" and v["projectId"] == note_db()[direttivo]["projectId"]), note_db()
        assert note_db()["nota-giulia"]["vis"] == "shared"
        pg.click("button.pillola >> text=Tutte")

        # ── Barra in basso personalizzabile (3/11): sezioni e ordine per persona, progetti compresi ──
        step[0] = "barra in basso"
        menu(pg, "Barra in basso")
        pg.wait_for_selector("h3 >> text=Nella barra")
        pg.wait_for_selector("h3 >> text=Progetti")
        scelte = pg.locator(".blocco").nth(0)
        assert scelte.locator(".riga").count() == 4, "la barra di sempre"
        assert scelte.locator(".riga").nth(0).locator("span >> text=L'app si apre qui").count() == 1
        pg.click(".blocco:has(h3:text('Progetti')) .riga >> text=Tennis")
        pg.wait_for_selector(".schede a:nth-child(5) >> text=Tennis")
        tennis = pg.locator(".schede a", has_text="Tennis").get_attribute("href")
        assert tennis.startswith("#/progetto-"), f"route del progetto: {tennis}"
        pg.click(".blocco:has(h3:text('Pagine')) .riga >> text=Calendario")
        pg.wait_for_selector("text=Al massimo 5 sezioni")
        assert pg.locator(".schede a").count() == 5
        scelte.locator(".riga:has-text('Diario') .spunta").click()
        pg.wait_for_selector(".schede a:nth-child(1) >> text=Lista")
        assert pg.locator(".schede a", has_text="Diario").count() == 0, "il Diario non c'è più"
        pg.click(".blocco:has(h3:text('Pagine')) .riga >> text=Calendario")
        pg.wait_for_selector(".schede a:nth-child(5) >> text=Calendario")
        for _ in range(4): scelte.locator(".riga:has-text('Calendario') button[aria-label$='sposta su']").click()
        pg.wait_for_selector(".schede a:nth-child(1) >> text=Calendario")
        assert scelte.locator(".riga").nth(0).locator("span >> text=L'app si apre qui").count() == 1, "la prima è la pagina d'apertura"
        assert scelte.locator(".riga").nth(0).locator("button[aria-label$='sposta su']").is_disabled()
        pg.wait_for_timeout(2700)  # il toast se ne va
        pg.evaluate("window.scrollTo(0, 0)")
        shot(pg, "25-barra")
        utente = pg.evaluate("(() => { const s = JSON.parse(sessionStorage.getItem('finto.firestore')); return new Map(s.store.find(([c]) => c === 'users')[1]).get('uid-test'); })()")
        assert utente.get("barra") == ["calendario", "lista", "spese", "task", tennis[2:]], f"scelta salvata: {utente.get('barra')}"
        # Il progetto dalla barra: la sua pagina, col suo colore, e la barra lo segna
        pg.click(f".schede a[href='{tennis}']")
        pg.wait_for_selector("#page-title >> text=Tennis")
        pg.wait_for_selector(f".schede a[aria-current='page'][href='{tennis}']")
        assert pg.locator("html[data-colore='giallo']").count() == 1
        # Dal menu si arriva alla stessa sezione (non alla pagina Progetto generica)
        pg.click(".schede a[href='#/lista']")
        pg.wait_for_selector(".schede a[aria-current='page'][href='#/lista']")
        menu(pg, "Tennis")
        pg.wait_for_selector(f".schede a[aria-current='page'][href='{tennis}']")
        # Senza hash l'app si apre sulla prima sezione scelta
        pg.goto("http://127.0.0.1:8766/")
        pg.wait_for_selector(".schede a[aria-current='page'][href='#/calendario']", timeout=8000)
        pg.wait_for_selector("#page-title >> text=Calendario")
        assert pg.locator(".schede a").count() == 5, "la barra scelta anche dopo la riapertura"
        shot(pg, "25b-barra-apertura")

        # ── App chiusa durante la registrazione (14/11): riaprendo, la registrazione è in cima al Diario; toccandola si
        #    trascrive quello che manca e si salva come nota ──
        step[0] = "nota vocale ripresa"
        pg.goto("http://127.0.0.1:8766/#/diario")
        pg.wait_for_selector("#page-title >> text=Diario", timeout=8000)  # il Diario non è più in barra (prova della barra)
        pg.evaluate(MICROFONO, [[[4, 1.2]]])
        pg.click("button.fab")
        pg.locator("#foglio button[aria-label='Registra una nota vocale']").click()
        pg.locator("#foglio button[aria-label='Ferma la registrazione']").wait_for(timeout=4000)
        pg.wait_for_timeout(2600)
        pg.reload()
        pg.wait_for_selector(".vocali__riga", timeout=8000)
        assert "da trascrivere" in pg.locator(".vocali__riga").inner_text(), pg.locator(".vocali__riga").inner_text()
        pg.click(".vocali__apri")
        pg.wait_for_function("document.querySelector('#foglio textarea')?.value.includes('Lezione di oggi')", timeout=10000)
        conferma(pg)
        pg.wait_for_selector(".voce-nota .lezione__titolo >> text=Lezione di oggi con Marco")
        pg.wait_for_selector(".vocali", state="hidden")
        assert pg.evaluate(ARCHIVIO) == [0, 0], "salvata: niente resta sul telefono"

        # ── Chiedi (14/11): dal punto di domanda in testata del Diario, Invio chiede; la ricerca si vede mentre avviene,
        #    la risposta arriva con le fonti, si continua dal campo in fondo (anche se la risposta si perde), una fonte
        #    apre la nota; la pagina Chiedi elenca le domande ──
        step[0] = "chiedi"
        pg.click("button[aria-label='Chiedi']")
        pg.wait_for_selector("#foglio h2 >> text=Chiedi")
        pg.wait_for_function("document.activeElement?.getAttribute('aria-label') === 'Domanda'", timeout=3000)
        assert pg.locator("#foglio .btn--conferma").inner_text().strip() == "Chiedi"
        shot(pg, "26-chiedi-nuova")
        pg.locator("#foglio textarea").fill("Cosa ho imparato all'ultima lezione?")
        pg.locator("#foglio textarea").press("Enter")
        pg.wait_for_selector("#foglio .domanda__testo >> text=Cosa ho imparato all'ultima lezione?")
        pg.wait_for_selector("#foglio .domanda__attesa small >> text=Cerco nelle note", timeout=4000)
        shot(pg, "26a-chiedi-cerca")
        pg.wait_for_selector("#foglio .domanda__risposta >> text=rovescio a due mani", timeout=8000)
        assert pg.locator("#foglio .domanda__fonti .fonte").count() == 2, pg.locator("#foglio .domanda__fonti").inner_text()
        assert pg.locator("#foglio .domanda__attesa").count() == 0, "finita: niente più «Cerco…»"
        pg.wait_for_timeout(300)
        shot(pg, "26b-chiedi-risposta")
        pg.evaluate("sessionStorage.setItem('finto.chiedi.persa', '1')")  # la risposta della seconda domanda si perde
        pg.locator("#foglio .domanda__segui textarea").fill("E la spalla?")
        pg.locator("#foglio .domanda__segui textarea").press("Enter")
        pg.wait_for_selector("#foglio .domanda__risposta >> text=Seguito 2", timeout=8000)
        assert pg.locator("#foglio .domanda__turno").count() == 2
        pg.locator("#foglio .domanda__turno").first.locator(".fonte").first.click()
        pg.wait_for_selector("#page-title >> text=Diario", timeout=6000)
        # Il foglio di lettura della nota (Modifica in basso a destra)
        pg.wait_for_function("document.querySelector('#foglio .btn--conferma')?.textContent.trim() === 'Modifica'", timeout=6000)
        pg.click("#foglio button[aria-label='Indietro']")
        menu(pg, "Chiedi")
        riga = pg.locator(".voce-nota", has=pg.locator(".lezione__titolo", has_text="Cosa ho imparato all'ultima lezione?"))
        riga.wait_for(timeout=6000)
        assert "2 domande" in riga.inner_text(), riga.inner_text()
        pg.wait_for_timeout(300)
        shot(pg, "26c-chiedi-pagina")

        # ── Chiedi che agisce (14/11): le azioni proposte compaiono sotto la risposta, si confermano una per una e
        #    l'effetto è nel modulo (il task nei Task, l'evento spostato su Google Calendar, con la sua durata) ──
        step[0] = "chiedi che agisce"
        menu(pg, "Google")
        pg.click("button.fab >> text=Collega")
        pg.wait_for_selector(".blocco h3 >> text=mattia@example.com", timeout=8000)
        dopodomani = (_dt.date.today() + _dt.timedelta(days=2)).isoformat()
        tra3 = (_dt.date.today() + _dt.timedelta(days=3)).isoformat()
        cal["eventi"][CAL_CASA]["cenaR"] = {"id": "cenaR", "summary": "Cena dai Rossi", "iCalUID": "cenaR@g", "location": "Via Roma 3", "description": "Portare il dolce",
            "start": {"dateTime": f"{domani}T19:00:00Z"}, "end": {"dateTime": f"{domani}T21:00:00Z"}, "organizer": {"email": CAL_CASA, "self": True},
            "htmlLink": "https://calendar.google.com/event?eid=cenaR", "status": "confirmed"}
        azioni = [
            {"kind": "task", "summary": "Prenotare il campo da tennis", "payload": {"text": "Prenotare il campo da tennis", "due": tra3, "project": "", "people": "", "note": "", "visibilita": "private"}},
            {"kind": "event_update", "summary": "Spostare la cena dai Rossi a dopodomani alle 21", "payload": {"eventId": "cenaR", "calId": CAL_CASA, "serie": "", "calendario": "casa",
                "prima": {"titolo": "Cena dai Rossi", "giorno": domani, "ora": "19:00", "luogo": "Via Roma 3", "tuttoIlGiorno": False}, "nuovo": {"giorno": dopodomani, "ora": "21:00"}}},
        ]
        pg.evaluate("(a) => sessionStorage.setItem('finto.chiedi.azioni', a)", json.dumps(azioni))
        menu(pg, "Chiedi")
        pg.wait_for_selector("#page-title >> text=Chiedi")
        pg.click("button.fab")
        pg.wait_for_selector("#foglio h2 >> text=Chiedi")
        assert "niente cambia senza la tua spunta" in pg.locator("#foglio").inner_text()
        pg.locator("#foglio textarea").fill("Ricordami di prenotare il campo e sposta la cena dai Rossi a dopodomani alle 21")
        pg.locator("#foglio textarea").press("Enter")
        righe_az = pg.locator("#foglio .domanda__azioni .azione")
        righe_az.first.wait_for(timeout=8000)
        assert righe_az.count() == 2, pg.locator("#foglio .domanda__azioni").inner_text()
        ordine = pg.evaluate("[...document.querySelector('#foglio .domanda__turno').children].map((x) => x.className.split(' ').find((c) => c.startsWith('domanda__')))")
        assert ordine.index("domanda__azioni") == ordine.index("domanda__risposta") + 1, f"le azioni subito sotto la risposta: {ordine}"
        ev_az = pg.locator("#foglio .domanda__azioni .azione", has_text="Cena dai Rossi")
        t = ev_az.inner_text().lower()
        assert "evento spostato" in t and "21:00" in t and "era il" in t and "alle 19:00" in t, t
        assert ev_az.locator(".riga__giorno, .lezione__giorno, b").count() >= 1
        shot(pg, "26d-chiedi-azioni")
        pg.click("#foglio button[aria-label='Indietro']")
        riga = pg.locator(".voce-nota", has=pg.locator(".lezione__titolo", has_text="Ricordami di prenotare il campo"))
        riga.wait_for(timeout=6000)
        assert "2 azioni da confermare" in riga.inner_text(), riga.inner_text()
        riga.locator("button.lezione").click()
        righe_az.first.wait_for(timeout=6000)
        pg.locator("#foglio .domanda__azioni .azione", has_text="Prenotare il campo da tennis").locator("button.sì").click()
        pg.wait_for_selector("#toast >> text=Task aggiunto", timeout=6000)
        pg.wait_for_function("document.querySelectorAll('#foglio .domanda__azioni .azione').length === 1", timeout=4000)
        nuovo_task = pg.evaluate("[...window.__finto.coll('tasks').values()].find((t) => t.text === 'Prenotare il campo da tennis')")
        assert nuovo_task and nuovo_task["due"] == tra3 and nuovo_task["visibility"] == "private" and not nuovo_task["done"], nuovo_task
        ev_az.locator("button.sì").click()
        pg.wait_for_selector("#toast >> text=Evento spostato", timeout=6000)
        pg.wait_for_selector("#foglio .domanda__azioni", state="detached", timeout=4000)
        cena = cal["eventi"][CAL_CASA]["cenaR"]
        assert cena["start"]["dateTime"] == f"{dopodomani}T21:00:00" and cena["end"]["dateTime"] == f"{dopodomani}T23:00:00", f"spostata con le sue due ore: {cena}"
        assert cena["location"] == "Via Roma 3" and cena["description"] == "Portare il dolce" and cena["summary"] == "Cena dai Rossi", f"il resto non cambia: {cena}"
        props = pg.evaluate("[...window.__finto.coll('proposals').values()].filter((p) => p.source === 'chiedi').map((p) => [p.status, p.visibility, p.turno])")
        assert props == [["accepted", "private", 0], ["accepted", "private", 0]], props
        pg.click("#foglio button[aria-label='Indietro']")
        pg.click(".schede a[href='#/task']")
        pg.click("#view .segmenti .pillola >> text=Tutti")  # la pagina Task ricorda il filtro (era su Tennis)
        pg.wait_for_selector(".riga >> text=Prenotare il campo da tennis", timeout=6000)

        # ── Scorciatoie dell'icona (14/11, manifest.json → shortcuts) ──
        step[0] = "scorciatoie"
        pg.goto("http://127.0.0.1:8766/#/lista/nuova")
        pg.wait_for_selector("#foglio h2 >> text=Mi serve", timeout=8000)
        assert pg.evaluate("location.hash") == "#/lista"
        pg.click("#foglio button[aria-label='Indietro']")
        pg.goto("http://127.0.0.1:8766/#/chiedi/nuova")
        pg.wait_for_selector("#foglio h2 >> text=Chiedi", timeout=8000)
        pg.click("#foglio button[aria-label='Indietro']")
        pg.evaluate(MICROFONO, [[[3, 1.2]]])
        pg.goto("http://127.0.0.1:8766/#/diario/vocale")
        pg.evaluate(MICROFONO, [[[3, 1.2]]])  # la pagina nuova ha il microfono finto di Chromium: lo si risostituisce
        pg.wait_for_selector("#foglio button[aria-label='Ferma la registrazione']", timeout=8000)
        pg.wait_for_timeout(1500)
        pg.click("#foglio button[aria-label='Ferma la registrazione']")
        pg.wait_for_function("document.querySelector('#foglio textarea').value.length > 10", timeout=10000)
        conferma(pg)
        pg.wait_for_selector(".vocali", state="hidden")

        # ── Foto condivise da un'altra app (14/11): sw.js le mette in una cache, il Diario apre la nota con le foto ──
        step[0] = "foto condivise"
        jpg = base64.b64encode(open(os.path.join(HERE, "finto", "foto.jpg"), "rb").read()).decode()
        pg.evaluate("""async (b64) => { const b = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/jpeg' });
          const c = await caches.open('dd-condivisi'); await c.put('/condivisi/0-scontrino.jpg', new Response(b, { headers: { 'content-type': 'image/jpeg' } })); }""", jpg)
        pg.goto("http://127.0.0.1:8766/?share=1&text=Scontrino%20Esselunga&foto=1")
        pg.wait_for_selector("#foglio h2 >> text=Nuova nota", timeout=8000)
        pg.wait_for_selector("#foglio .foto-striscia--scelta .foto-striscia__foto img", timeout=8000)
        assert pg.locator("#foglio .taccuino textarea").input_value() == "Scontrino Esselunga", pg.locator("#foglio .taccuino textarea").input_value()
        assert pg.evaluate("caches.open('dd-condivisi').then((c) => c.keys()).then((k) => k.length)") == 0, "presa e tolta dalla cache"
        shot(pg, "27-foto-condivisa")
        conferma(pg)
        pg.wait_for_selector(".voce-nota .lezione__foto", timeout=8000)

        # ── L'agente sa cosa c'è già (14/11): una nota dice fatto un task aperto → «Task fatto», confermata lo chiude ──
        step[0] = "task fatto dalla nota"
        aperti = pg.evaluate("[...window.__finto.coll('tasks').entries()].filter(([, t]) => !t.done).map(([id, t]) => [id, t.text])")
        assert aperti, "c'è un task aperto"
        tid, testo_task = aperti[0]
        pg.click("button.fab")
        pg.fill("#foglio .taccuino textarea", f"Fatto: {testo_task.lower()}")
        conferma(pg)
        azione = pg.locator(".azione", has=pg.locator("small >> text=Task fatto"))
        azione.wait_for(timeout=8000)
        assert testo_task in azione.inner_text() and "la nota dice che è fatto" in azione.inner_text(), azione.inner_text()
        pg.wait_for_timeout(2800)  # il foglio è svanito e il toast se n'è andato
        shot(pg, "28-task-fatto")
        azione.locator("button.sì").click()
        pg.wait_for_selector("text=Task segnato fatto")
        assert pg.evaluate(f"window.__finto.coll('tasks').get('{tid}').done") is True

        # ── Ricerca nel Diario e note di una persona (14/11, scelte di Mattia: lente in testata, tocco sulla persona) ──
        step[0] = "ricerca nel diario"
        pg.evaluate("location.hash = '#/diario'")  # a questo punto la barra in basso è personalizzata, senza Diario
        pg.wait_for_selector("#page-title >> text=Diario")
        pg.click("#view .segmenti .pillola >> text=Tutte")
        # Dati: 120 note di settembre, sotto una nota d'agosto che non è tra le ultime 100; una nota del Tennis con gli
        # accenti; una lunga con la parola in fondo; Bruno Neri in rubrica e in tre note (due nelle persone, una nel testo).
        pg.evaluate("""(tennis) => { const F = window.__finto, U = 'uid-test', hid = F.coll('users').get(U).householdId;
          const J = F.coll('journal_entries');
          const n = (id, giorno, x) => J.set(id, { ownerUid: U, householdId: hid, visibility: 'private', analyzed: true, modello: 'sonnet', createdAt: new Date(giorno), temi: [], persone: [], ...x });
          for (let i = 0; i < 120; i++) n('riemp' + i, `2026-09-${String(1 + (i % 28)).padStart(2, '0')}T10:${String(i % 60).padStart(2, '0')}:00`, { titolo: `Appunto ${i}`, text: 'Niente di speciale.' });
          n('zaff', '2026-08-02T12:00:00', { titolo: 'Ricetta di casa', text: 'Risotto allo zafferano della nonna: brodo caldo, burro alla fine.' });
          n('accenti', '2026-11-10T18:00:00', { projectId: tennis, visibility: 'shared', titolo: 'Perché il rovescio non va', text: 'Il rovescio a due mani si blocca.' });
          n('rov2', '2026-11-09T18:00:00', { titolo: 'Video sul rovescio', text: 'Un video sul rovescio di Federer.' });
          n('lunga', '2026-11-08T18:00:00', { titolo: 'Domenica', text: 'Siamo andati al lago con gli amici e abbiamo camminato tutta la mattina lungo la riva, poi pranzo al rifugio con polenta e funghi, e la sera a casa una frittata con le erbe del giardino.' });
          F.coll('manual_entries').set('bruno', { ownerUid: U, householdId: hid, visibility: 'private', type: 'person', name: 'Bruno Neri', phone: '+39 333 000 1111', category: '', notes: '', createdAt: new Date() });
          n('b1', '2026-11-07T20:00:00', { titolo: 'Cena con Bruno', text: 'Bruno ha parlato del nuovo lavoro.', persone: [{ nome: 'Bruno Neri', voceId: 'bruno' }] });
          n('b2', '2026-11-03T20:00:00', { titolo: 'Calcetto', text: 'Partita del giovedì.', persone: [{ nome: 'Bruno Neri' }] });
          n('b3', '2026-10-20T20:00:00', { titolo: 'Trasloco', text: 'Ci ha aiutato Bruno Neri con il furgone.' });
          n('b4', '2026-10-18T20:00:00', { titolo: 'Un altro Bruno', text: 'Bruno del bar ha cambiato orari.' });
          F.notify(); }""", tennis_id)
        pg.wait_for_selector(".voce-nota[data-id='accenti']", timeout=6000)
        assert pg.locator(".voce-nota[data-id='zaff']").count() == 0, "la nota d'agosto non è tra le ultime 100"
        pg.click("header button[aria-label='Cerca nelle note']")
        pg.wait_for_selector("#view .cerca-campo:not([hidden])")
        assert pg.evaluate("document.activeElement?.getAttribute('aria-label')") == "Cerca nelle note", "la lente apre la tastiera"
        assert pg.locator("#view .stato-ai").is_hidden() and pg.locator("#view .prossimi").is_hidden(), "cercando, stato e prossimi giorni spariscono"
        campo = pg.locator("#view .cerca-campo input")
        def trovate(): return pg.evaluate("[...document.querySelectorAll('#view .voce-nota')].map((v) => v.dataset.id)")
        campo.fill("zafferano")
        pg.wait_for_selector(".voce-nota[data-id='zaff'] mark.trovato", timeout=6000)
        assert trovate() == ["zaff"], trovate()
        assert pg.locator("#view .cerca-esito").inner_text().startswith("1 nota"), pg.locator("#view .cerca-esito").inner_text()
        campo.fill("perche ROVESCIO")  # senza accenti, maiuscole indifferenti, tutte e due le parole
        pg.wait_for_selector(".voce-nota[data-id='accenti'] .lezione__titolo mark.trovato", timeout=4000)
        assert trovate() == ["accenti"], trovate()
        assert pg.locator(".voce-nota[data-id='accenti'] .lezione__titolo mark.trovato").all_inner_texts() == ["Perché", "rovescio"]
        campo.fill("frittata")  # in fondo a un testo lungo: l'estratto parte da lì
        pg.wait_for_selector(".voce-nota[data-id='lunga'] .lezione__anteprima mark.trovato", timeout=4000)
        assert pg.locator(".voce-nota[data-id='lunga'] .lezione__anteprima").inner_text().startswith("…"), "estratto intorno alla parola"
        campo.fill("rovescio")
        pg.wait_for_function("document.querySelectorAll('#view .voce-nota[data-id=\"accenti\"], #view .voce-nota[data-id=\"rov2\"]').length === 2", timeout=4000)
        pg.wait_for_timeout(300)
        shot(pg, "29-ricerca")
        pg.click("#view .segmenti .pillola >> text=Tennis")  # la ricerca si combina col progetto
        pg.wait_for_function("!document.querySelector('#view .voce-nota[data-id=\"rov2\"]')", timeout=4000)
        assert "accenti" in trovate() and "in Tennis" in pg.locator("#view .cerca-esito").inner_text()
        pg.click("#view .segmenti .pillola >> text=Tutte")
        campo.fill("xyzzy")
        pg.wait_for_selector("#view .cerca-esito >> text=Nessuna nota per «xyzzy»", timeout=4000)
        assert pg.locator("#view .voce-nota").count() == 0 and pg.locator("#view .vuoto").count() == 0, "una riga, non la pagina vuota"
        pg.click("#view button[aria-label='Chiudi la ricerca']")
        pg.wait_for_selector("#view .cerca-campo", state="hidden")
        assert pg.locator("#view .stato-ai").is_visible() and pg.locator(".voce-nota[data-id='zaff']").count() == 0, "chiusa, il Diario com'era"

        step[0] = "note di una persona"
        pg.locator(".voce-nota[data-id='b1'] button.lezione").click()
        pg.wait_for_selector("#foglio h2 >> text=Cena con Bruno")
        pg.click("#foglio .lettura__persone button.pillola >> text=Bruno Neri")
        pg.wait_for_selector("#view .pillola--persona >> text=Bruno Neri", timeout=6000)
        pg.wait_for_selector("#foglio", state="hidden", timeout=4000)
        pg.wait_for_function("document.querySelectorAll('#view .voce-nota').length === 3", timeout=6000)
        assert sorted(trovate()) == ["b1", "b2", "b3"], f"nelle persone o con nome e cognome nel testo, non «Bruno del bar»: {trovate()}"
        assert pg.locator("#view .cerca-esito").inner_text() == "3 note con Bruno Neri · scheda in rubrica", pg.locator("#view .cerca-esito").inner_text()
        pg.wait_for_timeout(300)
        shot(pg, "29b-persona")
        pg.click("#view .cerca-esito button >> text=scheda in rubrica")
        pg.wait_for_selector("#foglio .voce__note >> text=Note con Bruno Neri", timeout=6000)
        pg.wait_for_selector("#foglio .voce__note small >> text=3 note", timeout=6000)
        pg.wait_for_timeout(200)
        shot(pg, "29c-persona-rubrica")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.click("#view .pillola--persona")
        pg.wait_for_selector("#view .pillola--persona", state="detached", timeout=4000)
        assert pg.locator(".voce-nota[data-id='b3']").count() == 1 and pg.locator("#view .cerca-esito").is_hidden()
        # Da un'altra pagina: «Note con …» nella voce della rubrica porta al Diario filtrato.
        pg.click(".schede a[href='#/lista']")
        pg.wait_for_selector("#page-title >> text=Lista")
        pg.evaluate("""async () => { const m = await import('/js/modules/manuale/index.js'); const { leggiUno } = await import('/js/core/db.js');
          m.apriVoceManuale(await leggiUno('manual_entries', 'bruno')); }""")
        pg.click("#foglio .voce__note")
        pg.wait_for_selector("#page-title >> text=Diario", timeout=6000)
        pg.wait_for_selector("#view .pillola--persona >> text=Bruno Neri", timeout=6000)
        pg.wait_for_function("document.querySelectorAll('#view .voce-nota').length === 3", timeout=6000)
        # Nessun «null» scritto nella pagina (replaceChildren(null) lo scrive: successo due volte il 14/11)
        nulli = pg.evaluate("""() => { const g = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const out = [];
          for (let t = g.nextNode(); t; t = g.nextNode()) if (t.textContent.trim() === 'null') out.push(t.parentElement.className); return out; }""")
        assert not nulli, f"«null» scritto in: {nulli}"
        pg.click("#view .pillola--persona")

        # ── Cucina (29/11): ricette con le dosi adattate alle porzioni o a una dose scritta a mano, anche dentro i passi;
        #    conto alla rovescia di un passo; ingredienti in lista; una ricetta proposta dalla chat (connettore) ──
        step[0] = "cucina"
        menu(pg, "Cucina")
        pg.wait_for_selector("#page-title >> text=Cucina")
        pg.wait_for_selector("#view .vuoto >> text=Ancora nessuna ricetta")
        pg.click("button.fab")
        pg.wait_for_selector("#foglio h2 >> text=Nuova ricetta")
        campo_di = lambda nome: pg.locator(f"#foglio .campo:has(label:text-is('{nome}')) textarea, #foglio .campo:has(label:text-is('{nome}')) input")
        pg.fill("#foglio .nota__titolo-campo", "Pane di casa")
        campo_di("Ingredienti").fill("500 g farina 0\n350 ml acqua\n2 cucchiaini di sale\nolio")
        campo_di("Preparazione").fill("Impasto: mescola {farina} e {acqua}, poi {sale}.\nCuoci 35 minuti a 230 gradi.")
        conferma(pg)
        pg.wait_for_selector("#toast >> text=Ricetta aggiunta")
        riga = pg.locator("#view .riga", has_text="Pane di casa")
        riga.wait_for()
        assert "4 porzioni · 4 ingredienti · 35 min" in riga.inner_text(), riga.inner_text()
        pane = pg.evaluate("[...window.__finto.coll('recipes')].map(([id, r]) => ({ id, ...r }))[0]")
        assert pane["visibility"] == "shared" and [i["unita"] for i in pane["ingredienti"]] == ["g", "ml", "cucchiaino", ""], pane
        assert pane["ingredienti"][3]["quantita"] is None and pane["passi"][0]["titolo"] == "Impasto" and pane["passi"][1]["secondi"] == 2100, pane
        assert pane["passi"][0]["testo"] == "mescola {%s} e {%s}, poi {%s}." % tuple(i["id"] for i in pane["ingredienti"][:3]), pane["passi"][0]
        riga.click()
        pg.wait_for_selector("#foglio h2 >> text=Pane di casa")
        dosi = lambda: [d.strip().replace("\n", " ") for d in pg.locator("#foglio .ingrediente__dose").all_inner_texts()]
        passo1 = lambda: pg.locator("#foglio .passo__testo").first.inner_text()
        assert dosi() == ["500 g", "350 ml", "2 cucchiaini", ""], dosi()
        assert passo1() == "mescola 500 g di farina 0 e 350 ml di acqua, poi 2 cucchiaini di sale.", passo1()
        assert pg.locator("#foglio .ricetta__originali").count() == 0
        pg.click("#foglio button[aria-label='Una porzione in più']")
        pg.click("#foglio button[aria-label='Una porzione in più']")
        assert pg.inner_text("#foglio .ricetta__quante") == "6" and dosi() == ["750 g", "525 ml", "3 cucchiaini", ""], dosi()
        assert passo1() == "mescola 750 g di farina 0 e 525 ml di acqua, poi 3 cucchiaini di sale.", passo1()
        # In lista con le dosi adattate
        pg.click("#foglio .foglio__barra button >> text=In lista")
        pg.wait_for_selector("#toast >> text=4 ingredienti in lista")
        in_lista = pg.evaluate("Object.fromEntries([...window.__finto.coll('shopping_items').values()].filter((v) => !v.done).map((v) => [v.text, v.detail || '']))")
        assert in_lista.get("Farina 0") == "750 g" and in_lista.get("Acqua") == "525 ml" and in_lista.get("Olio") == "", in_lista
        # Una dose scritta a mano: il resto la segue (anche le porzioni), e oltre il chilo cambia unità
        pg.click("#foglio .ingrediente__dose >> nth=0")
        campo_dose = pg.locator("#foglio .ingrediente__campo")
        campo_dose.wait_for()
        assert campo_dose.input_value() == "750", campo_dose.input_value()
        campo_dose.fill("1200")
        campo_dose.press("Enter")
        pg.wait_for_function("document.querySelector('#foglio .ricetta__quante').textContent === '9,6'")
        assert dosi() == ["1,2 kg", "840 ml", "4 ¾ cucchiaini", ""], dosi()
        pg.wait_for_timeout(150)
        shot(pg, "31-cucina-ricetta")
        assert pg.evaluate("document.documentElement.scrollWidth") <= 390
        # Toccata e lasciata com'è, una dose non cambia niente
        pg.click("#foglio .ingrediente__dose >> nth=1")
        pg.locator("#foglio .ingrediente__campo").press("Enter")
        assert dosi() == ["1,2 kg", "840 ml", "4 ¾ cucchiaini", ""], dosi()
        # Conto alla rovescia del passo con un tempo
        tempo = pg.locator("#foglio .passo__tempo")
        assert tempo.count() == 1 and tempo.inner_text().strip() == "35 min", tempo.inner_text()
        tempo.click()
        pg.wait_for_function("/^3[45]:\\d\\d$/.test(document.querySelector('#foglio .passo__tempo').textContent.trim())")
        assert "on" in tempo.get_attribute("class")
        tempo.click()
        assert tempo.inner_text().strip() == "35 min" and "on" not in tempo.get_attribute("class")
        # L'adattamento resta su questo telefono; «torna a 4» lo toglie
        pg.click("#foglio button[aria-label='Indietro']")
        riga.click()
        pg.wait_for_selector("#foglio .ricetta__originali >> text=torna a 4")
        assert dosi()[0] == "1,2 kg"
        pg.click("#foglio .ricetta__originali")
        assert dosi() == ["500 g", "350 ml", "2 cucchiaini", ""] and pg.inner_text("#foglio .ricetta__quante") == "4"
        # Modifica: gli ingredienti uno per riga, i passi con i nomi tra graffe; gli id restano
        conferma(pg)
        pg.wait_for_selector("#foglio h2 >> text=Modifica ricetta")
        assert campo_di("Ingredienti").input_value() == "500 g farina 0\n350 ml acqua\n2 cucchiaini sale\nolio", campo_di("Ingredienti").input_value()
        assert campo_di("Preparazione").input_value() == "Impasto: mescola {farina 0} e {acqua}, poi {sale}.\nCuoci 35 minuti a 230 gradi.", campo_di("Preparazione").input_value()
        campo_di("Porzioni").fill("2")
        conferma(pg)
        pg.wait_for_selector("#toast >> text=Ricetta aggiornata")
        dopo = pg.evaluate(f"window.__finto.coll('recipes').get('{pane['id']}')")
        assert dopo["porzioni"] == 2 and [i["id"] for i in dopo["ingredienti"]] == [i["id"] for i in pane["ingredienti"]] and dopo["passi"] == pane["passi"], dopo
        # Dalla chat di claude.ai (connettore): una ricetta è una proposta; confermata entra nella Cucina, della casa
        pg.evaluate("""() => {
          const F = window.__finto, hid = [...F.coll('households').keys()][0];
          F.coll('proposals').set('ricetta1', { ownerUid: 'uid-test', householdId: hid, visibility: 'private', source: 'mcp', status: 'pending', sourceEntryId: null,
            kind: 'recipe', summary: 'Ricetta: besciamella', createdAt: new Date(),
            payload: { nome: 'Besciamella', descrizione: 'La base per le lasagne', porzioni: 4, visibilita: 'shared', note: '',
              ingredienti: [{ nome: 'burro', quantita: 50, unita: 'g' }, { nome: 'farina 00', quantita: 50, unita: 'g' }, { nome: 'latte', quantita: 500, unita: 'ml' }, { nome: 'noce moscata', quantita: null, unita: '' }],
              passi: [{ titolo: 'Roux', testo: 'Sciogli {burro} e unisci {farina 00}.', minuti: 2 }, { titolo: '', testo: 'Versa {latte} a filo e cuoci mescolando.', minuti: 10 }] } });
          F.notify();
        }""")
        menu(pg, "Azioni da confermare")
        proposta = pg.locator("#view .azione", has_text="Besciamella")
        proposta.wait_for()
        assert "Ricetta · dalla chat" in proposta.locator(".testo > small").text_content(), proposta.inner_text()
        assert "4 porzioni · 4 ingredienti · 12 min" in proposta.inner_text(), proposta.inner_text()
        proposta.locator("button.nota__apri").click()
        pg.wait_for_selector("#view .sintesi-proposta >> text=1. Roux: Sciogli burro e unisci farina 00.")
        pg.wait_for_timeout(150)
        shot(pg, "31b-cucina-proposta")
        proposta.locator("button.sì").click()
        pg.wait_for_selector("#toast >> text=Ricetta aggiunta alla Cucina")
        besc = pg.evaluate("[...window.__finto.coll('recipes').values()].find((r) => r.nome === 'Besciamella')")
        assert besc and besc["visibility"] == "shared" and besc["fonte"] == "chat" and [p["secondi"] for p in besc["passi"]] == [120, 600], besc
        menu(pg, "Cucina")
        pg.wait_for_function("document.querySelectorAll('#view .riga').length === 2")
        assert pg.locator("#view .vuoto").count() == 0
        pg.locator("#view .riga", has_text="Besciamella").click()
        pg.wait_for_selector("#foglio .passo__titolo >> text=Roux")
        assert pg.locator("#foglio .passo__testo").first.inner_text() == "Sciogli 50 g di burro e unisci 50 g di farina 00."
        pg.click("#foglio button[aria-label='Una porzione in meno']")
        assert pg.locator("#foglio .passo__testo").nth(1).inner_text() == "Versa 375 ml di latte a filo e cuoci mescolando."
        pg.wait_for_timeout(150)
        shot(pg, "31c-cucina-besciamella")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_timeout(200)
        shot(pg, "31d-cucina")

        # ── Congedi (1/12): il piano dei congedi per una nascita. Senza piano il + apre i dati; poi tre pillole in alto
        #    (Insieme e le due persone), scadenze calcolate dalla data con la spunta della casa, fogli di «Cosa spetta» ──
        step[0] = "congedi"
        menu(pg, "Congedi")
        pg.wait_for_selector("#page-title >> text=Congedi")
        pg.wait_for_selector("#view .vuoto >> text=Nessun piano dei congedi")
        pg.click("#view > button.fab")
        pg.wait_for_selector("#foglio h2 >> text=Nuovo piano")
        conferma(pg)  # senza la data il foglio resta aperto
        pg.wait_for_timeout(150)
        assert pg.locator("#foglio h2").inner_text() == "Nuovo piano" and pg.evaluate("window.__finto.coll('leave_plans').size") == 0
        pg.fill("#foglio input[type=date]:not([data-campo])", "2027-03-10")
        pg.fill("#foglio input[inputmode=decimal]:not([data-campo])", "20")
        pg.fill("#foglio input[inputmode=numeric]", "24.000")
        conferma(pg)
        pg.wait_for_selector("#toast >> text=Piano creato")
        piano_db = lambda: pg.evaluate("[...window.__finto.coll('leave_plans')].map(([id, r]) => ({ id, nascita: r.nascita, dipendente: r.dipendente, integrazione: r.integrazione, reddito: r.reddito, fatte: r.fatte, visibility: r.visibility }))[0]")
        piano = piano_db()
        assert piano["nascita"] == "2027-03-10" and piano["dipendente"] == "uid-test" and piano["integrazione"] == 20 and piano["reddito"] == 24000, piano
        assert piano["visibility"] == "shared" and piano["fatte"] == [], piano
        pg.wait_for_selector("#view .segmenti .pillola.on >> text=Insieme")
        pillole = pg.locator("#view .segmenti .pillola").all_inner_texts()
        assert pillole[:2] == ["Insieme", "Tu"] and len(pillole) == 3, pillole
        assert pg.locator("#view > button.fab").is_hidden(), "con il piano il + non c'è"
        ids = lambda: pg.evaluate("[...document.querySelectorAll('#view .riga--task')].map((r) => r.dataset.id)")
        assert ids()[:4] == ["maternita", "paternita-inizio", "paternita-avviso", "nascita"] and ids()[-1] == "nido", ids()
        mat = pg.locator("#view .riga--task[data-id='maternita']")
        assert mat.locator(".riga__giorno b").inner_text() == "10" and pillole[2] in mat.locator(".testo span").inner_text(), mat.inner_text()
        assert pg.locator("#view .riga--task[data-id='assegno'] .riga__giorno b").inner_text() == "8", "120 giorni dal 10 marzo: 8 luglio"
        # Il link alla pagina del servizio sotto la scadenza (scheda INPS della maternità della Gestione separata)
        assert "gestione-separata" in mat.locator("a.riga__link").get_attribute("href") and mat.locator("a.riga__link").get_attribute("target") == "_blank"
        # Il primo anno: i periodi e, dal 29/12, i sostegni, la nascita; Quanto entra con le due persone e le percentuali a destra
        assert pg.evaluate("[...document.querySelectorAll('#view .anno__riga')].map((r) => r.dataset.id)") == ["maternita", "paternita", "parentale", "riposi", "contributo", "assegno", "nido"]
        assert pg.locator("#view .anno__riga--tu").count() == 3 and pg.locator("#view .anno__riga--altra").count() == 2
        assert pg.locator("#view .anno__segno--nascita").count() == 1
        assert pg.locator("#view .quanto__chi").all_inner_texts()[0].lower() == "tu", pg.locator("#view .quanto__chi").all_inner_texts()
        assert pg.locator("#view .riga[data-id='parentale'] .riga__valore").inner_text() == "100%"
        assert pg.locator("#view .riga[data-id='maternita'] .riga__valore").inner_text() == "80%"
        # In scuro, come lo usa Mattia: la linea del primo anno e Quanto entra (schermate da guardare, non controlli)
        pg.evaluate("document.documentElement.setAttribute('data-tema', 'notte')")
        pg.locator("#view .anno").scroll_into_view_if_needed()
        pg.wait_for_timeout(150)
        shot(pg, "32c-congedi-anno-scuro")
        pg.locator("#view .riga[data-id='dopo']").scroll_into_view_if_needed()
        pg.wait_for_timeout(150)
        shot(pg, "32d-congedi-quanto-scuro")
        pg.evaluate("document.documentElement.setAttribute('data-tema', 'giorno'); window.scrollTo(0, 0)")
        mat.locator("button.spunta").click()
        pg.wait_for_selector("#view .riga--task.fatta[data-id='maternita']")
        assert piano_db()["fatte"] == ["maternita"] and ids()[-1] == "maternita", (piano_db(), ids())
        pg.wait_for_timeout(150)
        shot(pg, "32-congedi")
        pg.click("#view .segmenti .pillola[data-vista='dip']")
        pg.wait_for_selector("#view .riga[data-id='parentale']")
        assert set(ids()) == {"paternita-inizio", "paternita-avviso", "riposi", "parentale-domanda", "parentale-inizio", "parentale-fine", "paternita-fine", "riposi-fine"}, ids()
        assert "3 mesi, poi 50% fino al sesto" in pg.locator("#view .riga[data-id='parentale']").inner_text()
        assert pg.evaluate("[...document.querySelectorAll('#view .anno__riga')].map((r) => r.dataset.id)") == ["paternita", "parentale", "riposi"], "solo i periodi di chi guardi"
        assert pg.locator("#view .quanto__chi").count() == 0
        pg.click("#view .riga[data-id='parentale']")
        pg.wait_for_selector("#foglio h2 >> text=Congedo parentale")
        testo = pg.locator("#foglio .sintesi-testo").inner_text()
        assert "100% (80% INPS + 20% azienda)" in testo and "10 marzo 2033" in testo and "10 marzo 2041" in testo, testo
        assert pg.locator("#foglio .foglio__barra").count() == 0, "foglio di sola lettura: niente barra"
        pg.wait_for_timeout(150)
        shot(pg, "32b-congedi-parentale")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.click("#view .riga:not(.riga--task)[data-id='riposi']")  # la riga di «Cosa spetta», non la scadenza
        pg.wait_for_selector("#foglio h2 >> text=Riposi giornalieri")
        testo = pg.locator("#foglio .sintesi-testo").inner_text()
        assert "Spettano a te perché l'altra persona è autonoma." in testo, testo
        assert pg.locator("#foglio .fascia").text_content() == "Dove si chiede" and pg.locator("#foglio a.riga").count() == 2
        assert "riposi-giornalieri" in pg.locator("#foglio a.riga").first.get_attribute("href")
        pg.click("#foglio button[aria-label='Indietro']")
        # I testi parlano a chi guarda, chiunque sia (1/12): in seconda persona a chi legge, col nome all'altra.
        testi = pg.evaluate("""async () => {
          const c = await import('/js/core/congedo.js');
          const piano = { nascita: '2027-03-10', integrazione: 20, reddito: 24000 };
          const io = Object.fromEntries(c.strumenti(piano, { dip: { tu: true, nome: 'Marco' }, aut: { tu: false, nome: 'Giulia' } }).map((s) => [s.id, s.testo]));
          const lei = Object.fromEntries(c.strumenti(piano, { dip: { tu: false, nome: 'Marco' }, aut: { tu: true, nome: 'Giulia' } }).map((s) => [s.id, s.testo]));
          return { io, lei };
        }""")
        io, lei = testi["io"], testi["lei"]
        assert io["parentale"].startswith("Hai fino a 6 mesi, 7 se ne prendi almeno 3.") and "Se Giulia usa solo i suoi 3, arrivi a 6." in io["parentale"], io["parentale"]
        assert lei["parentale"].startswith("Marco ha fino a 6 mesi, 7 se ne prende almeno 3.") and "Se usi solo i tuoi 3, Marco arriva a 6." in lei["parentale"], lei["parentale"]
        assert "Spettano a Marco perché sei autonoma." in lei["riposi"] and "Spettano a te perché Giulia è autonoma." in io["riposi"]
        assert "Puoi continuare a lavorare" in lei["maternita"] and "Giulia può continuare a lavorare" in io["maternita"]
        assert "Quando sei in congedo parentale, Marco perde i riposi giornalieri: conviene prenderlo quando Marco è già in congedo." in lei["dopo"], lei["dopo"]
        assert "**Nascita**: Marco prende i 10 giorni di paternità; ricevi l'indennità di maternità e riduci il lavoro" in lei["incastro"], lei["incastro"]
        for vista in (io, lei):
            for k, t in vista.items():
                assert not re.search(r"\b(padre|madre|undefined|null)\b", t), (k, t)
        pg.click("#view .segmenti .pillola[data-vista='aut']")
        cosa = pg.locator("#view .riga:not(.riga--task)[data-id='maternita']")
        cosa.wait_for()
        assert "circa 7.943 €" in cosa.inner_text(), cosa.inner_text()
        assert ids() == ["parto", "toscana", "maternita-fine", "contributo", "maternita"], ids()
        pg.click("#view .segmenti .pillola[data-vista='insieme']")
        pg.click("#view .riga[data-id='dati']")
        pg.wait_for_selector("#foglio h2 >> text=Dati del piano")
        assert pg.input_value("#foglio input[type=date]:not([data-campo])") == "2027-03-10" and pg.input_value("#foglio input[inputmode=decimal]:not([data-campo])") == "20"
        pg.fill("#foglio input[type=date]:not([data-campo])", "2027-03-15")
        # 29/12: i mesi di parentale e la fascia ISEE stanno nei dati; il piano e i sostegni seguono
        pg.fill("#foglio [data-campo=mesi]", "1,5")
        pg.click("#foglio [data-campo=isee] .pillola >> text=Oltre")
        pg.locator("#foglio [data-campo=isee]").scroll_into_view_if_needed()
        shot(pg, "32e-congedi-dati")
        conferma(pg)
        pg.wait_for_selector("#toast >> text=Piano aggiornato")
        pg.wait_for_function("document.querySelector('#view .riga--task[data-id=\"nascita\"] .riga__giorno b')?.textContent === '15'")
        assert piano_db()["fatte"] == ["maternita"], "correggere la data non tocca le spunte"
        extra = lambda: pg.evaluate("[...window.__finto.coll('leave_plans').values()].map((r) => [r.parentaleMesi, r.parentaleDal, r.isee])[0]")
        assert extra() == [1.5, None, "sopra"], extra()
        assert "un mese e mezzo, dal 15 giu al 30 lug" in pg.locator("#view .riga:not(.riga--task)[data-id='parentale']").inner_text()
        assert pg.locator("#view .anno__riga[data-id='parentale'] .anno__nome").inner_text() == "Parentale al 100%: un mese e mezzo"
        assert pg.locator("#view .anno__riga[data-id='riposi'] .anno__barra").count() == 2, "i riposi si fermano durante il parentale"
        assert "nuovi-nati" not in ids() and {"assegno", "bonus-nido", "contributo", "fondo", "toscana", "parentale-domanda"} <= set(ids()), ids()
        assert pg.locator("#view .riga[data-id='nuovi-nati'], #view .riga[data-id='nidi-gratis']").count() == 0
        assert pg.locator("#view .riga:not(.riga--task)[data-id='bonus-nido'] .riga__valore").inner_text() == "1.500 €"
        pg.evaluate("document.documentElement.setAttribute('data-tema', 'notte')")
        pg.locator("#view .anno").scroll_into_view_if_needed()
        pg.wait_for_timeout(150)
        shot(pg, "32f-congedi-anno-isee-scuro")
        pg.locator("#view .riga[data-id='assegno']:not(.riga--task)").scroll_into_view_if_needed()
        shot(pg, "32g-congedi-sostegni-scuro")
        pg.locator("#view .riga--task[data-id='bonus-nido']").scroll_into_view_if_needed()
        shot(pg, "32h-congedi-scadenze-scuro")
        pg.evaluate("document.documentElement.setAttribute('data-tema', 'giorno')")
        pg.click("#view .riga[data-id='esclusi']")
        pg.wait_for_selector("#foglio h2 >> text=Cosa non vi spetta")
        assert "Bonus nuovi nati" in pg.locator("#foglio .sintesi-testo").inner_text()
        pg.click("#foglio button[aria-label='Indietro']")
        pg.click("#view .riga[data-id='fonti']")
        pg.wait_for_selector("#foglio h2 >> text=Fonti")
        assert pg.locator("#foglio a.riga").count() == 19
        pg.click("#foglio button[aria-label='Indietro']")
        nulli = pg.evaluate("""() => { const g = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const out = [];
          for (let t = g.nextNode(); t; t = g.nextNode()) if (t.textContent.trim() === 'null') out.push(t.parentElement.className); return out; }""")
        assert not nulli, f"«null» scritto in: {nulli}"
        # Dalla chat di claude.ai (connettore, 1/12): i dati del piano arrivano come proposta; confermata, corregge il piano
        # che c'è e lascia le spunte
        pg.evaluate("""(pid) => {
          const F = window.__finto, hid = [...F.coll('households').keys()][0];
          F.coll('proposals').set('congedo1', { ownerUid: 'uid-test', householdId: hid, visibility: 'private', source: 'mcp', status: 'pending', sourceEntryId: null,
            kind: 'leave_plan', summary: 'Piano dei congedi', createdAt: new Date(),
            payload: { nascita: '2027-03-12', dipendente: 'uid-test', integrazione: 25, reddito: null, parentaleMesi: 2, parentaleDal: null, isee: null, pianoId: pid, visibilita: 'shared' } });
          F.notify();
        }""", piano_db()["id"])
        menu(pg, "Azioni da confermare")
        proposta = pg.locator("#view .azione", has_text="Dati del piano dei congedi")
        proposta.wait_for()
        assert "Piano dei congedi · dalla chat" in proposta.locator(".testo > small").text_content(), proposta.inner_text()
        assert "nascita · tu sei dipendente · integrazione 25% · parentale 2 mesi · corregge il piano che c'è" in proposta.inner_text(), proposta.inner_text()
        assert proposta.locator(".riga__giorno b").inner_text() == "12", proposta.inner_text()
        proposta.locator("button.sì").click()
        pg.wait_for_selector("#toast >> text=Piano dei congedi aggiornato")
        piano = piano_db()
        assert piano["nascita"] == "2027-03-12" and piano["integrazione"] == 25 and piano["reddito"] is None and piano["fatte"] == ["maternita"], piano
        assert pg.evaluate("window.__finto.coll('leave_plans').size") == 1, "un piano solo"
        assert extra() == [2, None, "sopra"], ("ciò che la proposta non dice resta", extra())

        # ── Partite (tennis, 14/12): giocatori, «Voglio giocare» (orari dalle abitudini, persone, messaggio che si scrive da
        #    solo), un tocco per persona su WhatsApp, risposte, partita fissata, conferma, campo, abitudini ──
        step[0] = "tennis"
        menu(pg, "Partite")  # non «Tennis»: nel menu c'è già il progetto con quel nome
        pg.wait_for_selector("#page-title >> text=Partite")
        pg.wait_for_selector("#view .vuoto >> text=Nessuna partita in vista")
        assert "Comincia dalla scheda Giocatori" in pg.inner_text("#view .vuoto")
        # Le frasi e i messaggi (core/tennis.js), con date fisse: lunedì 14 dicembre 2026 alle 10
        frasi = pg.evaluate("""(async () => {
          const t = await import('/js/core/tennis.js');
          const oggi = new Date(2026, 11, 14, 10, 0), prefs = t.abitudini({ luogo: ' Borgo ', sito: 'http://no', feriali: ['19:00', 'boh', '18:00'] });
          const orari = [{ giorno: '2026-12-19', ora: '10:00' }, { giorno: '2026-12-17', ora: '19:00' }];
          const giorni = t.giorniProposti({ da: oggi, prefs, eventi: [{ inizio: new Date(2026, 11, 15, 18, 30), fine: new Date(2026, 11, 15, 19, 30), titolo: 'Cena' },
            { inizio: new Date(2026, 11, 16), fine: new Date(2026, 11, 17), titolo: 'Ferie', tuttoIlGiorno: true }], altri: [{ giorno: '2026-12-30', ora: '07:30' }] });
          const partite = [{ stato: 'fissata', giorno: '2026-12-01', ora: '19:00', con: 'a', inviti: [{ pid: 'a', stato: 'si', quando: 1 }, { pid: 'b', stato: 'no', quando: new Date(2026, 11, 11).getTime() }, { pid: 'c', stato: 'da_mandare' }] }];
          const sue = t.abitudini({ giorni: { 5: [], 1: ['21:00'] }, feriali: ['19:00'], messaggi: { inviti: [' ', 'Si gioca {quando}?'], conferma: '' } });
          return {
            sue, sueFrase: t.abitudiniInFrase(sue), venerdi: t.giorniProposti({ da: oggi, prefs: sue }).map((g) => g.giorno), tutti: t.giorniProposti({ da: oggi, prefs: sue, tutti: true }).length,
            dalNome: t.perNome('{nome}, si gioca?', ''), soprannome: t.perNome('Ciao {nome}!', 'Luca Bianchi', 'Lu'), esteso: [t.giornoEsteso('2026-12-14', oggi), t.giornoEsteso('2026-12-17', oggi)],
            unAltro: t.unInvito(['a', 'b'], 'b'), modello: t.testoInvito({ orari: [{ giorno: '2026-12-15', ora: '19:00' }], durata: 90, modello: 'Si gioca {quando} {dove}, {durata}?' }, oggi),
            prefs, giorni: giorni.map((g) => [g.giorno, g.ore.map((o) => o.ora + (o.occupato ? ' ' + o.occupato : '')).join(',')]),
            frase: t.orariInFrase(orari, oggi), doppia: t.orariInFrase([...orari, { giorno: '2026-12-17', ora: '18:00' }], oggi),
            vicini: t.orariInFrase([{ giorno: '2026-12-14', ora: '20:00' }, { giorno: '2026-12-15', ora: '18:30' }, { giorno: '2026-12-24', ora: '01:00' }], oggi),
            invito: t.testoInvito({ orari: [{ giorno: '2026-12-15', ora: '19:00' }], durata: 90, luogo: 'Borgo' }, oggi),
            conferma: t.perNome(t.testoConferma({ giorno: '2026-12-15', ora: '19:00', luogo: 'Borgo', campo: true }, oggi), 'Luca Bianchi'),
            senza: t.perNome('Ciao {nome}! Ti va?', ''), link: t.linkWhatsApp('333 1234567', 'Ciao Luca!'), linkVuoto: t.linkWhatsApp('', 'a b'),
            telegram: [t.linkMessaggio({ telefono: '333 1234567', canale: 'telegram' }, 'Ciao Lu!'), t.linkMessaggio({ telefono: '333 1234567', canale: 'telegram', telegram: '@lu_bianchi' }, 'Ciao'),
              t.linkMessaggio({ canale: 'telegram' }, 'a b'), t.linkMessaggio({ telefono: '333 1234567' }, 'Ciao'), t.utenteTelegram('https://t.me/lu_bianchi'), t.utenteTelegram('due parole'),
              t.sottoGiocatore({ id: 'c', canale: 'telegram', telegram: 'cino_t' }, partite, oggi), t.abitudini({ durata: 120 }).durata],
            sotto: ['a', 'b', 'c'].map((id) => t.sottoGiocatore({ id, telefono: id === 'c' ? '' : '333', livello: id === 'a' ? '4.1' : '' }, partite, oggi)),
            ordine: t.perInvito([{ id: 'a', nome: 'Aldo' }, { id: 'b', nome: 'Bea' }, { id: 'c', nome: 'Cino' }], partite, oggi).map((g) => g.nome),
            passata: [t.passata(partite[0], oggi), t.passata({ stato: 'aperta', orari, durata: 60 }, oggi)],
          };
        })()""")
        # Ogni giorno le sue ore (15/12): le vecchie «feriali» valgono per i giorni non ancora scritti; il venerdì vuoto non si propone
        assert frasi["prefs"]["giorni"]["1"] == ["18:00", "19:00"] and frasi["prefs"]["giorni"]["0"] == ["09:00", "10:00", "11:00"], frasi["prefs"]
        assert frasi["sue"]["giorni"]["1"] == ["21:00"] and frasi["sue"]["giorni"]["5"] == [] and frasi["sue"]["giorni"]["3"] == ["19:00"], frasi["sue"]
        assert frasi["sueFrase"] == "lunedì alle 21 · da martedì a giovedì alle 19 · sabato e domenica alle 9, 10 e 11", frasi["sueFrase"]
        assert "2026-12-18" not in frasi["venerdi"] and len(frasi["venerdi"]) == 6 and frasi["tutti"] == 7, frasi["venerdi"]
        assert frasi["sue"]["messaggi"]["inviti"] == ["Si gioca {quando}?"] and frasi["sue"]["messaggi"]["conferma"].startswith("Perfetto {nome}"), frasi["sue"]["messaggi"]
        assert len(frasi["prefs"]["messaggi"]["inviti"]) == 3, "senza testi suoi, i tre inviti di partenza"
        assert frasi["dalNome"] == "Si gioca?" and frasi["soprannome"] == "Ciao Lu!" and frasi["unAltro"] == "a", frasi
        assert frasi["esteso"] == ["oggi, lunedì 14 dicembre", "giovedì 17 dicembre"] and frasi["modello"] == "Si gioca martedì 15 alle 19, un'ora e mezza?", frasi
        assert frasi["prefs"]["luogo"] == "Borgo" and frasi["prefs"]["sito"] == "" and frasi["prefs"]["durata"] == 60, frasi["prefs"]
        # Oggi alle 10: le 18 e le 19 di oggi ci sono; martedì la cena (18:30–19:30) prende tutte e due; mercoledì l'evento di un giorno intero non conta
        assert frasi["giorni"][0] == ["2026-12-14", "18:00,19:00"] and frasi["giorni"][1] == ["2026-12-15", "18:00 Cena,19:00 Cena"] and frasi["giorni"][2] == ["2026-12-16", "18:00,19:00"], frasi["giorni"]
        assert frasi["giorni"][5][1] == "09:00,10:00,11:00" and frasi["giorni"][-1] == ["2026-12-30", "07:30"] and len(frasi["giorni"]) == 8, frasi["giorni"]
        assert frasi["frase"] == "giovedì 17 alle 19 o sabato 19 alle 10", frasi["frase"]
        assert frasi["doppia"] == "giovedì 17 alle 18 o alle 19, oppure sabato 19 alle 10", frasi["doppia"]
        assert frasi["vicini"] == "oggi alle 20, domani alle 18:30 o giovedì 24 dicembre all'una", frasi["vicini"]
        assert frasi["invito"] == "Ciao {nome}! Ti va di giocare martedì 15 alle 19 a Borgo? Fammi sapere!", frasi["invito"]
        assert frasi["conferma"] == "Perfetto Luca, allora ci vediamo martedì 15 alle 19 a Borgo. Il campo è prenotato.", frasi["conferma"]
        assert frasi["senza"] == "Ciao! Ti va?" and frasi["link"] == "https://wa.me/393331234567?text=Ciao%20Luca!" and frasi["linkVuoto"] == "https://wa.me/?text=a%20b", frasi
        assert frasi["sotto"] == ["4.1 · giocato una settimana fa", "sentito 3 giorni fa", "mai invitato · senza numero"], frasi["sotto"]
        # WhatsApp o Telegram, persona per persona (16/12): su Telegram dal numero, o dal suo utente; senza l'uno né l'altro si sceglie la chat
        assert frasi["telegram"] == ["https://t.me/+393331234567?text=Ciao%20Lu!", "https://t.me/lu_bianchi?text=Ciao", "https://t.me/share/url?url=a%20b",
                                     "https://wa.me/393331234567?text=Ciao", "lu_bianchi", "", "mai invitato · Telegram", 60], frasi["telegram"]
        assert frasi["ordine"] == ["Cino", "Aldo", "Bea"] and frasi["passata"] == [True, False], frasi
        # Senza giocatori il + porta ad aggiungerne uno
        pg.click("#view > button.fab")
        pg.wait_for_selector("#foglio h2 >> text=Nuovo giocatore")
        pg.wait_for_selector("#toast >> text=Prima aggiungi chi gioca con te")
        assert pg.locator("#view .segmenti .pillola.on").inner_text() == "Giocatori"
        conferma(pg)  # senza nome il foglio resta
        pg.wait_for_timeout(150)
        assert pg.evaluate("window.__finto.coll('tennis_players').size") == 0
        pg.fill("#foglio input.nota__titolo-campo", "Luca Bianchi")
        pg.fill("#foglio input[placeholder^='Nei messaggi']", "Lu")  # il soprannome: nei messaggi al posto del nome
        pg.fill("#foglio input[type=tel]", "333 1234567")
        pg.fill("#foglio input[placeholder^='4.1']", "4.1")
        pg.press("#foglio input.nota__titolo-campo", "Enter")
        pg.wait_for_selector("#toast >> text=Giocatore aggiunto")
        pg.wait_for_selector("#view .riga >> text=Luca Bianchi")
        pg.click("#view > button.fab")
        pg.wait_for_selector("#foglio h2 >> text=Nuovo giocatore")
        pg.fill("#foglio input.nota__titolo-campo", "Anna Neri")
        conferma(pg)
        pg.wait_for_selector("#toast >> text=Giocatore aggiunto, senza numero")
        giocatori_db = pg.evaluate("[...window.__finto.coll('tennis_players')].map(([id, g]) => ({ id, nome: g.nome, soprannome: g.soprannome, telefono: g.telefono, livello: g.livello, visibility: g.visibility }))")
        assert sorted(g["nome"] for g in giocatori_db) == ["Anna Neri", "Luca Bianchi"] and all(g["visibility"] == "private" for g in giocatori_db), giocatori_db
        luca = next(g for g in giocatori_db if g["nome"] == "Luca Bianchi"); anna = next(g for g in giocatori_db if g["nome"] == "Anna Neri")
        assert luca["telefono"] == "333 1234567" and luca["livello"] == "4.1" and luca["soprannome"] == "Lu" and anna["soprannome"] == "", luca
        assert pg.locator(f"#view .riga[data-id='{anna['id']}'] .testo span").inner_text() == "mai invitato · senza numero"
        assert pg.locator(f"#view .riga[data-id='{luca['id']}'] .testo span").inner_text() == "4.1 · mai invitato"
        # Aprendo un giocatore già scritto niente tastiera
        pg.click(f"#view .riga[data-id='{luca['id']}']")
        pg.wait_for_selector("#foglio h2 >> text=Giocatore")
        pg.wait_for_timeout(200)
        assert pg.evaluate("document.activeElement.tagName") != "INPUT", "niente tastiera su una cosa già scritta"
        assert pg.locator("#foglio .foglio__secondarie a.btn").get_attribute("href") == "https://wa.me/393331234567?text="
        pg.click("#foglio button[aria-label='Indietro']")
        pg.click("#view .segmenti .pillola[data-scheda='partite']")
        # I miei messaggi (15/12): più inviti, uno a caso; qui se ne tiene uno solo, così il testo è quello
        assert "tre inviti" in pg.inner_text("#view .riga[data-id='messaggi']")
        pg.click("#view .riga[data-id='messaggi']")
        pg.wait_for_selector("#foglio h2 >> text=I miei messaggi")
        pg.wait_for_timeout(200)
        assert pg.evaluate("document.activeElement.tagName") != "TEXTAREA", "testi già scritti: niente tastiera"
        assert pg.locator("#foglio textarea[data-invito]").count() == 3
        pg.click("#foglio [data-aggiungi-invito]")
        assert pg.locator("#foglio textarea[data-invito]").count() == 4 and pg.evaluate("document.activeElement.hasAttribute('data-invito')")
        for _ in range(3): pg.locator("#foglio [data-togli]").last.click()
        assert pg.locator("#foglio textarea[data-invito]").count() == 1 and pg.locator("#foglio [data-togli]").count() == 0, "l'ultimo invito non si toglie"
        pg.fill("#foglio textarea[data-testo='trovato']", "Ciao {nome}, ho già trovato. Alla prossima!")
        conferma(pg)
        pg.wait_for_selector("#toast >> text=Messaggi salvati")
        testi = pg.evaluate("window.__finto.coll('users').get('uid-test').tennis.messaggi")
        assert testi["inviti"] == ["Ciao {nome}! Ti va di giocare {quando} {dove}? Fammi sapere!"] and testi["trovato"].startswith("Ciao {nome}, ho già trovato"), testi
        assert "un invito" in pg.inner_text("#view .riga[data-id='messaggi']")
        # Voglio giocare
        pg.click("#view > button.fab")
        pg.wait_for_selector("#foglio h2 >> text=Voglio giocare")
        pg.wait_for_timeout(200)
        assert pg.evaluate("document.activeElement.tagName") not in ("INPUT", "TEXTAREA"), "niente tastiera: si sceglie toccando"
        assert "null" not in pg.inner_text("#foglio .foglio__corpo")
        conferma(pg)
        pg.wait_for_selector("#toast >> text=Scegli almeno un orario")
        # Giorno e ora, un giorno alla volta (scelta di Mattia del 15/12): la striscia dei sette giorni, le ore di quello aperto
        assert pg.locator("#foglio .tennis__vista").count() == 0, "l'altro modo, «tutto in elenco», è stato tolto"
        assert pg.locator("#foglio .tennis__di").count() == 7 and pg.locator("#foglio .tennis__di.on").count() == 1
        assert pg.locator("#foglio .tennis__giorno").count() == 1 and "a che ora?" in pg.inner_text("#foglio .tennis__domanda")
        assert all(":" in o for o in pg.locator("#foglio .tennis__giorno [data-ora]").all_inner_texts()), "le ore scritte come ore"
        quante = pg.locator("#foglio .tennis__giorno [data-ora]").count()
        pg.click("#foglio .tennis__giorno [data-altre]")
        assert pg.locator("#foglio .tennis__giorno [data-ora]").count() > quante, "altre ore: anche quelle fuori dalle abitudini"
        pg.click("#foglio .tennis__giorno [data-altre]")
        assert pg.inner_text("#foglio .btn--conferma").strip() == "Scrivi"
        primo = pg.locator("#foglio .tennis__di.on").get_attribute("data-di")
        pg.locator("#foglio .tennis__giorno [data-ora]").nth(0).click()
        # L'ultimo giorno con delle ore (non il settimo e basta: di sabato il settimo è un venerdì, che qui non ha ore)
        pg.locator("#foglio .tennis__di.disponibile").last.click()
        ultimo = pg.locator("#foglio .tennis__di.on").get_attribute("data-di")
        assert ultimo != primo and pg.locator("#foglio .tennis__giorno").get_attribute("data-giorno") == ultimo
        pg.locator("#foglio .tennis__giorno [data-ora]").nth(0).click()
        assert pg.locator("#foglio .tennis__di.scelto").count() == 2 and pg.locator("#foglio [data-scelto]").count() == 2, "ciò che hai scelto: nella striscia e in parole"
        # La durata non si sceglie più (16/12: «non mi serve»): sempre un'ora
        assert pg.locator("#foglio .tennis__durata, #foglio [data-durata]").count() == 0 and "due ore" not in pg.inner_text("#foglio .foglio__corpo")
        # I giorni in cui puoi sono evidenziati (16/12); senza circolo, quelli con ore senza impegni
        assert pg.locator("#foglio .tennis__di.disponibile").count() >= 1 and pg.locator("#foglio .tennis__di[data-liberi]").count() == 0
        scritto = pg.input_value("#foglio textarea")
        assert scritto.startswith("Ciao {nome}! Ti va di giocare ") and " o " in scritto and scritto.endswith("? Fammi sapere!"), scritto
        assert "oggi" not in scritto and "domani" not in scritto, "nel messaggio sempre il giorno: può partire il giorno dopo"
        # Un orario a mano, tra dieci giorni
        tra_dieci = pg.evaluate("(async () => (await import('/js/core/ui.js')).isoGiorno(new Date(Date.now() + 10 * 864e5)))()")
        assert pg.locator("#foglio .tennis__altro").is_hidden()
        pg.click("#foglio [data-altro]")
        pg.fill("#foglio .tennis__altro input[type=date]", tra_dieci)
        pg.fill("#foglio .tennis__altro input[type=time]", "07:30")
        pg.click("#foglio .tennis__altro button")
        pg.wait_for_selector(f"#foglio .tennis__giorno[data-giorno='{tra_dieci}'] [data-ora='07:30'].on")
        assert "alle 7:30" in pg.input_value("#foglio textarea")
        assert pg.locator("#foglio .tennis__di.scelto").count() == 3 and pg.locator("#foglio [data-scelto]").count() == 3
        assert pg.locator("#foglio .tennis__di.on").get_attribute("data-di") == tra_dieci and pg.locator("#foglio .tennis__giorno [data-ora].on").count() == 1
        conferma(pg)
        pg.wait_for_selector("#toast >> text=Scegli almeno una persona")
        pg.click(f"#foglio .riga[data-id='{anna['id']}']")
        pg.click(f"#foglio .riga[data-id='{luca['id']}']")
        assert pg.locator("#foglio .riga .spunta.on").count() == 2
        pg.evaluate("document.documentElement.setAttribute('data-tema', 'notte'); document.querySelector('#foglio .foglio__corpo').scrollTop = 0")
        pg.wait_for_timeout(150)
        shot(pg, "33-tennis-voglio-scuro")
        assert pg.evaluate("document.documentElement.scrollWidth") <= 390
        ctx.route("https://wa.me/**", lambda r: r.fulfill(status=200, content_type="text/html", body="<p>WhatsApp</p>"))
        def apre_whatsapp(tocco):
            with ctx.expect_page() as nuova:
                tocco()
            url = nuova.value.url
            nuova.value.close()
            return url
        # Il pulsante in basso scrive subito alla prima persona (15/12: niente «Prepara» in mezzo); il foglio della partita resta per la seconda
        assert pg.inner_text("#foglio .btn--conferma").strip() == "Scrivi ad Anna"
        url = apre_whatsapp(lambda: conferma(pg))
        assert url.startswith("https://wa.me/?text=Ciao%20Anna!%20Ti%20va%20di%20giocare"), url  # senza numero: WhatsApp chiede a chi
        pg.wait_for_selector("#foglio h2 >> text=Partita da fissare")
        partita_db = lambda: pg.evaluate("[...window.__finto.coll('tennis_matches')].map(([id, p]) => ({ id, ...p, createdAt: null, updatedAt: null }))[0]")
        partita = partita_db()
        assert partita["visibility"] == "private" and partita["stato"] == "aperta" and len(partita["orari"]) == 3 and partita["durata"] == 60, partita
        assert [o["giorno"] for o in partita["orari"]] == [primo, ultimo, tra_dieci] and partita["orari"][2]["ora"] == "07:30", partita["orari"]
        assert [(i["nome"], i["stato"]) for i in partita["inviti"]] == [("Anna Neri", "mandato"), ("Luca Bianchi", "da_mandare")], partita["inviti"]
        pg.wait_for_selector("#foglio .btn--conferma >> text=Scrivi a Lu")
        url = apre_whatsapp(lambda: conferma(pg))
        assert url.startswith("https://wa.me/393331234567?text=Ciao%20Lu!%20Ti%20va%20di%20giocare") and "%7Bnome%7D" not in url, url
        pg.wait_for_selector("#foglio .btn--conferma >> text=Fatto")
        assert [i["stato"] for i in partita_db()["inviti"]] == ["mandato", "mandato"] and pg.locator("#foglio h2").inner_text() == "Partita da fissare"
        pg.wait_for_timeout(150)
        shot(pg, "33b-tennis-inviti-scuro")
        # Le risposte: Luca no; Anna sì, e con più orari si sceglie quale
        riga_luca = pg.locator(f"#foglio .tennis__invito[data-pid='{luca['id']}']")
        assert riga_luca.locator(".tennis__parola svg").count() == 3 and "cosa ha risposto?" in riga_luca.inner_text() and "«Lu»" in riga_luca.inner_text(), riga_luca.inner_text()
        riga_luca.locator("button:text-is('No')").click()
        pg.wait_for_selector(f"#foglio .tennis__invito[data-pid='{luca['id']}'][data-stato='no']")
        # Una risposta segnata per sbaglio si cambia (15/12): torna in attesa
        riga_luca.locator("button >> text=Cambia risposta").click()
        pg.wait_for_selector(f"#foglio .tennis__invito[data-pid='{luca['id']}'][data-stato='mandato']")
        riga_luca.locator("button:text-is('No')").click()
        pg.wait_for_selector(f"#foglio .tennis__invito[data-pid='{luca['id']}'][data-stato='no']")
        pg.click(f"#foglio .tennis__invito[data-pid='{anna['id']}'] button >> text=Disponibile")
        pg.wait_for_selector("#foglio .tennis__quale >> text=Quando giocate?")
        assert pg.locator("#foglio .tennis__quale .pillola").count() == 4, "i tre orari e «annulla»"
        pg.click("#foglio .tennis__quale .pillola >> text=annulla")
        assert pg.locator("#foglio .tennis__quale").count() == 0 and partita_db()["stato"] == "aperta"
        pg.click(f"#foglio .tennis__invito[data-pid='{anna['id']}'] button >> text=Disponibile")
        in_calendario = pg.evaluate("(async () => (await import('/js/core/calendario.js')).scriviEventi())()")
        pg.locator("#foglio .tennis__quale .pillola").nth(1).click()
        pg.wait_for_selector("#toast >> text=Partita fissata")
        pg.wait_for_selector("#foglio h2 >> text=Partita fissata")
        pg.wait_for_timeout(300)
        partita = partita_db()
        assert partita["stato"] == "fissata" and partita["giorno"] == ultimo and partita["con"] == anna["id"] and partita["conNome"] == "Anna Neri", partita
        assert bool(partita["evento"]) == in_calendario, (partita["evento"], in_calendario)
        if in_calendario: assert "in calendario" in pg.inner_text("#toast"), pg.inner_text("#toast")
        assert "con Anna Neri" in pg.inner_text("#foglio .tennis__quando")
        url = apre_whatsapp(lambda: conferma(pg))  # «Conferma ad Anna»
        assert "Perfetto%20Anna%2C%20allora%20ci%20vediamo" in url and "Al%20campo%20penso%20io" in url, url
        pg.wait_for_selector("#foglio .btn--conferma >> text=Fatto")  # Luca ha detto no: niente da avvisare
        # Il sì toccato per sbaglio: «Cambia risposta» riapre la partita (via l'evento), poi di nuovo sì
        pg.click(f"#foglio .tennis__invito[data-pid='{anna['id']}'] button >> text=Cambia risposta")
        pg.wait_for_selector("#foglio h2 >> text=Partita da fissare")
        assert partita_db()["stato"] == "aperta" and partita_db()["evento"] is None and partita_db()["inviti"][0]["stato"] == "mandato", partita_db()
        pg.click(f"#foglio .tennis__invito[data-pid='{anna['id']}'] button >> text=Disponibile")
        pg.locator("#foglio .tennis__quale .pillola").nth(1).click()
        pg.wait_for_selector("#foglio h2 >> text=Partita fissata")
        pg.wait_for_timeout(300)
        # La conferma si riscrive per questa partita; svuotata torna quella di «I miei messaggi»
        assert pg.input_value("#foglio textarea[data-testo='conferma']").startswith("Perfetto {nome}, allora ci vediamo ")
        pg.fill("#foglio textarea[data-testo='conferma']", "A dopo {nome}!")
        pg.locator("#foglio textarea[data-testo='conferma']").evaluate("e => e.dispatchEvent(new Event('change'))")
        assert partita_db()["confermaTesto"] == "A dopo {nome}!"
        url = apre_whatsapp(lambda: conferma(pg))
        assert url.endswith("?text=A%20dopo%20Anna!"), url
        pg.wait_for_selector("#foglio .btn--conferma >> text=Fatto")
        pg.click("#foglio .tennis__campo")
        pg.wait_for_selector("#foglio .tennis__campo[data-campo='prenotato'] >> text=Campo prenotato")
        assert partita_db()["campo"] is True and partita_db()["inviti"][0]["confermato"] is True
        pg.wait_for_timeout(150)
        shot(pg, "33c-tennis-fissata-scuro")
        conferma(pg)  # «Fatto» chiude
        pg.wait_for_selector("#view .fascia >> text=In programma")
        riga = pg.locator(f"#view .riga[data-id='{partita['id']}']")
        assert "con Anna" in riga.locator(".testo b").inner_text() and riga.locator(".testo span").inner_text() == "campo prenotato", riga.inner_text()
        assert "con Anna" in pg.inner_text(".intestazione__contesto") and pg.inner_text(".intestazione__contesto").startswith("giochi "), pg.inner_text(".intestazione__contesto")
        pg.wait_for_timeout(350)
        shot(pg, "33d-tennis-scuro")
        pg.evaluate("document.documentElement.setAttribute('data-tema', 'giorno')")
        # Abitudini: gli orari proposti e il posto, per persona (users.tennis)
        pg.click("#view .riga[data-id='abitudini']")
        pg.wait_for_selector("#foglio h2 >> text=Quando gioco di solito")
        # Ogni giorno le sue ore (15/12): una riga per giorno; toccata si apre
        assert pg.locator("#foglio .tennis__giornata").count() == 7 and pg.locator("#foglio .tennis__giornata [data-ora]").count() == 0
        assert pg.inner_text("#foglio [data-giornata='1'] .tennis__giornata-testa span") == "18:00 · 19:00 · 20:00"
        pg.click("#foglio [data-giornata='1'] .tennis__giornata-testa")
        assert pg.locator("#foglio [data-giornata='1'] [data-ora].on").all_inner_texts() == ["18:00", "19:00", "20:00"]
        pg.click("#foglio [data-giornata='1'] [data-ora='21:00']")
        pg.click("#foglio [data-giornata='1'] [data-ora='18:00']")
        pg.click("#foglio [data-giornata='1'] [data-uguali]")
        assert pg.inner_text("#foglio [data-giornata='4'] .tennis__giornata-testa span") == "19:00 · 20:00 · 21:00"
        pg.click("#foglio [data-giornata='5'] .tennis__giornata-testa")
        assert pg.locator("#foglio .tennis__giornata.aperta").count() == 1, "un giorno aperto alla volta"
        pg.click("#foglio [data-giornata='5'] button >> text=Non gioco")
        assert pg.inner_text("#foglio [data-giornata='5'] .tennis__giornata-testa span") == "non gioco"
        pg.fill("#foglio input[placeholder^='Il circolo']", "Borgo")
        pg.fill("#foglio input[type=url]", "campi.example")
        conferma(pg)
        pg.wait_for_selector("#toast >> text=comincia con https://")
        pg.fill("#foglio input[type=url]", "https://campi.example/start")
        conferma(pg)
        pg.wait_for_selector("#toast >> text=Abitudini salvate")
        abit = pg.evaluate("window.__finto.coll('users').get('uid-test').tennis")
        assert abit["giorni"]["1"] == ["19:00", "20:00", "21:00"] and abit["giorni"]["4"] == abit["giorni"]["1"] and abit["giorni"]["5"] == [] and abit["giorni"]["6"] == ["09:00", "10:00", "11:00"], abit
        assert abit["luogo"] == "Borgo" and abit["sito"] == "https://campi.example/start" and len(abit["messaggi"]["inviti"]) == 1 and "feriali" not in abit, abit
        assert "da lunedì a giovedì alle 19, 20 e 21" in pg.inner_text("#view .riga[data-id='abitudini']") and "Borgo" in pg.inner_text("#view .riga[data-id='abitudini']")
        # Riaprire la partita: torna da fissare, col link al sito dei campi; poi si elimina
        riga.click()
        pg.wait_for_selector("#foglio h2 >> text=Partita fissata")
        assert pg.locator("#foglio a.riga__link").get_attribute("href") == "https://campi.example/start"
        pg.click("#foglio .foglio__secondarie button >> text=Riapri")
        pg.wait_for_selector("#foglio h2 >> text=Partita da fissare")
        partita = partita_db()
        assert partita["stato"] == "aperta" and partita["con"] is None and partita["evento"] is None and [i["stato"] for i in partita["inviti"]] == ["mandato", "no"], partita
        pg.click("#foglio button[aria-label='Elimina partita']")
        pg.wait_for_selector("#toast >> text=Partita eliminata")
        assert pg.evaluate("window.__finto.coll('tennis_matches').size") == 0
        pg.wait_for_selector("#view .vuoto >> text=Nessuna partita in vista")
        assert "Tocca + e scegli quando" in pg.inner_text("#view .vuoto")
        # Dal foglio di un giocatore, «Invita»: «Voglio giocare» con lui già scelto
        pg.click("#view .segmenti .pillola[data-scheda='giocatori']")
        # A Luca si scrive su Telegram (16/12): la scelta nel suo foglio, col suo utente
        pg.click(f"#view .riga[data-id='{luca['id']}']")
        assert pg.locator("#foglio [data-canale] .pillola.on").inner_text() == "WhatsApp" and pg.locator("#foglio [data-telegram]").is_hidden()
        pg.click("#foglio [data-canale] .pillola >> text=Telegram")
        pg.fill("#foglio [data-telegram] input", "due parole")
        conferma(pg)
        pg.wait_for_selector("#toast >> text=si scrive come @nome")
        pg.fill("#foglio [data-telegram] input", "@lu_bianchi")
        conferma(pg)
        pg.wait_for_selector("#toast >> text=Giocatore aggiornato")
        luca_db = pg.evaluate(f"window.__finto.coll('tennis_players').get('{luca['id']}')")
        assert luca_db["canale"] == "telegram" and luca_db["telegram"] == "lu_bianchi", luca_db
        pg.wait_for_selector(f"#view .riga[data-id='{luca['id']}'] .testo span >> text=Telegram")
        pg.click(f"#view .riga[data-id='{luca['id']}']")
        assert pg.locator("#foglio .foglio__secondarie a.btn").get_attribute("href") == "https://t.me/lu_bianchi" and pg.locator("#foglio .foglio__secondarie a.btn").inner_text().strip() == "Telegram"
        pg.click("#foglio [data-invita]")
        pg.wait_for_selector("#foglio h2 >> text=Voglio giocare")
        assert pg.locator("#foglio .riga .spunta.on").count() == 1 and pg.locator(f"#foglio .riga[data-id='{luca['id']}'] .spunta.on").count() == 1
        # L'ultimo giorno con delle ore (non il settimo e basta: di sabato il settimo è un venerdì, che qui non ha ore)
        pg.locator("#foglio .tennis__di.disponibile").last.click()
        pg.locator("#foglio .tennis__giorno [data-ora]").nth(0).click()
        assert pg.inner_text("#foglio .btn--conferma").strip() == "Scrivi a Lu"
        ctx.route("https://t.me/**", lambda r: r.fulfill(status=200, content_type="text/html", body="<p>Telegram</p>"))
        url = apre_whatsapp(lambda: conferma(pg))
        assert url.startswith("https://t.me/lu_bianchi?text=Ciao%20Lu!"), url  # la sua chat su Telegram, col testo
        pg.wait_for_selector("#foglio h2 >> text=Partita da fissare")
        pg.click("#foglio button[aria-label='Elimina partita']")
        pg.wait_for_selector("#foglio", state="hidden")
        pg.wait_for_selector("#toast >> text=Partita eliminata")
        pg.click("#view .segmenti .pillola[data-scheda='partite']")

        # Il circolo (15/12): si collega col proprio accesso al sito dei campi; poi quali campi contano, e in «Voglio
        # giocare» sotto ogni ora «libero», «dalle 19:15» o «pieno».
        pg.click("#view .riga[data-id='circolo']")
        pg.wait_for_selector("#foglio h2 >> text=Il circolo")
        campi_foglio = pg.locator("#foglio .campo input")
        campi_foglio.nth(0).fill("https://ilcircolo.wansport.com/start")
        campi_foglio.nth(1).fill("io@example.com")
        campi_foglio.nth(2).fill("sbagliata")
        pg.click("#foglio .btn--conferma")
        pg.wait_for_selector("#toast >> text=non riconosce utente o password")
        assert not pg.evaluate("[...window.__finto.coll('users').values()][0].tennis.circolo"), "accesso rifiutato: niente collegamento"
        campi_foglio.nth(2).fill("segreta")
        pg.click("#foglio .btn--conferma")
        pg.wait_for_selector("#foglio [data-campo='5'] >> text=Muro")
        utente_t = pg.evaluate("[...window.__finto.coll('users').values()][0].tennis")
        assert utente_t["circolo"] == {"utente": "io@example.com", "esclusi": []}, utente_t["circolo"]
        assert "password" not in json.dumps(utente_t) and "segreta" not in json.dumps(utente_t), "la password non resta nell'app"
        assert pg.locator("#foglio [data-campo] .spunta.on").count() == 3
        shot(pg, "tennis-circolo")
        pg.click("#foglio [data-campo='5']")  # il muro non è un campo per giocare
        assert pg.locator("#foglio [data-campo] .spunta.on").count() == 2
        pg.click("#foglio .btn--conferma")
        pg.wait_for_selector("#foglio", state="hidden")
        assert pg.evaluate("[...window.__finto.coll('users').values()][0].tennis.circolo.esclusi") == ["5"]
        pg.wait_for_selector("#view .riga[data-id='circolo'] >> text=collegato")
        # Il quadro in cima: il prossimo campo libero nelle ore di sempre; un tocco apre «Voglio giocare» con quell'ora scelta
        pg.wait_for_selector("#view [data-quadro] .tennis__quadro-primo[data-libero]")
        assert "Campo" in pg.inner_text("#view .tennis__quadro-primo span")
        assert pg.locator("#view .tennis__quadro-poi [data-libero]").count() >= 1
        assert pg.locator("#view [data-quadro]").evaluate("e => e.nextElementSibling !== null && e.previousElementSibling === null"), "il quadro è la prima cosa della pagina"
        # Gli altri in tessere verticali (16/12): il giorno sopra, l'ora sotto, al più sei in una riga
        tessere = pg.locator("#view .tennis__quadro-tessere button")
        assert 1 <= tessere.count() <= 6 and tessere.first.locator("small").count() == 1 and ":" in tessere.first.locator("b").inner_text()
        assert len({round(t.bounding_box()["y"]) for t in tessere.all()}) == 1 and tessere.first.bounding_box()["height"] > tessere.first.bounding_box()["width"] * 0.7, "tessere strette, in una riga"
        assert "per un'ora" not in pg.inner_text("#view [data-quadro]")
        shot(pg, "tennis-quadro")
        libero = pg.locator("#view .tennis__quadro-poi [data-libero]").first.get_attribute("data-libero")
        pg.locator("#view .tennis__quadro-poi [data-libero]").first.click()
        pg.wait_for_selector("#foglio h2 >> text=Voglio giocare")
        assert pg.locator("#foglio [data-scelto]").count() == 1 and pg.locator("#foglio [data-scelto]").get_attribute("data-scelto") == libero, "l'ora del quadro è già scelta"
        assert pg.locator("#foglio .tennis__di.on").get_attribute("data-di") == libero.split(" ")[0]
        assert pg.input_value("#foglio textarea").strip(), "il messaggio è già scritto"
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector("#foglio", state="hidden")
        pg.click("button.fab")
        pg.wait_for_selector("#foglio h2 >> text=Voglio giocare")
        pg.locator("#foglio .tennis__di").nth(3).click()
        if pg.locator("#foglio .tennis__giorno [data-ora='19:00']").count() == 0:
            pg.click("#foglio [data-altre]")
        pg.wait_for_selector("#foglio .tennis__giorno [data-ora='19:00'][data-campo='libero'] small >> text=dalle 19:15")
        assert pg.inner_text("#foglio .tennis__giorno [data-ora='20:00'] small") == "libero"
        if pg.locator("#foglio .tennis__giorno [data-ora='21:00']").count() == 0:
            pg.click("#foglio [data-altre]")
        assert pg.inner_text("#foglio .tennis__giorno [data-ora='21:00'] small") == "pieno", "il muro escluso non conta"
        assert pg.locator("#foglio .tennis__giorno [data-ora='21:00']").get_attribute("data-campo") == "pieno"
        pg.click("#foglio .tennis__giorno [data-ora='19:00']")
        pg.wait_for_selector("#foglio [data-campi] >> text=19:15: Campo 2")
        # L'ora vera del campo: scelte le 19, il campo c'è dalle 19:15 → così in «Hai scelto» e nel messaggio
        assert "19:15" in pg.inner_text("#foglio [data-scelto]") and "19:15" in pg.input_value("#foglio textarea"), pg.input_value("#foglio textarea")
        pg.click("#foglio .tennis__giorno [data-ora='20:00']")
        pg.wait_for_selector("#foglio [data-campi] >> text=20:00: Campo 1")
        # Col circolo letto, i giorni con un campo libero nelle tue ore sono evidenziati e dicono quanti
        assert pg.locator("#foglio .tennis__di[data-liberi]").count() == 7 and pg.locator("#foglio .tennis__di.disponibile").count() >= 1
        assert all(int(d.get_attribute("data-liberi")) > 0 for d in pg.locator("#foglio .tennis__di.disponibile").all())
        assert any("liber" in t for t in pg.locator("#foglio .tennis__di:not(.scelto) i").all_inner_texts()), pg.locator("#foglio .tennis__di i").all_inner_texts()
        shot(pg, "tennis-campi-liberi")
        letture_campi = [c for c in json.loads(pg.evaluate("sessionStorage.getItem('finto.campi')")) if c["azione"] == "liberi"]
        assert len(letture_campi) <= 2 and len({g for c in letture_campi for g in c["giorni"]}) == 7 and all(c["durata"] == 60 for c in letture_campi), f"i sette giorni letti una volta (più il foglio del circolo), non a ogni foglio: {letture_campi}"
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector("#foglio", state="hidden")
        # Scollegato: le ore tornano senza la parola sotto
        pg.click("#view .riga[data-id='circolo']")
        pg.click("#foglio [data-scollega]")
        pg.wait_for_selector("#foglio", state="hidden")
        assert pg.evaluate("[...window.__finto.coll('users').values()][0].tennis.circolo") is None

        # TC Matchmaking (16/12): l'app del circolo, collegata col codice della scheda di là. In Agenda i tuoi match di là;
        # «Conferma» da qui; «Voglio giocare» li pubblica anche sulla bacheca; confermato chi si unisce, la partita è fissata.
        step[0] = "tc matchmaking"
        tc_chiamate = lambda: json.loads(pg.evaluate("sessionStorage.getItem('finto.tc.chiamate') || '[]'"))
        pg.click("#view .riga[data-id='tc']")
        pg.wait_for_selector("#foglio h2 >> text=TC Matchmaking")
        pg.fill("#foglio input[placeholder='tcm:…']", "tcm:tc-prova:" + "x" * 32)
        pg.click("#foglio .btn--conferma")
        pg.wait_for_selector("#toast >> text=non riconosce il codice")
        assert not pg.evaluate("[...window.__finto.coll('users').values()][0].tennis.tc"), "codice rifiutato: niente collegamento"
        pg.fill("#foglio input[placeholder='tcm:…']", "tcm:tc-prova:" + "abcdefghijklmnopqrstuvwxyzABCD_-")
        pg.click("#foglio .btn--conferma")
        pg.wait_for_selector("#foglio", state="hidden")
        assert pg.evaluate("[...window.__finto.coll('users').values()][0].tennis.tc") == {"nome": "Mattia Forni", "progetto": "tc-prova", "bacheca": True}
        pg.wait_for_selector("#view .riga[data-id='tc'] >> text=collegato")
        # In Agenda: il mio match con Luca da confermare, quello di Marco in cui sono confermato
        pg.wait_for_selector("#view .riga[data-tc='m-luca'] >> text=Luca si unisce: da confermare")
        assert "confermato" in pg.inner_text("#view .riga[data-tc='m-marco']") and "Marco" in pg.inner_text("#view .riga[data-tc='m-marco']")
        assert pg.locator("#view .fascia", has_text="Su TC Matchmaking").count() == 1
        shot(pg, "tennis-tc-agenda")
        pg.click("#view .riga[data-tc='m-luca']")
        pg.wait_for_selector("#foglio h2 >> text=Su TC Matchmaking")
        assert "Ci sto!" in pg.inner_text("#foglio [data-chi='u-luca']"), "il messaggio di chi si unisce"
        assert pg.get_attribute("#foglio a.riga__link", "href").startswith("https://tc-prova.web.app/?giorno=")
        pg.locator("#foglio [data-chi='u-luca'] button", has_text="Conferma").click()
        pg.wait_for_selector("#foglio [data-chi='u-luca'] >> text=confermato: gioca con te")
        assert {"azione": "conferma", "id": "m-luca", "chi": "u-luca"} in tc_chiamate()
        shot(pg, "tennis-tc-match")
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector("#foglio", state="hidden")
        pg.wait_for_selector("#view .riga[data-tc='m-luca'] >> text=confermato con Luca")
        # «Voglio giocare» solo sulla bacheca: nessuno scelto qui, il pulsante dice «Pubblica»
        pg.click("button.fab")
        pg.wait_for_selector("#foglio h2 >> text=Voglio giocare")
        assert pg.locator("#foglio [data-bacheca] .spunta.on").count() == 1, "la bacheca è già spuntata"
        while pg.locator("#foglio div.riga.tennis__scelto[data-id]").count():
            pg.locator("#foglio div.riga.tennis__scelto[data-id]").first.click()
        pg.locator("#foglio .tennis__di").nth(4).click()
        if pg.locator("#foglio .tennis__giorno [data-ora='20:00']").count() == 0:
            pg.click("#foglio [data-altre]")
        pg.click("#foglio .tennis__giorno [data-ora='20:00']")
        assert pg.inner_text("#foglio .btn--conferma").strip() == "Pubblica"
        partite_prima = pg.evaluate("window.__finto.coll('tennis_matches').size")
        pg.click("#foglio .btn--conferma")
        pg.wait_for_selector("#toast >> text=Sulla bacheca di TC Matchmaking")
        pubblica = [c for c in tc_chiamate() if c["azione"] == "pubblica"]
        assert len(pubblica) == 1 and len(pubblica[0]["orari"]) == 1 and pubblica[0]["orari"][0]["ora"] == "20:00" and pubblica[0]["durata"] == 60, pubblica
        nuova = pg.evaluate("[...window.__finto.coll('tennis_matches')].map(([id, p]) => ({ id, ...p })).find((p) => p.tc)")
        assert pg.evaluate("window.__finto.coll('tennis_matches').size") == partite_prima + 1 and nuova["inviti"] == [] and nuova["tc"][0]["id"] == "m-dd-1", nuova
        pg.click("#foglio button[aria-label='Indietro']")
        pg.wait_for_selector("#foglio", state="hidden")
        # Nella riga della partita chi si è unito di là; nel suo foglio «Gioca con Anna» la fissa
        pg.wait_for_selector(f"#view .riga[data-id='{nuova['id']}'] >> text=su TC: Anna si unisce")
        pg.click(f"#view .riga[data-id='{nuova['id']}']")
        pg.wait_for_selector("#foglio [data-tc='m-dd-1'] [data-conferma-tc='u-anna']")
        assert pg.locator("#foglio .fascia", has_text="Inviti").count() == 0, "senza inviti niente fascia vuota"
        shot(pg, "tennis-tc-partita")
        pg.click("#foglio [data-conferma-tc='u-anna']")
        pg.wait_for_selector("#foglio h2 >> text=Partita fissata")
        fissata = pg.evaluate(f"window.__finto.coll('tennis_matches').get('{nuova['id']}')")
        assert fissata["stato"] == "fissata" and fissata["con"] == "tc:u-anna" and fissata["conNome"] == "Anna Verdi" and fissata["ora"] == "20:00" and fissata["tcFissato"] == "m-dd-1", fissata
        assert {"azione": "conferma", "id": "m-dd-1", "chi": "u-anna"} in tc_chiamate()
        # Riaperta: di là la conferma si toglie e il match torna aperto; eliminata, sparisce anche di là
        pg.locator("#foglio .foglio__secondarie button", has_text="Riapri").click()
        pg.wait_for_selector("#foglio h2 >> text=Partita da fissare")
        pg.wait_for_function("JSON.parse(sessionStorage.getItem('finto.tc.chiamate')).some((c) => c.azione === 'sconferma' && c.id === 'm-dd-1' && c.chi === 'u-anna')")
        pg.click("#foglio button[aria-label='Elimina partita']")
        pg.wait_for_function("JSON.parse(sessionStorage.getItem('finto.tc.chiamate')).some((c) => c.azione === 'elimina' && c.ids.includes('m-dd-1'))")
        # Scollegato: niente più match di là
        pg.click("#view .riga[data-id='tc']")
        pg.click("#foglio [data-scollega-tc]")
        pg.wait_for_selector("#foglio", state="hidden")
        assert pg.evaluate("[...window.__finto.coll('users').values()][0].tennis.tc") is None
        assert pg.locator("#view [data-tc]").count() == 0
        ctx.unroute("https://wa.me/**")
        pg.evaluate("location.hash = '#/diario'")  # a questo punto il Diario non è nella barra in basso
        pg.wait_for_selector("#page-title >> text=Diario")

        # ── Versione nuova mentre l'app è aperta (14/11): tornando nell'app, con un foglio aperto la chiede; senza, si
        #    ricarica da sola (e una volta ricaricata non ricomincia) ──
        step[0] = "versione nuova"
        versione = os.path.join(SITE, "js", "version.js")
        torna = "document.dispatchEvent(new Event('visibilitychange'))"
        pg.click("button.fab")
        pg.wait_for_selector("#foglio h2 >> text=Nuova nota")
        pg.evaluate("window.__segno = 1")
        open(versione, "w").write('export const VERSION = "prova2";\n')
        pg.wait_for_timeout(10200)
        pg.evaluate(torna)
        pg.wait_for_selector("#toast >> text=C'è una versione nuova", timeout=4000)
        assert pg.evaluate("window.__segno") == 1, "con un foglio aperto non si ricarica"
        pg.click("#foglio button[aria-label='Indietro']")
        open(versione, "w").write('export const VERSION = "prova3";\n')
        pg.wait_for_timeout(10200)
        with pg.expect_navigation(timeout=6000):
            pg.evaluate(torna)
        pg.wait_for_selector("#page-title >> text=Diario", timeout=8000)
        assert pg.evaluate("window.__segno") is None, "ricaricata"
        pg.wait_for_timeout(10200)
        pg.evaluate("window.__segno = 2")
        pg.evaluate(torna)
        pg.wait_for_timeout(1500)
        assert pg.evaluate("window.__segno") == 2, "stessa versione: niente ricarica"
        open(versione, "w").write('export const VERSION = "dev";\n')

        # ── Connettore per claude.ai (22/11, passo 4): la pagina di consenso a cui manda Claude ──
        step[0] = "collega claude"
        sfida = "a" * 43
        q = f"response_type=code&client_id=dd_prova&redirect_uri=https%3A%2F%2Fclaude.ai%2Fapi%2Fmcp%2Fauth_callback&state=st1&code_challenge={sfida}&code_challenge_method=S256&scope=dati&resource=https%3A%2F%2Fmacroapp-b9bd0.web.app%2Fmcp"
        def oauth(r):
            corpo = json.loads(r.request.post_data or "{}")
            if r.request.url.endswith("/oauth/verifica"):
                assert corpo.get("client_id") == "dd_prova" and corpo.get("redirect_uri") == "https://claude.ai/api/mcp/auth_callback", corpo
                r.fulfill(status=200, content_type="application/json", body=json.dumps({"cliente": "Claude", "ritorno": "claude.ai"}))
            else:
                assert corpo.get("idToken") == "idtoken-finto" and corpo.get("state") == "st1" and corpo.get("code_challenge") == sfida, corpo
                r.fulfill(status=200, content_type="application/json", body=json.dumps({"redirect": "https://claude.ai/api/mcp/auth_callback?code=c1&state=st1&iss=x"}))
        pg.route("**/oauth/**", oauth)
        ctx.route("https://claude.ai/**", lambda r: r.fulfill(status=200, content_type="text/html", body="<p>Claude</p>"))
        pg.goto(f"http://127.0.0.1:8766/collega-claude.html?{q}")
        pg.wait_for_selector("h3 >> text=Claude chiede di usare Debiti e Doveri")
        pg.wait_for_selector("button.fab >> text=Consenti")
        assert "t@example.com" in pg.inner_text("#view"), "l'account con cui si collega"
        assert "niente cambia finché non le confermi" in pg.inner_text("#view")
        assert pg.evaluate("document.documentElement.scrollWidth") <= 390
        pg.wait_for_timeout(200)
        shot(pg, "30-collega-claude")
        pg.click("button.fab >> text=Consenti")
        pg.wait_for_url("https://claude.ai/api/mcp/auth_callback?code=c1&state=st1&iss=x", timeout=5000)
        # «Annulla» torna a Claude con access_denied
        pg.goto(f"http://127.0.0.1:8766/collega-claude.html?{q}")
        pg.click("button.btn >> text=Annulla")
        pg.wait_for_url("https://claude.ai/api/mcp/auth_callback?error=access_denied&state=st1", timeout=5000)
        # Una richiesta che il server rifiuta: il messaggio, e nessun ritorno
        pg.unroute("**/oauth/**")
        pg.route("**/oauth/**", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({"error": "invalid_request", "error_description": "Indirizzo di ritorno non registrato per questo client"})))
        pg.goto("http://127.0.0.1:8766/collega-claude.html?response_type=code&client_id=x&redirect_uri=https%3A%2F%2Fcattivo.example%2Fcb")
        pg.wait_for_selector("text=Richiesta non valida")
        assert "Indirizzo di ritorno non registrato" in pg.inner_text("#view")
        assert pg.locator("button.fab").count() == 0, "niente Consenti"
        print("FLUSSO COMPLETO")
        completo = True
    except Exception as e:
        shot(pg, "errore")
        print(f"FALLITO allo step {step[0]}: {e}")
    b.close()
srv.shutdown()
print("ERRORS:", "\n".join(errors) if errors else "none")
# Esito per il deploy (deploy.yml, job «prove»): 1 se il flusso si è fermato o se la pagina ha avuto un errore non
# gestito (pageerror) o un console.error. I console.warning restano: alcuni li provocano le prove (risposte perse).
gravi = [e for e in errors if "] pageerror:" in e or "] console.error:" in e]
if gravi: print("ERRORI DELLA PAGINA:", len(gravi))
sys.exit(0 if completo and not gravi else 1)
