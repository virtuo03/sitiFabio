# Grand Slam Party

Gioco di tennis da salotto: la **TV** è il campo (`#/host`), i **telefoni** sono i controller (`#/play/CODICE`).
Stack: Vite + TypeScript + Three.js, rete con **Supabase Realtime**, hosting statico (Vercel o dentro un altro sito).

## 1. Avvio in locale

```bash
npm install
cp .env.example .env      # inserisci URL e anon key del tuo progetto Supabase
npm run dev
```

- **Supabase**: non servono tabelle. Basta un progetto con Realtime attivo (di default lo è).
  Crealo in una regione europea (es. Francoforte) per ridurre la latenza.
  Le chiavi sono in *Project Settings → API* (`Project URL` e `anon public key`).
- Sul computer/TV apri `http://TUO-IP-LOCALE:5173/#/host` (non `localhost`, altrimenti il QR
  porta il telefono a un indirizzo che non raggiunge). Il telefono deve stare sulla stessa rete Wi-Fi.
- I sensori di movimento del telefono funzionano **solo in HTTPS**, quindi testali dal sito online.

## 2. Metterlo dentro il tuo sito (mini-sites)

Il gioco usa percorsi relativi e indirizzi con `#` (`/#/host`, `/#/play/CODICE`),
quindi funziona in qualsiasi sottocartella senza configurare nulla sul server.

```bash
npm run build                 # crea la cartella dist/ (usa il tuo .env)
```

1. Copia **il contenuto** di `dist/` (non la cartella stessa) in `mini-sites/grand-slam/` del tuo sito:
   `index.html`, `assets/` e `models/` (con `ugo.glb`).
2. Pubblica il tuo sito come fai di solito.
3. Il gioco sarà su `https://fabio.fun/mini-sites/grand-slam/`:
   - TV: `.../mini-sites/grand-slam/#/host`
   - Telefoni: QR o codice dalla pagina principale.

Le variabili Supabase vengono inserite nel file al momento del build, quindi fai il build
**con il `.env` compilato**. La anon key è pensata per essere pubblica, non è un segreto.
Ogni volta che cambi qualcosa (anche un modello) rifai `npm run build` e ricopia `dist/`.

## 3. Come si gioca

1. Sulla TV apri la pagina del gioco e premi "Sulla TV: crea la stanza" (oppure `/#/host`): compaiono QR e codice di 4 lettere.
2. Ogni giocatore inquadra il QR, sceglie nome e personaggio.
3. Il primo che è entrato preme "Avvia partita" (oppure Invio sulla TV).
4. **Sinistra** = joystick (si muove dove tocchi). **Destra** = SWING: tocca per un colpo medio,
   trascina veloce per un colpo più forte nella direzione del trascinamento.
   Il tasto "Movimento" abilita lo swing agitando il telefono.
5. Squadre alternate: 1° e 3° giocatore Blu, 2° e 4° Rosso. Con un solo giocatore affronti la CPU.
   Si gioca al meglio dei game fino a 3 (punteggio 15-30-40, vantaggi).

## 4. Inserire i tuoi personaggi 3D

1. Esporta ogni personaggio in **.glb** (glTF binario) e mettilo in `public/models/`.
   Il nome del file deve corrispondere a `model` in `src/characters.ts` (di default: `ugo.glb` e, se vuoi, `blitz.glb`, `titan.glb`, `ace.glb`, `zen.glb`).
2. In `src/characters.ts` modifica nome, colore, statistiche e:
   - `scale`: se il modello appare troppo grande o piccolo (1 = alto circa 1,9 m),
   - `yaw`: rotazione in radianti se il personaggio non guarda il campo (prova `Math.PI`).
3. **Animazioni** (opzionali): il gioco cerca nel file clip il cui nome contiene
   - `idle` / `stand` → fermo
   - `run` / `walk` → corsa
   - `swing` / `hit` / `serve` → colpo (viene riprodotto una volta)

   Se mancano, il personaggio resta statico ma funziona comunque.
4. Il modello deve avere i piedi a Y = 0 e l'origine al centro dei piedi.
5. Per aggiungere un quinto personaggio basta una nuova riga in `CHARACTERS`.

Finché un `.glb` non c'è, al suo posto compare un omino provvisorio colorato.

## 5. Dove mettere mano

| File | Cosa contiene |
|---|---|
| `src/host/game.ts` | Regole, fisica della palla, punteggio, CPU |
| `src/host/render.ts` | Campo, luci, camera, caricamento modelli |
| `src/host/host.ts` | Lobby, QR, HUD sulla TV |
| `src/play/controller.ts` | Interfaccia del telefono |
| `src/characters.ts` | Personaggi e statistiche |

La TV è l'unica "autorità": i telefoni mandano solo `move` e `swing`, la TV calcola tutto
e rimanda a loro solo roster e punteggio.

## Idee per il passo successivo

Suoni, effetti sul colpo, scelta della squadra in lobby, classifiche su una tabella Supabase,
palla con effetto, riconnessione dei giocatori a metà partita.
