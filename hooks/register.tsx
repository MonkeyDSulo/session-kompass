import { atom, read, update } from 'claude-code'
import type { EngineInterface, PluginOptions, Register, RenderChildren } from 'claude-code'

import type { Grenzen, Window } from '../types'
import {
  STANDARD, anFenster, datumKurz, empfehlung, grenzenAus, istKorrektur, tokens, uhrzeit, vorHeute, zoneVon,
} from './regeln'
import type { Empfehlung, Lage, Zone } from './regeln'

// Session-Kompass als Leiste über dem Eingabefeld: Kontext in Tokens mit Ampel-Zonen,
// Cache, Limits in % frei, Sitzung und Korrekturen, dazu eine Empfehlung mit Knopf.
// Limits, Cache-Takt, Komprimieren-Knopf und das Stapeln fremder Leisten sind
// angelehnt an einen Kollegen-Mod (cache-kontext-manager).
// Die Grenzen stehen in den Plugin-Einstellungen (userConfig), sonst gilt STANDARD.

// Theme-Farben der App (hell und dunkel passen von selbst).
const GRUEN = 'success'
const GELB = 'warning'
const ROT = 'error'
const BLAU = 'suggestion'
const AMPEL = { gruen: GRUEN, gelb: GELB, rot: ROT } as const

/** Neu zeichnen, damit Cache-Countdown und Tageswechsel stimmen. */
const TAKT_MS = 30_000

const windows = atom({ plugin: 'session-kompass', key: 'windows' } as const, [] as Window[])
const kompr = atom({ plugin: 'session-kompass', key: 'kompr' } as const, 0)
const korrekturen = atom({ plugin: 'session-kompass', key: 'korrekturen' } as const, [] as number[])
const letzteAnfrage = atom({ plugin: 'session-kompass', key: 'letzteAnfrage' } as const, 0)
const grenzen = atom({ plugin: 'session-kompass', key: 'grenzen' } as const, null as Grenzen | null)
const uebergabeOffen = atom({ plugin: 'session-kompass', key: 'uebergabeOffen' } as const, false)

