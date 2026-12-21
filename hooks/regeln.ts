// Die Regeln des Session-Kompass, rein und ohne Engine. Die Grenzen kommen aus den
// Einstellungen des Plugins (userConfig in plugin.json); STANDARD ist der Rückfall.

import type { Grenzen } from '../types'

export const STANDARD: Grenzen = {
  gelb_ab: 250_000,
  rot_ab: 340_000,
  cache_min: 60,
  korr_fenster_min: 20,
  korr_schwelle: 2,
  limit_knapp_prozent: 15,
  korrektur_muster:
    '^\\s*(nein\\b|nee\\b|falsch|stimmt nicht|das stimmt so nicht|nicht so\\b|so nicht\\b|nochmal\\b|noch mal\\b|' +
    'doch nicht|hab ich nicht gesagt|habe ich nicht gesagt|warum hast du|du hast (wieder|schon wieder|nicht)|' +
    'das war nicht|korrigier)',
}

/** Grenzen aus den Plugin-Einstellungen; fehlende oder falsche Felder fallen auf STANDARD zurück. */
export const grenzenAus = (roh: Readonly<Record<string, unknown>> | null | undefined): Grenzen => {
  const g: Record<string, unknown> = { ...STANDARD }
  if (!roh) return STANDARD
  for (const k of Object.keys(STANDARD)) {
    const v = roh[k]
    const soll = (STANDARD as Record<string, unknown>)[k]
    if (typeof v === typeof soll && (typeof v !== 'number' || (Number.isFinite(v) && v > 0))) g[k] = v
    if (typeof v === 'string' && typeof soll === 'string' && v.trim() === '') g[k] = soll
  }
  return g as Grenzen
}

/**
 * Passen die Grenzen nicht ins Kontextfenster (z. B. 340k bei einem 200k-Fenster),
 * gelten 60 % und 80 % des Fensters, damit die Ampel trotzdem umspringt.
 */
export const anFenster = (g: Grenzen, fenster: number | undefined): Grenzen =>
  fenster && fenster > 0 && g.rot_ab >= fenster
    ? { ...g, gelb_ab: Math.round(fenster * 0.6), rot_ab: Math.round(fenster * 0.8) }
    : g

/** Ob ein Prompt eine Korrektur ist (ohne Groß- und Kleinschreibung). */
export const istKorrektur = (text: string, g: Grenzen): boolean => {
  try {
    return new RegExp(g.korrektur_muster, 'i').test(text)
  } catch {
    return false
  }
}

export type Zone = 'gruen' | 'gelb' | 'rot'
export const zoneVon = (ctx: number, g: Grenzen): Zone => (ctx >= g.rot_ab ? 'rot' : ctx >= g.gelb_ab ? 'gelb' : 'gruen')

/** Belegstärke als Ampel: Regel und Fakt grün, belegte Richtung gelb, Schätzung rot. */
export type Beleg = { text: string; ampel: 'gruen' | 'gelb' | 'rot' }

export type Empfehlung = {
  /** Rang der Regel, 0 = keine Empfehlung. */
  rang: number
  was: string
  grund: string
  beleg: Beleg | null
  /** Welcher Knopf vorne steht. */
  knopf: 'uebergabe' | 'komprimieren' | null
}

export type Lage = {
  ctx: number
  kompr: number
  /** Sitzung begann vor dem heutigen Tag (Ortszeit). */
  gestern: boolean
  kalt: boolean
  /** Minuten seit der letzten Anfrage. */
  pause: number
  /** Korrekturen im Fenster korr_fenster_min. */
  k20: number
}

const k = (n: number): string => `${Math.round(n / 1000)}k`

/** Erste zutreffende Regel gewinnt. */
export const empfehlung = (l: Lage, g: Grenzen): Empfehlung => {
  if (l.gestern)
    return {
      rang: 1,
      was: 'Neuer Chat mit Übergabe',
      grund: 'Sitzung von gestern',
      beleg: { text: 'Regel: jeden Tag frisch starten', ampel: 'gruen' },
      knopf: 'uebergabe',
    }
  if (l.ctx >= g.rot_ab || l.kompr >= 1)
    return {
      rang: 2,
      was: 'Jetzt Übergabe',
      grund: l.kompr >= 1 ? `${k(l.ctx)} Kontext, ${l.kompr}x komprimiert` : `${k(l.ctx)} Kontext, über ${k(g.rot_ab)}`,
      beleg: { text: 'Richtung belegt, Grenze geschätzt', ampel: 'gelb' },
      knopf: 'uebergabe',
    }
  if (l.k20 >= g.korr_schwelle)
    return {
      rang: 3,
      was: 'Stand zusammenfassen oder neu starten',
      grund: `${l.k20} Korrekturen in ${g.korr_fenster_min} min`,
      beleg: { text: 'Anthropic-Tipp, Erkennung grob', ampel: 'gelb' },
      knopf: 'uebergabe',
    }
  if (l.kalt)
    return {
      rang: 4,
      was: 'Bei neuem Thema neuer Chat',
      grund: `Cache kalt nach ${l.pause} min Pause`,
      beleg: { text: 'Fakt', ampel: 'gruen' },
      knopf: 'uebergabe',
    }
  if (l.ctx >= g.gelb_ab)
    return {
      rang: 5,
      was: 'Thema abschließen, Übergabe vorbereiten',
      grund: `${k(l.ctx)} Kontext`,
      beleg: { text: 'geschätzt', ampel: 'rot' },
      knopf: 'uebergabe',
    }
  return { rang: 0, was: 'Alles gut', grund: '', beleg: null, knopf: null }
}

/** Kontext als Text in Tokens: 185k, 1,2 Mio. */
export const tokens = (n: number): string =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace('.', ',').replace(/,0$/, '')} Mio` : `${Math.round(n / 1000)}k`

// Ortszeit: die Mod läuft ohne verlässliche Zeitzone, also fest Europe/Berlin über Intl.
// Fehlt Intl, Rückfall auf Date (dann evtl. UTC, eine Stunde daneben).
type Teile = { j: number; m: number; t: number; h: number; min: number }
const teile = (ms: number): Teile => {
  try {
    const f = new Intl.DateTimeFormat('de-DE', {
      timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    })
    const p: Record<string, number> = {}
    for (const x of f.formatToParts(new Date(ms))) if (x.type !== 'literal') p[x.type] = Number(x.value)
    return { j: p.year ?? 0, m: p.month ?? 0, t: p.day ?? 0, h: p.hour ?? 0, min: p.minute ?? 0 }
  } catch {
    const d = new Date(ms)
    return { j: d.getFullYear(), m: d.getMonth() + 1, t: d.getDate(), h: d.getHours(), min: d.getMinutes() }
  }
}
const zwei = (n: number): string => String(n).padStart(2, '0')

/** Begann die Sitzung vor dem heutigen Tag (Ortszeit)? */
export const vorHeute = (startMs: number, jetztMs: number): boolean => {
  const a = teile(startMs)
  const b = teile(jetztMs)
  return a.j !== b.j || a.m !== b.m || a.t !== b.t
}

export const uhrzeit = (ms: number): string => {
  const d = teile(ms)
  return `${zwei(d.h)}:${zwei(d.min)}`
}

export const datumKurz = (ms: number): string => {
  const d = teile(ms)
  return `${zwei(d.t)}.${zwei(d.m)}.`
}
