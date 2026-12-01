# ⚽🎾 Grand Slam Party — Calcio Tennis Party

Party game multiplayer di **calcio-tennis arcade** (1v1 o 2v2) per browser, pensato per essere giocato in salotto:
- **La TV / PC** mostra il campo 3D, lo stadio animato e il tabellone segnapunti.
- **Gli smartphone** funzionano come controller senza installazione, collegati tramite QR code o codice stanza a 4 lettere.

---

## 🎮 Come si gioca (Controlli Wii-Motion)

Il gioco è progettato per usare lo smartphone come un **controller di movimento**.

### 1. Impugnatura e Calibrazione
1. Inquadra il QR code sulla TV con il telefono, inserisci il tuo nome e scegli il personaggio.
2. Quando inizia la partita, **impugna il telefono in orizzontale con lo schermo rivolto verso l'alto**, puntando la parte superiore verso la TV.
3. Nella scheda in alto sul telefono premi **Calibra ora**:
   - **Passo 1:** Fai uno swing deciso verso **DESTRA** e premi *Conferma Destra*.
   - **Passo 2:** Fai uno swing deciso verso **SINISTRA** e premi *Conferma Sinistra*.

> **Nota sui sensori:** Sui browser mobile (iOS Safari e Android Chrome) l'accesso all'accelerometro richiede che il sito sia servito in **HTTPS** (o `localhost`). Se i sensori non sono disponibili, puoi comunque giocare usando i gesti touch/swipe e i pulsanti in basso.

### 2. Come eseguire tutti i tiri
Il movimento del giocatore verso la palla è assistito; il tuo compito è **scegliere il tempismo, la direzione e il tipo di colpo**:

| Colpo | Movimento con il telefono (Sensore ON) | Controllo Touch di riserva |
| :--- | :--- | :--- |
| **⚡ Tiro Normale** | Swing orizzontale deciso (destra o sinistra per angolare). | Tap o swipe orizzontale sul pad. |
| **🌈 Pallonetto** | Movimento **a cucchiaio verso l'alto** o punta del telefono inclinata verso il soffitto. | Swipe verso l'alto oppure tasto **Pallonetto**. |
| **🪶 Smorzata** | **Colpo morbido e frenato** (bassa accelerazione, senza slancio). | Swipe verso il basso oppure tasto **Smorzata**. |
| **💥 Smash** | Automatico facendo uno swing con buon tempismo su una **palla alta**. | Automatico su palla alta. |
| **🔥 Super Tiro** | Con barra al **100%**, fai uno **swing molto potente**. | Tasto **Super** o swipe veloce al 100%. |

---

## 🏆 Regole e Meccaniche
- **Punteggio:** Regole classiche del tennis (`0`, `15`, `30`, `40`, `Vantaggi`). Vince chi conquista per primo **3 game**.
- **Tempismo:** Colpire la palla alla giusta distanza genera un tiro **Perfetto** (scia dorata, maggiore precisione e ricarica rapida della barra Super).
- **Stella Bonus:** Periodicamente appare una stella sul campo; far rimbalzare la palla sulla stella ricarica subito del **50%** la barra Super.
- **CPU Adattiva:** Se siete in 1 o 3 giocatori, la CPU completa le squadre con 3 livelli di difficoltà selezionabili in lobby (*Facile*, *Normale*, *Pro*).

---

## 🛠️ Setup e Sviluppo

### Requisiti
- Node.js 18+
- Un progetto gratuito su [Supabase](https://supabase.com/) (serve solo **Realtime**, nessuna tabella richiesta).

### Installazione
```bash
npm install