/** Der Übergabe-Prompt ist der Codeblock mit "AUFTRAG:" in der Antwort (so verlangt es AUFTRAG_UEBERGABE). */
export const uebergabeAus = (antwort: string): string | null => {
  const bloecke = [...antwort.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map(m => (m[1] ?? '').trim())
  return bloecke.find(b => b.includes('AUFTRAG:')) ?? null
}

const NAMEN: Record<string, string> = { five_hour: '5H', seven_day: '7T', spend_limit: 'BUDGET' }
const REIHE: Record<string, number> = { five_hour: 0, seven_day: 1 }

const sauber = (list: readonly Window[]): Window[] =>
  list
    .map(w => ({ kind: w.kind, percentUsed: w.percentUsed, resetsAt: w.resetsAt }))
    .sort((a, b) => (REIHE[a.kind] ?? 9) - (REIHE[b.kind] ?? 9))

/** Zeit bis zum Zurücksetzen eines Fensters, kurz ("45m", "3h 10m", "2T 4h"); leer ohne Angabe. */
export const bisVoll = (iso: string | undefined, jetzt: number): string => {
  if (!iso) return ''
  const ms = Date.parse(iso) - jetzt
  if (Number.isNaN(ms)) return ''
  if (ms <= 0) return 'gleich'
  const min = Math.round(ms / 60000)
  if (min < 60) return `${min}m`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h}h ${min % 60}m`
  return `${Math.floor(h / 24)}T ${h % 24}h`
}

// Balken aus
// gefüllten Boxen statt Punkt-Glyphen (die waren in der Desktop-App ungleich breit). Füllfarben mit
// weit auseinanderliegender Helligkeit (Rot-Grün-Schwäche), dazu immer ein Symbol als zweiter Kanal.
const FUELL = { gruen: '#34D399', gelb: '#FDE68A', rot: '#F43F5E', orange: '#FB923C', cyan: '#22D3EE', violett: '#A78BFA' } as const
/** Kalter Cache: leerer Balken in dunklem Blau. */
const SPUR_KALT = '#1E3A5F'
const SPUR = { gruen: '#3F3F46', gelb: '#4A3F14', rot: '#4A1D27' } as const
const SYMBOL = { gruen: '✓', gelb: '▲', rot: '✕' } as const

/** Teilstücke eines Balkens: [Länge, Farbe]; Länge 0 fällt weg. */
export type Stueck = [number, string]
const klemm = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x))

/** Kontext-Balken mit Zonen: bis gelb_ab, bis rot_ab, bis rot_ab + 15 % als Auslauf. */
export const kontextStuecke = (ctx: number, g: Grenzen): Stueck[] => {
  const ende = Math.round(g.rot_ab * 1.18)
  const farbe = FUELL[zoneVon(ctx, g)]
  const zonen: [number, number, string][] = [[0, g.gelb_ab, SPUR.gruen], [g.gelb_ab, g.rot_ab, SPUR.gelb], [g.rot_ab, ende, SPUR.rot]]
  const teile: Stueck[] = []
  for (const [a, b, spur] of zonen) {
    const voll = klemm(ctx, a, b) - a
    teile.push([voll, farbe], [b - a - voll, spur])
  }
  // flexGrow darf höchstens 10000 sein: auf Promille der Skala umrechnen.
  return teile.map(([n, f]): Stueck => [Math.round((n / ende) * 1000), f]).filter(([n]) => n > 0)
}

/** Balken als Svg: so breit wie der Platz (preserveAspectRatio none), Ecken leicht rund. */
export const balkenSvg = (stuecke: Stueck[]): string => {
  const summe = stuecke.reduce((a, [n]) => a + n, 0) || 1
  let x = 0
  const rects = stuecke.map(([n, f]) => {
    const w = (n / summe) * 1000
    const r = `<rect x="${x.toFixed(1)}" y="0" width="${(w + 0.5).toFixed(1)}" height="8" fill="${f}"/>`
    x += w
    return r
  }).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 8" width="2000" height="8" preserveAspectRatio="none"><defs><clipPath id="r"><rect width="1000" height="8" rx="3"/></clipPath></defs><g clip-path="url(#r)">${rects}</g></svg>`
}

/** Einfacher Balken: Anteil 0 bis 1 gefüllt. */
export const balkenStuecke = (anteil: number, farbe: string): Stueck[] => {
  const n = Math.round(klemm(anteil, 0, 1) * 1000)
  return ([[n, farbe], [1000 - n, SPUR.gruen]] as Stueck[]).filter(([x]) => x > 0)
}

/** Clawd im Boot (Entwurf des Kreativ-Agenten, 16.12.): Wasser = Kontext, Pose = Lage.
 *  Augen immer gleich
 *  groß (2 Einheiten breit, spiegelgleich um die Körpermitte) und px ein Vielfaches von 20, damit
 *  jede Einheit ganze Bildschirmpixel hat (bei 56 px = 2,8 je Einheit wurde ein Auge 3 und das
 *  andere 2 Pixel breit). Kein Mund, Zustände über Zeichen: Tropfen, Ausrufezeichen, Z, Fragezeichen, Kiste. */
