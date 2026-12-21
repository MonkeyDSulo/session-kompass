import { expect, test } from 'claude-code/testing'

import { STANDARD, anFenster, empfehlung, grenzenAus, istKorrektur, tokens, uhrzeit, vorHeute } from './regeln'
import { AUFTRAG_UEBERGABE, balkenStuecke, bisVoll, clawdSvg, kontextStuecke, uebergabeAblegen, uebergabeAus } from './register'

test('Balken: Stücke summieren sich, Zonen am richtigen Ort', () => {
  const summe = (s: [number, string][]) => s.reduce((a, [n]) => a + n, 0)
  const k = kontextStuecke(147_000, STANDARD)
  expect(Math.abs(summe(k) - 1000) <= 3).toBe(true)
  expect(k[0]).toEqual([Math.round((147_000 / Math.round(340_000 * 1.18)) * 1000), '#34D399'])
  expect(k.every(([n]) => n <= 10_000)).toBe(true)
  expect(kontextStuecke(300_000, STANDARD)[0][1]).toBe('#FDE68A')
  expect(kontextStuecke(500_000, STANDARD).every(([, f]) => f === '#F43F5E')).toBe(true)
  expect(summe(balkenStuecke(0.42, '#60A5FA'))).toBe(1000)
  expect(balkenStuecke(2, '#60A5FA')).toEqual([[1000, '#60A5FA']])
})

test('Clawd: Zustände sichtbar ohne Farbe', () => {
  const normal = clawdSvg({ zone: 'gruen', schlaeft: false, verwirrt: false, knapp: false }, 60)
  expect(normal.startsWith('<svg')).toBe(true)
  expect(normal.includes('opacity=".75"')).toBe(false) // kein Wasser
  expect(clawdSvg({ zone: 'rot', schlaeft: false, verwirrt: false, knapp: false }, 60).includes('height="4" fill="#3B82F6"')).toBe(true)
  expect(clawdSvg({ zone: 'gruen', schlaeft: true, verwirrt: false, knapp: false }, 60).includes('animateTransform attributeName="transform" type="translate" values="0 0')).toBe(false)
  expect(normal.length < 131072).toBe(true)
})

test('Zeit bis die Limits wieder voll sind', () => {
  const t0 = Date.parse('2026-12-11T10:00:00Z')
  expect(bisVoll('2026-12-11T10:45:00Z', t0)).toBe('45m')
  expect(bisVoll('2026-12-11T13:10:00Z', t0)).toBe('3h 10m')
  expect(bisVoll('2026-12-13T14:00:00Z', t0)).toBe('2T 4h')
  expect(bisVoll(undefined, t0)).toBe('')
})

test('Übergabe-Codeblock aus der Antwort', () => {
  const antwort = 'Vorher\n```bash\nls\n```\n```\nWeiterarbeit …\n\nAUFTRAG: Knopf testen\nÄ ö ü\n```\nDer Prompt hat 40 Zeichen.'
  expect(uebergabeAus(antwort)).toBe('Weiterarbeit …\n\nAUFTRAG: Knopf testen\nÄ ö ü')
  expect(uebergabeAus('kein Block')).toBe(null)
})

const BAND = {
  plugin: 'session-kompass',
  component: 'AbovePrompt',
  props: { hasSurvey: false, bodyColumns: 140 },
} as const

const lage = { ctx: 50_000, kompr: 0, gestern: false, kalt: false, pause: 0, k20: 0 }

test('Rangfolge der Regeln', async () => {
  expect(empfehlung(lage, STANDARD).rang).toBe(0)
  expect(empfehlung({ ...lage, ctx: 260_000 }, STANDARD).rang).toBe(5)
  expect(empfehlung({ ...lage, kalt: true, pause: 75 }, STANDARD).grund).toBe('Cache kalt nach 75 min Pause')
  expect(empfehlung({ ...lage, k20: 2 }, STANDARD).rang).toBe(3)
  expect(empfehlung({ ...lage, ctx: 350_000 }, STANDARD).was).toBe('Jetzt Übergabe')
  expect(empfehlung({ ...lage, kompr: 1 }, STANDARD).rang).toBe(2)
  // gestern schlägt alles
  expect(empfehlung({ ...lage, gestern: true, ctx: 400_000, k20: 5 }, STANDARD).rang).toBe(1)
  expect(empfehlung({ ...lage, gestern: true }, STANDARD).beleg?.ampel).toBe('gruen')
})

