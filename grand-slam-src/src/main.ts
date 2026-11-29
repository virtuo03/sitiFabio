import './style.css'
import { hasSupabase } from './net'
import { startHost } from './host/host'
import { startController } from './play/controller'

const root = document.getElementById('app')!
const hash = location.hash.replace(/^#\/?/, '') // "host" oppure "play/ABCD"
addEventListener('hashchange', () => location.reload())

if (!hasSupabase) {
  root.innerHTML = `<div class="phone"><h1 class="logo small-logo">Manca Supabase</h1>
    <p>Crea il file <b>.env</b> con <b>VITE_SUPABASE_URL</b> e <b>VITE_SUPABASE_ANON_KEY</b> (vedi .env.example), poi riavvia.
    Su Vercel aggiungi le stesse variabili in Settings → Environment Variables.</p></div>`
} else if (hash === 'host') {
  startHost(root)
} else if (hash.startsWith('play/') && hash.length >= 9) {
  startController(root, hash.slice(5).toUpperCase().slice(0, 4))
} else {
  root.innerHTML = `
    <div class="phone landing">
      <h1 class="logo">Grand Slam<br />Party</h1>
      <p>Il telefono è la racchetta, la TV è il campo.</p>
      <a class="btn" href="#/host">Sulla TV: crea la stanza</a>
      <form id="f" class="joinform">
        <input id="c" maxlength="4" placeholder="CODICE" autocapitalize="characters" autocomplete="off" />
        <button class="btn alt">Entra</button>
      </form>
    </div>`
  document.getElementById('f')!.addEventListener('submit', (e) => {
    e.preventDefault()
    const v = (document.getElementById('c') as HTMLInputElement).value.trim().toUpperCase()
    if (v.length === 4) location.hash = `#/play/${v}`
  })
}
