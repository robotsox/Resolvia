# kein-ki-slop

Macht deutsche Texte schärfer und menschlicher: entfernt KI-Muster, ohne die Stimme des Autors zu verlieren. Zwei Aufgaben: **Edit** überarbeitet den Text und listet auf, was sich geändert hat. **Detect** prüft nur und belegt jedes gefundene Muster mit Zitat und Fix, ohne umzuschreiben.

## Was der Skill findet

Verbannte Buzzwords (revolutionieren, nahtlos, Gamechanger …), leere Phrasen und Adverbien, binäre Kontraste, Räusper-Einstiege, Doppelpunkt-Reveals, Scheinanalyse, Wichtigkeits-Puffery, Weasel-Attribution, Synonym-Rotation, Konnektoren-Ketten, Passiv-Inflation, Drama-Fragmente, Frage-Überschriften-Ketten, Fazit-Recaps, Formatierungs-Slop und falsche Gedankenstriche.

Deutsch-spezifisch, was englische Slop-Skills nicht abdecken: Nominalstil mit Funktionsverben („die Erstellung erfolgt“ wird zu „das System erstellt“), Modalpartikeln (halt, eben, doch) werden als Stimme geschützt statt gestrichen, das Du/Sie-Register wird durchgehalten, und Denglisch bleibt, wenn es erkennbar zum Autor gehört.

## Beispiel

Vorher:

> Es ist wichtig zu beachten, dass die Erstellung des Angebots vollautomatisch erfolgt – ein echter Gamechanger für Ihren Workflow.

Nachher:

> Das System erstellt das Angebot automatisch.

## Nutzung

Text überarbeiten lassen:

```
/kein-ki-slop

[Text]
```

Nur prüfen, ohne umzuschreiben:

```
/kein-ki-slop Klingt das nach KI? Bitte nicht umschreiben.

[Text]
```

Der Skill vergibt keine Scores und behauptet keine KI-Autorschaft: Benannte Muster mit Zitat sind Belege, die sich nachprüfen lassen. Ein KI-Detektor liefert dagegen nur eine Wahrscheinlichkeit ohne Beleg.

## Dateien

- `SKILL.md` – Regeln, Muster, Workflow
- `eval.md` – Checkliste, gegen die der Skill jede eigene Überarbeitung prüft
- `evals/` – Testfälle

## Herkunft

Basiert auf [no-ai-slop](https://github.com/petergyang/no-ai-slop) von Peter Yang (MIT), für deutsche Texte neu geschrieben und um die deutsch-spezifischen Muster erweitert. Für englische Texte das Original verwenden.

## Lizenz

MIT (siehe [LICENSE](LICENSE)) – Copyright Peter Yang (Original) und Steve Attwood (deutsche Adaption).