test('Grenzen aus den Einstellungen, Rückfall bei Fehlern', async () => {
  expect(grenzenAus({ gelb_ab: 100_000 }).gelb_ab).toBe(100_000)
  expect(grenzenAus({ gelb_ab: 'x' }).gelb_ab).toBe(250_000)
  expect(grenzenAus({ rot_ab: -5 }).rot_ab).toBe(340_000)
  expect(grenzenAus({ korrektur_muster: '  ' }).korrektur_muster).toBe(STANDARD.korrektur_muster)
  expect(grenzenAus(null).korr_schwelle).toBe(2)
})

test('Grenzen passen sich einem kleinen Kontextfenster an', async () => {
  expect(anFenster(STANDARD, 1_000_000).rot_ab).toBe(340_000)
  expect(anFenster(STANDARD, 200_000)).toEqual({ ...STANDARD, gelb_ab: 120_000, rot_ab: 160_000 })
  expect(anFenster(STANDARD, undefined).gelb_ab).toBe(250_000)
})

test('Korrektur-Muster', async () => {
  expect(istKorrektur('Nein, so nicht', STANDARD)).toBe(true)
  expect(istKorrektur('Du hast schon wieder vergessen', STANDARD)).toBe(true)
  expect(istKorrektur('passt, weiter', STANDARD)).toBe(false)
})

test('Tokens und Ortszeit', async () => {
  expect(tokens(185_400)).toBe('185k')
  expect(tokens(1_200_000)).toBe('1,2 Mio')
  expect(tokens(1_000_000)).toBe('1 Mio')
  // 10.12.2026 22:30 UTC = 23:30 in Berlin, 23:30 UTC = 00:30 am 11.12.
  expect(uhrzeit(Date.UTC(2026, 11, 10, 22, 30))).toBe('23:30')
  expect(vorHeute(Date.UTC(2026, 11, 10, 22, 30), Date.UTC(2026, 11, 10, 22, 59))).toBe(false)
  expect(vorHeute(Date.UTC(2026, 11, 10, 22, 30), Date.UTC(2026, 11, 10, 23, 30))).toBe(true)
})

const T0 = Date.UTC(2026, 11, 10, 20, 0)

const engine = (on: any, ctx: number, warm: boolean, window = 1_000_000) => {
  on('session.usage', () => ({
    value: {
      startedAt: T0,
      context: { tokens: ctx, window },
      rateLimits: [
        { kind: 'seven_day', percentUsed: 20 },
        { kind: 'five_hour', percentUsed: 90 },
      ],
      promptCache: { isWarm: warm, ttl: '1h', expiresAt: warm ? T0 + 42 * 60000 : undefined },
    },
  }))
  on('clock.now', () => ({ value: T0 + 60_000 }))
  on('clock.every', () => ({ value: {} }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
}

test('Leiste: gelbe Zone, Limit knapp, Empfehlung ohne Beleg-Zeile, nur Übergabe', async ($, on) => {
  engine(on, 260_000, true)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /▲ 260k \/ 340k/ })) != null).toBe(true)
  expect((await ui.find({ type: 'Text', text: /✕ 10 % frei/ })) !== null).toBe(true)
  expect((await ui.find({ type: 'Text', text: /^80 % frei$/ })) !== null).toBe(true)
  expect((await ui.find({ type: 'Text', text: /warm, noch 41 min/ })) !== null).toBe(true)
  expect((await ui.find({ type: 'Text', text: /^▲ 260k Kontext: Thema abschließen, Übergabe vorbereiten\.$/ })) !== null).toBe(true)
  expect((await ui.find({ type: 'Svg' })) !== null).toBe(true)
  expect((await ui.find({ type: 'Text', text: /─/ })) == null).toBe(true)
  expect((await ui.find({ type: 'Text', text: /Beleg/ })) == null).toBe(true)
  expect((await ui.find({ type: 'Button', key: 'kompass-uebergabe' })) !== null).toBe(true)
  expect((await ui.find({ type: 'Button', key: 'kompass-komprimieren' })) == null).toBe(true)
  await ui.unmount()
})

