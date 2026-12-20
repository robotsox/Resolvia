# deutsche-typografie

Korrigiert deutsche Texte auf Zeichenebene: Anführungszeichen, Striche, Leerzeichen, Zahlen- und Datumsformate. Formulierungen fasst der Skill nicht an – dafür gibt es [kein-ki-slop](../kein-ki-slop/), beide lassen sich kombinieren. Richtschnur sind Duden und DIN 5008. Zwei Aufgaben: **Korrigieren** (Standard) und **Prüfen** (nur Befundliste, nichts wird geändert).

## Was der Skill korrigiert

| Vorher | Nachher |
| --- | --- |
| "Gerade Zollzeichen" | „Deutsche Anführungszeichen“ |
| Mo-Fr 9.00 - 17.00 Uhr | Mo–Fr 9–17 Uhr |
| 25%, 10kg, z.B. | 25 %, 10 kg, z. B. (geschützte Leerzeichen) |
| €19.99 | 19,99 € |
| 15. August, 2026 | 15. August 2026 |
| Das war's... | Das war’s … |

Dazu Malzeichen (3 × 4 m statt 3x4m), echtes Minus (−5 °C) und eine Zeichenreferenz mit Unicode-Codepoints und HTML-Entities zum Nachschlagen.

## Schutzregeln

Code, URLs, Pfade und technische Bezeichner bleiben zeichengenau erhalten. Englische Passagen behalten englische Typografie. Schweizer Konventionen («…», 10'000, CHF 20.50) werden respektiert statt auf deutsche Regeln umgebogen. Und der Skill ändert nur Zeichen, nie Wortlaut.

## Nutzung

```
/deutsche-typografie

[Text]
```

Nur prüfen: eine Frage wie „Stimmt die Typografie?“ voranstellen. Unsichtbare Änderungen wie geschützte Leerzeichen benennt der Skill im Änderungsbericht ausdrücklich, sonst sieht man sie nicht.

## Warum es diesen Skill gibt

Der erste Entwurf dieses Skills fiel durch die eigene Prüfung: 31 deutsche Anführungszeichen, alle mit dem falschen Zeichen geschlossen, geschrieben von derselben KI, die die Regeln formuliert hat. Genau für diese Sorte Fehler ist der Skill da.

## Dateien

- `SKILL.md` – Regeln und Zeichenreferenz
- `eval.md` – Selbstprüfung nach jeder Korrektur
- `evals/` – Testfälle

## Lizenz

MIT (siehe [LICENSE](LICENSE)).
