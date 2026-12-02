import './styles/style.css'
import { hasSupabase } from './net'
import { startHost } from './host/host'
import { startController } from './play/controller'

const root = document.getElementById('app')!
const hash = location.hash.replace(/^#\/?/, '') // "host" oppure "play/ABCD"
addEventListener('hashchange', () => location.reload())

if (!hasSupabase) {
  root.innerHTML = `<div class="phone"><div class="card-box"><h1 class="logo small-logo">Manca Supabase</h1>
    <p class="small">Crea il file <b>.env</b> con <b>VITE_SUPABASE_URL</b> e <b>VITE_SUPABASE_ANON_KEY</b> (vedi .env.example), poi riavvia.
    Su Vercel aggiungi le stesse variabili in Settings → Environment Variables.</p></div></div>`
} else if (hash === 'host') {
  startHost(root)
} else if (hash.startsWith('play/') && hash.length >= 9) {
  startController(root, hash.slice(5).toUpperCase().slice(0, 4))
} else {
  root.innerHTML = `
    <div class="phone landing">
      <div>
        <span class="eyebrow">⚽ CALCIO TENNIS PARTY</span>
        <h1 class="logo">UGOAL<br /><span>Party</span></h1>
        <p class="subtitle">Il telefono è il controller, la TV è il campo.</p>
      </div>

      <div class="card-box">
        <span class="card-label">Hai già un codice stanza?</span>
        <form id="f" class="joinform">
          <input id="c" maxlength="4" placeholder="ABCD" autocapitalize="characters" autocomplete="off" />
          <button class="btn alt">Entra</button>
        </form>
        <div class="divider">oppure</div>
        <span class="card-label">Vuoi creare una nuova stanza?</span>
        <a class="btn full" href="#/host">Clicca qui dal PC/TV</a>
      </div>
    </div>`
  document.getElementById('f')!.addEventListener('submit', (e) => {
    e.preventDefault()
    const v = (document.getElementById('c') as HTMLInputElement).value.trim().toUpperCase()
    if (v.length === 4) location.hash = `#/play/${v}`
  })
}