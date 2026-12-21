# Session-Kompass

Eine Leiste über dem Eingabefeld von Claude Code. Sie zeigt Dir auf einen Blick, wie es um Deinen Chat steht, und sagt Dir, wann ein neuer Chat besser ist.

| Feld | Was es zeigt |
|---|---|
| Kontext | wie voll der Chat ist, in Tokens, mit Ampel (grün, gelb, rot) |
| Cache | ob der Zwischenspeicher noch warm ist und wie lange noch |
| Limit 5h / Limit 7 Tage | wie viel von Deinem Nutzungslimit noch frei ist und wann es zurückgesetzt wird |
| Qualität | wie oft Du Claude in den letzten 20 Minuten korrigiert hast ("nein", "falsch", "nochmal" ...), seit wann der Chat läuft, ob er komprimiert wurde |
| Empfehlung | ein Satz, was jetzt sinnvoll ist, dazu ein Knopf |

Links sitzt Clawd im Boot: Je voller der Kontext, desto mehr Wasser.

**Knopf "Übergabe und neu":** Claude schreibt einen Übergabe-Prompt (Ziel, Stand, offene Punkte, nächster Schritt). Der Prompt landet in Deiner Zwischenablage. Du öffnest einen neuen Chat, fügst ein und drückst Enter. Klappt die Zwischenablage nicht, steht der Prompt im Eingabefeld: alles markieren, ausschneiden, im neuen Chat einfügen.

---

## Voraussetzungen

- Claude Code, aktuelle Version. Die Leiste erscheint in der Claude-Desktop-App (Reiter "Code") und im Terminal.
- Der Befehl `claude` im Terminal (Test: `claude --version`). Fehlt er, Claude Code einmal nach der Anleitung auf https://code.claude.com installieren.
- Git auf Deinem Rechner (Test: `git --version`). Ein GitHub-Konto brauchst Du nicht, das Repository ist öffentlich.
- Python oder sonst etwas brauchst Du nicht.

---

## Installieren (etwa 2 Minuten)

1. **Terminal öffnen** (Windows: PowerShell, Mac: Terminal).
2. **Plugin installieren:**

   ```
   claude plugin install session-kompass --marketplace MonkeyDSulo/session-kompass
   ```

   Kommt die Frage `Add marketplace?`, mit `y` bestätigen. Antwort am Ende: `Successfully installed plugin`. Der Hinweis "4 userConfig options not yet set" ist kein Fehler, dann gelten die Standardwerte.
3. **Claude neu starten** (Desktop-App ganz schließen und wieder öffnen) und einen neuen Chat im Reiter "Code" beginnen. Die Leiste steht über dem Eingabefeld, sobald Claude zum ersten Mal geantwortet hat.

Prüfen, ob es geklappt hat:

```
claude plugin list
```

Dort steht `session-kompass@session-kompass` mit `Status: ✔ enabled`.

---

## Updates holen

Gibt es eine neue Version, im Terminal:

```
claude plugin update session-kompass@session-kompass
```

Danach Claude neu starten. Welche Version Du hast, zeigt `claude plugin list`.

---

## Einstellen (optional)

Im Terminal in Claude Code (`claude` starten, dann tippen):

```
/plugin configure session-kompass@session-kompass
```

| Einstellung | Standard | Bedeutung |
|---|---|---|
| Kontext gelb ab | 250000 | ab hier: Thema abschließen |
| Kontext rot ab | 340000 | ab hier: Übergabe und neuer Chat |
| Limit knapp unter | 15 | ab wie viel Prozent frei ein Limit rot wird |
| Knopf "Übergabe und neu" zeigen | an | aus = nur Anzeige, kein Knopf |

Die Standardwerte passen zu einem Kontextfenster von 1 Million Tokens. Hast Du ein kleineres Fenster (zum Beispiel 200.000), nimmt die Leiste von selbst 60 % und 80 % davon.

---

## Entfernen

```
claude plugin uninstall session-kompass@session-kompass
claude plugin marketplace remove session-kompass
```


---

## Gut zu wissen

- Die Leiste liest nur Zahlen, die Claude Code ohnehin hat (Kontext, Cache, Limits). Sie schickt nichts nach außen und schreibt keine Dateien.
- Uhrzeiten zeigt sie in deutscher Zeit (Europe/Berlin).
- Die Korrektur-Erkennung ist grob: Sie zählt Nachrichten, die mit "nein", "falsch", "nochmal" und Ähnlichem anfangen.
- Der Code liegt offen im Ordner `hooks/`. Lies ihn gern vorher, ein Plugin läuft auf Deinem Rechner.