test('Farben: Cache warm orange, kalt blau; 7 Tage violett, knappes 5h rot', async ($, on) => {
  engine(on, 100_000, true)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const baum = JSON.stringify(await ui.findAll({ type: 'Svg' }))
  expect(baum.includes('#FB923C')).toBe(true)
  expect(baum.includes('#A78BFA')).toBe(true)
  expect(baum.includes('#F43F5E')).toBe(true) // 5h nur noch 10 % frei
  expect(baum.includes('#1E3A5F')).toBe(false)
  expect((await ui.find({ type: 'Text', text: /^warm, noch 41 min$/ }))?.props?.color).toBe('#FB923C')
  await ui.unmount()
})

test('Fassung A: alle Angaben da, breit und eng; kalter Cache dunkelblau', async ($, on) => {
  engine(on, 100_000, false)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  for (const bodyColumns of [140, 70]) {
    for (const surface of ['desktop', 'terminal'] as const) {
      const ui = await $.ui.mount({ ...BAND, props: { hasSurvey: false, bodyColumns }, surface } as any)
      for (const t of [/^Kontext$/, /^Cache$/, /^Limit 5h$/, /^Limit 7 Tage$/, /^Qualität$/, /100k \/ 340k/, /Sitzung seit 21:00/, /keine Korrekturen/])
        expect((await ui.find({ type: 'Text', text: t })) != null).toBe(true)
      await ui.unmount()
    }
  }
})

test('Leiste: rot zeigt nur Übergabe und neu', async ($, on) => {
  engine(on, 350_000, true)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Button', key: 'kompass-uebergabe' }))?.props?.label).toBe('Übergabe und neu')
  expect((await ui.find({ type: 'Button', key: 'kompass-komprimieren' })) == null).toBe(true)
  await ui.unmount()
})

test('Klick auf Übergabe und neu schickt den Auftrag selbst ab', async ($, on) => {
  engine(on, 350_000, true)
  const gesendet: string[] = []
  on('prompt.submit', (_: unknown, e: { text: string }) => {
    gesendet.push(e.text)
    return { text: e.text }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'kompass-uebergabe' })
  expect(gesendet).toEqual([AUFTRAG_UEBERGABE])
  expect(AUFTRAG_UEBERGABE.startsWith('Übergabe und neu:')).toBe(true)
  expect(AUFTRAG_UEBERGABE.includes('AUFTRAG:')).toBe(true)
  await ui.unmount()
})

test('Leiste: alles gut, keine Knöpfe, auf jeder Oberfläche', async ($, on) => {
  engine(on, 40_000, true)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /Nichts zu tun/ })) !== null).toBe(true)
    expect((await ui.find({ type: 'Button', key: 'kompass-uebergabe' })) == null).toBe(true)
    await ui.unmount()
  }
})

test('Kleines Kontextfenster: rote Grenze bei 80 % des Fensters', async ($, on) => {
  engine(on, 170_000, true, 200_000)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /✕ 170k \/ 160k/ })) != null).toBe(true)
  expect((await ui.find({ type: 'Button', key: 'kompass-uebergabe' })) != null).toBe(true)
  await ui.unmount()
})

test('Einstellung: Übergabe-Knopf aus', { options: { uebergabe_knopf: false } }, async ($, on) => {
  engine(on, 350_000, true)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /Jetzt Übergabe/ })) != null).toBe(true)
  expect((await ui.find({ type: 'Button', key: 'kompass-uebergabe' })) == null).toBe(true)
  await ui.unmount()
})

test('Einstellung: eigene Grenzen', { options: { gelb_ab: 100_000, rot_ab: 150_000 } }, async ($, on) => {
  engine(on, 120_000, true)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /▲ 120k \/ 150k/ })) != null).toBe(true)
  await ui.unmount()
})

// Das Testwerkzeug kennt $.ui.copy nicht: geprüft wird hier der Rückfall ins Eingabefeld,
// die Zwischenablage selbst im echten Lauf.
test('Übergabe: ohne Zwischenablage ins Eingabefeld', async ($, on) => {
  const gefuellt: string[] = []
  on('prompt.fill', (_: unknown, e: { text: string }) => {
    gefuellt.push(e.text)
    return { isFilled: true }
  })
  expect(await uebergabeAblegen($, 'Stand\nAUFTRAG: weiter')).toBe('feld')
  expect(gefuellt).toEqual(['Stand\nAUFTRAG: weiter'])
})
