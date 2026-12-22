# Pappa del cane: MVP

Web app installabile (PWA) per seguire in famiglia il piano BARF del nutrizionista.
L'app **non calcola dosi**: mostra solo quello che il proprietario scrive nel piano.

## Cosa c'è in questa prima versione
- **Adesso**: il prossimo pasto con grammi, ingredienti, extra (olio, integratori…) e passi da seguire.
- **Fatto**: un tocco per segnare chi ha dato il pasto e a che ora. Avvisa se un pasto è segnato due volte. Si può annullare.
- **Note**: appetito, feci, comportamento e testo libero, con nome e ora.
- **Settimana**: menu a rotazione e spesa per 7 giorni (somma dei grammi del piano, in g/kg).
- **Piano**: editor per cane, pasti e orari, ricette, rotazione, integratori e regole.
- **Famiglia**: link di invito, modalità semplice (testo grande, solo 3 schede), esportazione JSON.
- Funziona anche senza rete. I pasti segnati offline partono quando torna la connessione.

Il piano inserito è quello di **Weed a novembre 2026**.

- **Dose del giorno = peso × percentuale**: 28 kg × 2,68% = 750 g. Se ingrassa si abbassa la percentuale
  (per esempio a 2,7%). Quando la pesi e lo scrivi nelle Note, l'app propone di usare il nuovo peso.
  L'app fa solo il conto: peso e percentuale li decidete tu e il nutrizionista.
- **La giornata**: una base proteica che cambia ogni giorno (lun ricotta e carne, mar carne, mer pesce,
  gio ricotta e carne, ven carne, sab pesce, dom trippa 500 g a pranzo). Nei giorni della ricotta: 225 g di
  ricotta in un pasto e 225 g di carne nell'altro, a scelta più ogni giorno ala di pollo,
  frattaglie e frutta o verdura.
- **Pranzo e cena**: proteine e verdura metà e metà. Ala e frattaglie "a pranzo o a cena": quando
  segni il pasto dici se le hai messe. A cena l'app ricorda quelle che mancano.
- **Quantità**: in % della dose (carne 60%, verdura 10%), in grammi fissi per i pacchi
  interi (trippa 500 g, frattaglie 62,5 g, cioè mezzo pezzo da 125 g) o a pezzi (1 ala).
- **Freezer**: ogni giorno l'app dice cosa togliere per dopodomani.
- **Frattaglie**: 500 g a settimana, 4 pezzi da 125 g. Un pezzo fa 2 giorni (lun-mar, mer-gio, ven-sab),
  la domenica sera un pezzo intero. Il promemoria dice di tirare fuori un pezzo solo quando serve.
- **Uovo**: 2 a settimana, nei giorni che vuoi, con il conteggio.
- **Scorte** (scheda Settimana): si segna quanto si compra (carne in sacchetti da 450 g, trippa e frattaglie in
  pacchi da 500 g dalla spedizione ogni 3 mesi, pesce in kg, ricotta, ali di pollo, uova). L'app scala quello che
  il piano prevede nei pasti segnati, dice fino a quando basta e in Adesso avvisa con "Da comprare"
  (1 settimana prima per carne, pesce e la spedizione di trippa e frattaglie, pochi giorni per il fresco).
  "Correggi" serve quando si contano le scorte vere.
  La ricotta si conta in scatole da 300 g: a Weed ne vanno 225 g, il resto lo mangia il padrone, quindi ogni pasto
  con la ricotta scala una scatola intera (e nella spesa conta la scatola intera).