export type Clawd = { zone: Zone; schlaeft: boolean; verwirrt: boolean; knapp: boolean }
export const CLAWD_PX = 60
export const clawdSvg = (c: Clawd, px: number): string => {
  const D = '#2B1B14'
  const hoch = c.zone === 'rot'
  const sorge = c.zone === 'gelb'
  const by = c.schlaeft ? 5 : 3
  const wasser = c.zone === 'rot' ? 4 : c.zone === 'gelb' ? 2 : 0
  const r = (x: number, y: number, w: number, h: number, f: string, extra = '') =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"${extra ? ` ${extra}` : ''}/>`
  const blinzel = (x: number) =>
    `<rect x="${x}" y="${by + 2}" width="1" height="2" fill="${D}"><animate attributeName="height" values="2;2;.34;2" keyTimes="0;.9;.95;1" dur="4s" repeatCount="indefinite"/></rect>`
  // Augen wie beim echten Clawd (schmal, kein Mund), links x=6, rechts x=12, spiegelgleich, nie verschieden groß.
  const augen = c.schlaeft
    ? r(5, by + 3, 2, 1, D) + r(12, by + 3, 2, 1, D)
    : hoch
      ? r(6, by + 1, 1, 3, D) + r(12, by + 1, 1, 3, D) // weit aufgerissen
      : blinzel(6) + blinzel(12)
  const arme = hoch
    ? r(1, by - 2, 2, 3, '#D97757') + r(16, by - 2, 2, 3, '#D97757')
    : r(1, by + 3, 2, 2, '#D97757') + r(16, by + 3, 2, 2, '#D97757')
  const wippen = c.schlaeft
    ? ''
    : `<animateTransform attributeName="transform" type="translate" values="0 0;0 -.5;0 0" dur="${hoch ? '.4s' : '2.4s'}" repeatCount="indefinite"/>`
  const extra =
    (hoch ? r(9, 0, 2, 2, FUELL.rot) + r(9, 2.6, 2, 1, FUELL.rot) : '') +
    (sorge && !c.schlaeft && !c.verwirrt ? r(15, 0, 1, 1, FUELL.cyan) + r(14, 1, 3, 2, FUELL.cyan) + r(15, 3, 1, 1, FUELL.cyan) : '') +
    (c.schlaeft
      ? `<path d="M16 2h2v.6h-1.2l1.2 1.2v.6h-2v-.6h1.2l-1.2-1.2z" fill="#A1A1AA"><animateTransform attributeName="transform" type="translate" values="0 2;0 -1;0 2" dur="3s" repeatCount="indefinite"/></path>`
      : '') +
    (c.verwirrt ? `<path d="M16 1h2v2h-1v1h-1v-1h1v-1h-1zM16 4.6h1v.8h-1z" fill="${FUELL.gelb}"/>` : '') +
    (c.knapp ? r(15, 6, 3, 4, '#6B4423') + r(15, 7, 3, 0.5, '#A1A1AA') + r(15, 9, 3, 0.5, '#A1A1AA') : '')
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 18" width="${px}" height="${Math.round(px * 0.9)}" shape-rendering="crispEdges">` +
    `<g>${wippen}${r(3, by, 13, c.schlaeft ? 5 : 7, '#D97757')}${arme}${augen}</g>${extra}` +
    (wasser ? `<rect x="1" y="${13 - wasser}" width="17" height="${wasser}" fill="#3B82F6" opacity=".75"/>` : '') +
    `<path d="M0 12h19l-2 5H2z" fill="#8B5A2B"/><rect x="0" y="12" width="19" height="1" fill="#A0703A"/></svg>`
  )
}

/** Hinweis-Blase; fehlt sie (z. B. im Test), geht es ohne weiter. */
const hinweis = ($: EngineInterface, text: string): void => {
  try {
    $.ui.toast(text)
  } catch {
    // ohne Hinweis weiter
  }
}

const ladeGrenzen = async ($: EngineInterface, options: PluginOptions): Promise<Grenzen> => {
  const g = grenzenAus(options)
  await update($, grenzen, () => g)
  return g
}

/** Übergabe-Knopf an, solange die Einstellung nicht ausdrücklich false ist. */
export const knopfAn = (options: PluginOptions): boolean => options.uebergabe_knopf !== false

const limits = async ($: EngineInterface): Promise<void> => {
  const u = await $.session.usage()
  await update($, windows, () => sauber(u.rateLimits))
}