- **Ordine trimestrale** (trippa, frattaglie, menu pronti): a inizio dicembre, marzo, giugno e settembre (niente
  ordini a Natale e nel caldo dell'estate). In Scorte il riquadro "Prossimo ordine" dice quanti pacchi ordinare
  perché bastino fino all'ordine dopo, e avvisa se qualcosa finisce prima. In Adesso il promemoria arriva 10 giorni prima.
- **Menu BARF pronto** (emergenza: gite, assenze, quando danno da mangiare altri): è una scorta a parte che non si
  scala ogni giorno. Quando si segna il pasto si tocca "Ha mangiato un menu pronto" e si sceglie quanto: quel pasto
  scala solo i pacchetti pronti, non carne e frattaglie. Avviso quando restano meno di 2 pacchetti.
- **Quanto spendi** (scheda Settimana): con ogni acquisto si può scrivere il prezzo, più le "altre spese"
  (frutta e verdura, olio, integratori). L'app mostra il costo della dieta al mese e al giorno (prezzo
  dell'ultimo acquisto × quanto prevede il piano) e lo speso davvero mese per mese, con la media.
- **Olio e kefir**: a pranzo o a cena, si spuntano quando si segna il pasto. Per l'olio si sceglie anche il tipo
  (cocco, lino, mais, girasole, canapa): l'app propone quello dopo l'ultimo usato.

## File
| File | A cosa serve |
|---|---|
| `index.html`, `styles.css`, `app.js` | l'app |
| `store.js` | dati: su questo telefono, oppure Supabase condiviso |
| `example-plan.js` | piano di esempio (Weed) |
| `config.js` | **qui vanno URL e chiave di Supabase** |
| `supabase-schema.sql` | tabelle e permessi da creare su Supabase |
| `sw.js`, `manifest.webmanifest`, `icons/` | installazione e uso offline |

## 1. Provarla subito (solo su un telefono)
Basta pubblicare la cartella su un hosting HTTPS gratuito (vedi punto 3) senza toccare `config.js`.
In questa modalità i dati restano sul telefono e non sono condivisi.

## 2. Condivisione in famiglia (Supabase, gratis)
Nessuno deve registrarsi: chi apre il link di invito scrive il nome ed entra.

1. Crea un account su supabase.com (si può entrare con GitHub) e un progetto (regione: Europa).
2. Esegui `supabase-schema.sql` (SQL Editor → New query → Run). Non serve attivare altro.
3. Copia *Project URL* e la chiave *anon public* (Project Settings → API) in `config.js`.
   La chiave "anon" è fatta per stare nell'app. **Non** usare la chiave "service_role".
4. Pubblica di nuovo. Apri l'app, scrivi il tuo nome e crea la famiglia. Nella scheda **Famiglia**
   tocca **Condividi il link** e mandalo agli altri. Chi lo apre entra in modalità semplice.

**Chi cambia il piano**: solo chi crea la famiglia (l'amministratore). Gli altri segnano pasti e note,
ma non vedono la scheda Piano e non possono cambiare percentuali, dosi o peso. Il controllo lo fa il database
con un codice amministratore che resta sul telefono di chi ha creato la famiglia. Per usare un altro telefono
o un tablet: scheda **Famiglia** → **Copia il link da amministratore** e aprilo lì. Non mandarlo agli altri.

Come funziona: le tabelle non sono leggibili direttamente. L'app passa da funzioni del database
che controllano id e codice segreto della famiglia (sono nel link). Quando qualcuno segna un pasto,
gli altri telefoni ricevono un avviso e si aggiornano. Lo fanno anche quando si riapre l'app e ogni
minuto. Senza rete il pasto resta in coda e parte appena torna la connessione.
Il link contiene il codice segreto: mandalo solo in famiglia.

## 3. Pubblicazione (serve HTTPS)
La più semplice è **Netlify Drop** (app.netlify.com/drop): trascini la cartella e ricevi un indirizzo `https://…`.
Vanno bene anche Cloudflare Pages o GitHub Pages.

## 4. Installazione sui telefoni
- **Android (Chrome)**: menu ⋮ → *Installa app* / *Aggiungi a schermata Home*.
- **iPhone (iOS 16.4 o più recente)**: in Safari o Chrome tocca Condividi → *Aggiungi alla schermata Home*.
  Usa l'app dall'icona: le notifiche future funzioneranno solo così.

Da provare su un iPhone e un Android veri: installazione, segnare un pasto su un telefono e
vederlo comparire sull'altro, uso senza rete.

## Prossimi passi (non in questo MVP)
- Notifiche ("ricorda il pasto delle 19", "scongela per domani"): serve un piccolo server push
  (es. Supabase Edge Function + Web Push).
- Vista mensile: calendario, aderenza al piano in %, peso, promemoria dei controlli.
- Preparazione e freezer: porzioni preparate e rimaste, cosa scongelare.
- Report da esportare per il nutrizionista (PDF).
- Più cani per famiglia. App negli store con Capacitor.

## Timbra (cartella `timbra/`)

App separata per segnare ore di lavoro, straordinari, assenze e guadagni. Non usa Supabase: i dati
restano sul telefono, con copia e ripristino dalla scheda **Lavori**. Quando si cambia un file di
`timbra/`, aumentare `VERSION` in `timbra/sw.js`.