/** Im Terminal direkt, in der Desktop-App ins Eingabefeld. */
const komprimieren = async ($: EngineInterface): Promise<void> => {
  try {
    hinweis($, 'Komprimiere die Unterhaltung, das dauert einen Moment …')
    const r = await $.session.compact()
    if ('skip' in r && r.skip) {
      hinweis($, `Nicht komprimiert: ${r.skip}`)
      return
    }
    const u = await $.session.usage()
    hinweis($, u.context.tokens ? `Komprimiert. Kontext jetzt ${tokens(u.context.tokens)}.` : 'Komprimiert.')
  } catch {
    await $.prompt.fill({ text: '/compact' })
    hinweis($, '/compact steht im Eingabefeld: mit Enter starten.')
  }
}

/**
 * Ein Klick schickt den Auftrag ab, als wäre er getippt (nur als Folge des Klicks, daher consent).
 * Claude schreibt den Übergabe-Prompt als Codeblock; turn.complete legt ihn in die Zwischenablage.
 * Klappt das Absenden nicht, steht der Auftrag im Eingabefeld.
 */
export const AUFTRAG_UEBERGABE =
  'Übergabe und neu: Schreib einen Übergabe-Prompt für einen neuen Chat, damit dort ohne Nachfragen weitergearbeitet werden kann. ' +
  'Gib ihn als genau einen Codeblock aus. Inhalt: Ziel, aktueller Stand, wichtige Entscheidungen, Pfade der geänderten Dateien, offene Punkte, ' +
  'und als letzte Zeile "AUFTRAG: <der nächste konkrete Schritt>". Keinen neuen Chat starten, nichts sonst tun.'
const uebergabe = async ($: EngineInterface): Promise<void> => {
  await update($, uebergabeOffen, () => true)
  try {
    await $.prompt.submit({ text: AUFTRAG_UEBERGABE, asUser: true, consent: 'Klick auf Übergabe und neu' })
    hinweis($, 'Übergabe läuft. Danach liegt der Prompt in der Zwischenablage.')
  } catch {
    // uebergabeOffen bleibt an: auch nach einem Enter von Hand greift turn.complete.
    await $.prompt.fill({ text: AUFTRAG_UEBERGABE })
    hinweis($, 'Absenden ging nicht: Der Auftrag steht im Eingabefeld, Enter drücken.')
  }
}

/** Übergabe in die Zwischenablage; geht das nicht, ins Eingabefeld zum Ausschneiden. */
export const uebergabeAblegen = async ($: EngineInterface, text: string): Promise<'kopiert' | 'feld'> => {
  try {
    const r = await $.ui.copy({ text })
    if (r.isCopied) {
      hinweis($, 'Übergabe liegt in der Zwischenablage: neuen Chat öffnen, einfügen, Enter.')
      return 'kopiert'
    }
  } catch {
    // weiter zum Rückfall
  }
  await $.prompt.fill({ text })
  hinweis($, 'Übergabe steht im Eingabefeld: alles markieren, ausschneiden, im neuen Chat einfügen.')
  return 'feld'
}

/** Alles, was die Leiste und die Empfehlung brauchen, aus Engine und Zustand. */
export const lageJetzt = async ($: EngineInterface, g: Grenzen) => {
  const u = await $.session.usage()
  const jetzt = await $.clock.now()
  const ctx = u.context.tokens ?? 0
  const pc = u.promptCache
  const letzte = await read($, letzteAnfrage)
  const pause = letzte > 0 ? Math.max(0, Math.floor((jetzt - letzte) / 60000)) : 0
  // Engine weiß es am besten; ohne Angabe über die Pause.
  const kalt = pc ? !pc.isWarm && letzte > 0 : letzte > 0 && pause >= g.cache_min
  const restMin = pc?.isWarm && pc.expiresAt ? Math.max(0, Math.ceil((pc.expiresAt - jetzt) / 60000)) : null
  const fenster = g.korr_fenster_min * 60000
  const k20 = (await read($, korrekturen)).filter(t => jetzt - t <= fenster).length
  const lage: Lage = {
    ctx,
    kompr: await read($, kompr),
    gestern: vorHeute(u.startedAt, jetzt),
    kalt,
    pause,
    k20,
  }
  return { lage, jetzt, startedAt: u.startedAt, fensterGroesse: u.context.window, restMin, hatAntwort: ctx > 0 || letzte > 0 }
}

export const register: Register = (on, options) => {
  const mitKnopf = knopfAn(options)
  on('session.start', async ($, e, next) => {
    await ladeGrenzen($, options)
    await limits($)
    $.clock.every(TAKT_MS, () => $.ui.invalidate('ui.render'))
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('rateLimits')) await update($, windows, () => sauber(e.rateLimits))
    return next(e)
  })

  // Korrekturen zählen: Muster aus den Einstellungen.
  on('prompt.submit', async ($, e, next) => {
    if (!e.command && !e.isMeta) {
      const g = (await read($, grenzen)) ?? (await ladeGrenzen($, options))
      if (istKorrektur(e.text, g)) {
        const jetzt = await $.clock.now()
        await update($, korrekturen, l => [...l, jetzt].slice(-50))
      }
    }
    return next(e)
  }).catch(($, e, next) => next(e)) // eine Zählung darf nie das Absenden aufhalten

  // Jede Anfrage des Hauptchats liest oder schreibt den Cache.
  on('turn.step', async function* ($, e, next) {
    if (!e.agentId) {
      const jetzt = await $.clock.now()
      await update($, letzteAnfrage, () => jetzt)
    }
    yield* next(e)
  })

  // Nach dem Klick: Steht die Übergabe in der Antwort, kommt sie in die Zwischenablage.
  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    if (!e.agentId && (await read($, uebergabeOffen))) {
      await update($, uebergabeOffen, () => false)
      const text = uebergabeAus(e.answer)
      if (!text) {
        hinweis($, 'Keine Übergabe in der Antwort gefunden. Prompt bitte von Hand kopieren.')
        return r
      }
      await uebergabeAblegen($, text)
    }
    return r
  }).catch(($, e, next) => next(e))

  on('session.compact', async ($, e, next) => {
    const r = await next(e)
    if (!e.agentId) await update($, kompr, n => n + 1)
    return r
  }).catch(($, e, next) => next(e))

  // /clear beginnt von vorn: Zähler zurück. Grenzen bei jedem Start neu lesen.
  on('classic.SessionStart', async ($, e, next) => {
    const r = await next(e)
    if (e.source === 'clear') {
      await update($, kompr, () => 0)
      await update($, korrekturen, () => [])
      await update($, letzteAnfrage, () => 0)
    }
    await ladeGrenzen($, options)
    return r
  }).catch(($, e, next) => next(e))

  // Aufbau wie die Vorschau vom 10.12.: ein Rahmen, fünf Blöcke mit kleiner grauer
  // Beschriftung über dem Wert, Trennlinie, darunter ein Satz und die Knöpfe.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    // Leisten anderer Mods bleiben darunter.
    const drawn = await Promise.resolve(next(e)).catch(() => null)
    const darunter = drawn && typeof drawn === 'object' && (drawn as { type?: string }).type !== 'engine' ? drawn : null

    const elemente = $.ui.resolve(e)
    const { Box, Button, Text } = elemente
    const Svg = 'Svg' in elemente ? elemente.Svg : null
    const fenster = (await $.session.usage()).context.window
    const g = anFenster((await read($, grenzen)) ?? STANDARD, fenster)
    const { lage, startedAt, restMin, hatAntwort } = await lageJetzt($, g)
    const liste = await read($, windows)
    const rat: Empfehlung = empfehlung(lage, g)

    // Balken aus Boxen: jedes Stück wächst im Verhältnis seiner Länge, passt sich der Breite an.
    // Box-Balken sind in der Desktop-App eine ganze Zeile hoch und
    // stoßen aneinander. Wo Svg gezeichnet wird, deshalb ein dünner Balken (8 px) als Grafik.
    const balken = (key: string, stuecke: Stueck[]) => Svg ? (
      <Box key={key} flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden" alignItems="center">
        <Svg source={balkenSvg(stuecke)} alt="Balken" height={8} />
      </Box>
    ) : (
      <Box key={key} flexDirection="row" height={1} flexGrow={1}>
        {stuecke.map(([n, farbe], i) => <Box key={`${key}-${i}`} flexGrow={n} height={1} backgroundColor={farbe} />)}
      </Box>
    )
    // Fünf gleich breite Spalten,
    // je Beschriftung, Balken, Wert, Zusatz. Ist es eng, drei Spalten je Reihe.
    const eng = (e.props.bodyColumns ?? e.viewport?.columns ?? 120) < 100
    const spalte = (key: string, label: string, stuecke: Stueck[] | null, wert: RenderChildren, zusatz?: RenderChildren) => (
      <Box key={key} flexDirection="column" width={eng ? '30%' : '20%'} flexShrink={1} minWidth={0}>
        <Text dimColor>{label}</Text>
        {/* Eigene Zeile um den Balken, sonst wächst er in der Spalte nach unten statt zur Seite. */}
        {stuecke
          ? <Box flexDirection="row">{balken(`${key}-b`, stuecke)}</Box>
          : Svg ? <Box flexDirection="row">{balken(`${key}-b`, [[1000, 'none']])}</Box> : <Box height={1} />}
        {wert}
        {zusatz ?? null}
      </Box>
    )
    const LEER: Stueck[] = [[1000, SPUR.gruen]]

    // Kontext (16.12.): Skala bis über die rote Grenze, Text "147k / 340k" statt "von 1 Mio".
    const zone = zoneVon(lage.ctx, g)
    const zFarbe = AMPEL[zone]
    const kontext = hatAntwort
      ? spalte('ctx', 'Kontext', kontextStuecke(lage.ctx, g),
          <Text color={zFarbe} bold>{SYMBOL[zone]} {tokens(lage.ctx)} / {tokens(g.rot_ab)}</Text>)
      : spalte('ctx', 'Kontext', LEER, <Text dimColor>noch keine Antwort</Text>)

    const fuenf = liste.find(w => w.kind === 'five_hour')
    const sieben = liste.find(w => w.kind === 'seven_day')
    const frei = (w: Window | undefined) => (w ? Math.max(0, Math.round(100 - w.percentUsed)) : null)
    const f5 = frei(fuenf)
    const f7 = frei(sieben)
    const istKnapp = (f: number | null) => f !== null && f < g.limit_knapp_prozent
    const knapp = istKnapp(f5) || istKnapp(f7)
    // Zeit bis die Fenster wieder frei sind.
    const jetztMs = await $.clock.now()
    const r5 = bisVoll(fuenf?.resetsAt, jetztMs)
    const r7 = bisVoll(sieben?.resetsAt, jetztMs)
    // 5h cyan, 7 Tage violett; knapp bleibt rot mit ✕.
    const limitSpalte = (key: string, label: string, f: number | null, rest: string, farbe: string) => f === null
      ? spalte(key, label, LEER, <Text dimColor>noch keine Angabe</Text>)
      : spalte(key, label, balkenStuecke((100 - f) / 100, istKnapp(f) ? FUELL.rot : farbe),
          <Text color={istKnapp(f) ? ROT : undefined} bold>{istKnapp(f) ? '✕ ' : ''}{f} % frei</Text>,
          rest ? <Text dimColor>zurück in {rest}</Text> : null)

    // Cache als schrumpfender Balken (Restzeit von cache_min): warm orange, kalt blau.
    const cache = !hatAntwort
      ? spalte('cache', 'Cache', LEER, <Text dimColor>noch keine Antwort</Text>)
      : lage.kalt
        ? spalte('cache', 'Cache', [[1000, SPUR_KALT]], <Text color={BLAU} bold>❄ kalt, {lage.pause} min Pause</Text>)
        : spalte('cache', 'Cache', balkenStuecke(restMin === null ? 1 : restMin / g.cache_min, FUELL.orange),
            <Text color={FUELL.orange} bold>warm{restMin !== null ? `, noch ${restMin} min` : ''}</Text>)

    // Sitzung steht als Zusatz unter der Qualität, wie in der Skizze zu Fassung A.
    const sitzung = (
      <Text color={lage.gestern ? BLAU : undefined} dimColor={!lage.gestern}>
        Sitzung {lage.gestern ? `seit ${datumKurz(startedAt)} ${uhrzeit(startedAt)}` : `seit ${uhrzeit(startedAt)}`}
      </Text>
    )
    const komprimiert = lage.kompr > 0 ? <Text color={GELB}>{lage.kompr}x komprimiert</Text> : null

    const qualitaet = spalte('qual', 'Qualität', null, lage.k20 === 0
      ? <Text color={GRUEN}>✓ keine Korrekturen</Text>
      : <Text color={lage.k20 >= g.korr_schwelle ? GELB : undefined}>
          {lage.k20 >= g.korr_schwelle ? '▲ ' : ''}{lage.k20} {lage.k20 === 1 ? 'Korrektur' : 'Korrekturen'} in {g.korr_fenster_min} min
        </Text>, <Box flexDirection="column">{sitzung}{komprimiert}</Box>)

    // Clawd nur, wo Svg gezeichnet wird (nicht im Terminal). Animation braucht isInteractive.
    const clawd = Svg ? (
      <Box key="clawd" width={10} flexShrink={0} justifyContent="center" alignItems="center">
        <Svg
          source={clawdSvg({ zone, schlaeft: lage.kalt && rat.rang === 4, verwirrt: lage.k20 >= g.korr_schwelle, knapp }, CLAWD_PX)}
          alt={`Clawd im Boot: Kontext ${zone}`}
          width={CLAWD_PX}
          height={Math.round(CLAWD_PX * 0.9)}
          isInteractive
        />
      </Box>
    ) : null

    const ratFarbe = rat.rang <= 2 ? ROT : rat.rang === 4 ? BLAU : GELB
    const ratSymbol = rat.rang <= 2 ? '✕' : rat.rang === 4 ? '❄' : '▲'
    const empf = rat.rang === 0 ? (
      <Box key="rat" flexDirection="row" marginTop={1}>
        <Text dimColor>✓ Nichts zu tun</Text>
      </Box>
    ) : (
      <Box key="rat" flexDirection="row" alignItems="center" columnGap={1} flexWrap="wrap" marginTop={1}>
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={30}>
          <Text color={ratFarbe} bold>{ratSymbol} {rat.grund}: {rat.was}.</Text>
        </Box>
        {/* Nur der passende Knopf; der Übergabe-Knopf lässt sich in den Einstellungen abschalten. */}
        {rat.knopf === 'komprimieren'
          ? <Button key="kompass-komprimieren" label="Komprimieren" onPress={() => void komprimieren($)} />
          : mitKnopf ? <Button key="kompass-uebergabe" label="Übergabe und neu" onPress={() => void uebergabe($)} /> : null}
      </Box>
    )

    // Fassung A: links Clawd, daneben fünf gleich breite Spalten. Vorher (0.3.3) Variante B.
    // Keine Trennlinie aus Zeichen mehr (lief in der Desktop-App rechts aus dem Rahmen).
    return (
      <Box flexDirection="column">
        <Box flexDirection="column" borderStyle="round" borderDimColor paddingX={1}>
          <Box flexDirection="row" columnGap={2} alignItems="center">
            {clawd}
            <Box flexDirection="row" flexGrow={1} flexShrink={1} minWidth={0} columnGap={2} flexWrap={eng ? 'wrap' : 'nowrap'}>
              {kontext}
              {cache}
              {limitSpalte('l5', 'Limit 5h', f5, r5, FUELL.cyan)}
              {limitSpalte('l7', 'Limit 7 Tage', f7, r7, FUELL.violett)}
              {qualitaet}
            </Box>
          </Box>
          {empf}
        </Box>
        {darunter}
      </Box>
    )
  })
}
