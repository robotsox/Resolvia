# Resolvia

DNS-Forwarder und Filter mit deutscher Adminoberfläche auf Basis von [Tabler](https://tabler.io/). Resolvia fragt konfigurierbare Resolver ab. Die lokale DNSSEC-Validierung ist optional. Resolvia betreibt keine autoritativen Zonen und führt keine eigene Rekursion ab den Root-Servern durch.

## Änderungen in 0.8.10

Unter **Dashboard → Upstream-Antwortzeiten** siehst du je Upstream eine Zeile und je Knoten eine Spalte. Wähle **Median**, **P95** oder **Zuletzt**. Je dunkler das Blau, desto länger war die Antwortzeit. Ein Klick auf einen Wert zeigt die Messdetails. Ein Klick auf den Servernamen öffnet den gemeinsamen Zeitverlauf.

## Änderungen in 0.8.9

Im **Abfrageprotokoll** stehen IPv4- und IPv6-Adressen in einer Zeile. Bei Platzmangel kürzt Resolvia lange IPv6-Adressen in der Mitte. Tippe auf die Adresse, um sie vollständig zu sehen und mit **IP kopieren** zu übernehmen. Die Suche berücksichtigt weiterhin die ganze Adresse.

Bei neuen Abfragen zeigt **TTL** die kürzeste Gültigkeitsdauer der Antwortdaten in Sekunden. Bei einem Cache-Treffer siehst du die Restlaufzeit zum Zeitpunkt der Antwort. **Negativ-TTL** kennzeichnet die Gültigkeitsdauer einer negativen NXDOMAIN-Antwort mit passendem SOA-Eintrag. Fehlt ein Wert, etwa bei einer lokalen Sperre oder einem älteren Eintrag, bleibt die Angabe aus. Aktualisiere alle Clusterknoten, damit sie die TTL im gemeinsamen Protokoll übertragen.

## Änderungen in 0.8.8

Unter **Clients & Geräte → Clients & Gruppen → Clientstatistik** kannst du auch die Statistik öffentlicher DoH-Pfade und einzelner IP-Adressen löschen. Suche zum Beispiel nach `/dns-query/tablet`. Über **Protokoll durchsuchen** findest du bei aktivierter Protokollierung weitere Clients außerhalb der Rangliste. Die Suche im Protokoll umfasst alle noch gespeicherten Abfragen. Bei Bedarf kannst du weitere Seiten laden.

Wähle am Hauptserver den gesamten Cluster oder einen Knoten aus. Der Papierkorb löscht nach Bestätigung die Einzelabfragen und Ranglisteneinträge des gewählten Clients für **alle Zeiträume** in dieser Auswahl. Ein gleichnamiges Gerät mit Schlüssel und ein öffentlicher DoH-Pfad bleiben getrennt. Geräteschlüssel, Gruppen und Gesamtzähler bleiben erhalten. Neue Abfragen zählen wieder.

**Performance & Cache → Performance** zeigt die Anfragen pro Sekunde als Linie. Wenn du auf einen Messpunkt zeigst, siehst du den Wert für diese Sekunde.

### iPhone-Widget mit Scriptable

1. Öffne **Verwaltung → iPhone-Widget** über die HTTPS-Adresse eines einzelnen Knotens. Der Schlüssel gilt nur dort. Verwende eine Adresse, die immer zu diesem Knoten führt.
2. Tippe auf **Skript kopieren**. Erstelle in [Scriptable](https://scriptable.app/) ein Skript namens „Resolvia“ und füge den Inhalt ein. Beim Kopieren trägt Resolvia die Serveradresse ein. Beim [Download](public/Resolvia.js) gibst du sie selbst ein.
3. Erstelle im Portal einen Widget-Schlüssel für das iPhone. Kopiere ihn, starte das Skript einmal und gib den Schlüssel ein. Das Portal zeigt ihn nur einmal. Das Skript speichert ihn nach dem ersten erfolgreichen Abruf im Schlüsselbund.
4. Füge dem Home-Bildschirm ein Scriptable-Widget hinzu und wähle unter „Widget bearbeiten“ das Skript „Resolvia“. Ohne Parameter siehst du den gesamten Cluster. Für einen einzelnen Knoten trägst du dessen Namen als Parameter ein.

Das Widget zeigt die letzten 24 Stunden in Viertelstunden. Der Zähler oben gibt an, wie viele Knoten Daten geliefert haben. Ab der mittleren Größe siehst du auch die mittlere Antwortzeit und die Anteile von IPv4 und IPv6 an den Anfragen mit bekannter IP-Version. Die Cache-Trefferquote bezieht sich auf Anfragen, die der Cache beantworten konnte. Der Zeitstempel zeigt den letzten Abruf. Das Skript bittet nach 15 Minuten um neue Daten. iOS legt den tatsächlichen Zeitpunkt fest.

Bis zu 16 Schlüssel pro Knoten erlauben den Zugriff auf zusammengefasste Statistiken über `GET /api/widget`. Einzelabfragen, Clientnamen und Einstellungen sind damit nicht abrufbar. Unter **Verwaltung → iPhone-Widget → Widerrufen** sperrst du einen einzelnen Schlüssel. Bereits angezeigte Werte können bis zur nächsten Aktualisierung auf dem iPhone bleiben.

## Änderungen in 0.8.7

Im **Abfrageprotokoll** pausiert die Live-Ansicht, sobald du über den Anfang der Liste hinaus nach unten scrollst. So bleibt die Abfrage, die du gerade liest, an ihrem Platz. Die Liste bleibt auch bei markiertem Text, Tastaturfokus auf einem Eintrag oder offener IP-Auskunft stehen. Am Listenanfang aktualisiert sie sich wieder alle zwei Sekunden. Wenn du selbst auf „Pausieren“ getippt hast, geht es erst mit „Live starten“ weiter.

## Änderungen in 0.8.6

Unter **Abfragen → Abfrageprotokoll** kannst du bei „Knoten“ den gesamten Cluster oder einen einzelnen Server auswählen. Die erste Seite zeigt standardmäßig die neuesten Abfragen aller Knoten und aktualisiert sich alle zwei Sekunden. Unter der Uhrzeit steht der Name des Knotens, der die Anfrage beantwortet hat. Die Filter bleiben beim Wechsel erhalten. Öffnest du „Live-Abfragen“ aus einer Clientstatistik, übernimmt das Protokoll den Client und die Knotenauswahl.

Aktualisiere alle Knoten auf mindestens 0.8.6. Bei fehlenden Antworten nennt Resolvia die betroffenen Knoten. Die verfügbaren Einträge bleiben sichtbar. Die Uhrzeiten stammen vom jeweiligen Server. Für die richtige Reihenfolge sollten die Uhren synchron laufen.

Die Datenbanken bleiben lokal. Angemeldete Administratoren auf jedem Clusterknoten können über den Hauptserver auch Einzelabfragen anderer Mitglieder abrufen. Dafür überträgt Resolvia bei geöffnetem Protokoll gefilterte Seiten einschließlich Domains, Clientnamen und erfasster IP-Adressen über den authentifizierten HTTPS-Kanal. Die regelmäßigen Statistikberichte enthalten weiterhin keine Einzelabfragen.

## Änderungen in 0.8.5

Im Dashboard und in der Clientstatistik zeigen zwei Ringdiagramme die Anteile der Anfragen nach IP-Version und Zugang. Als bekannt zählen Anfragen mit gültigem Schlüssel oder über einen privaten DNS-Zugang. Anonyme Anfragen an öffentliche Zugänge zählen auch dann als öffentlich, wenn der DoH-Pfad einen Gerätenamen enthält. Die Prozentwerte beziehen sich jeweils auf die zugeordneten Anfragen. Bei älteren Daten und internen Tests kann die Zuordnung fehlen.

Die Linien für Cache-Treffer und Antwortzeit zeigen den Verlauf im gewählten Zeitraum. Lücken markieren Intervalle ohne Messwert. Die Cache-Trefferquote im Dashboard bezieht sich auf cachefähige Anfragen, der Anteil in der Clientstatistik auf alle Anfragen des Clients.

## Änderungen in 0.8.4

Bei zwei getrennten Node.js-Anwendungen in konsoleH kann der [DoH-Wrapper](deploy/konsoleh/README.md#zweite-domain-mit-eigenem-doh-wrapper) die öffentliche Client-IP für das Abfrageprotokoll und die Statistik an den lokalen Knoten weitergeben. Das Webupdate aktualisiert den Knoten. Den Wrapper der gemeinsamen Domain musst du separat aktualisieren. Ältere Protokolleinträge behalten die damals erfasste Adresse.

## Änderungen in 0.8.3

Im **Abfrageprotokoll** kannst du nach IPv4, IPv6 oder fehlender öffentlicher IP filtern. Die IP-Version beschreibt die Verbindung des Clients zum Resolver oder zum vertrauenswürdigen Proxy. Fragt ein Client über IPv6 einen A-Eintrag ab, erscheint die Anfrage unter IPv6. Auch private Adressen zählen zur jeweiligen IP-Version. „IP-Version unbekannt“ zeigt nur Anfragen ohne bekannte Verbindungsart.

Das Protokoll liegt auf dem Knoten, der die Anfrage beantwortet hat. Die letzte öffentliche IP aus dem Clusterbericht gilt nur für die Clientstatistik. Resolvia übernimmt sie nie nachträglich in einzelne Abfragen. Bei neuen DoH-Anfragen zeigt Resolvia an, wenn etwa eine Proxyangabe fehlt oder die Proxyprüfung noch läuft. Prüfe bei wiederkehrenden Lücken die Client-IP auf dem betroffenen Knoten unter „Geräte verbinden“.

**IP-Auskunft** öffnest du mit einem Klick auf die Adresse im Protokoll oder in der Clientstatistik. Bei öffentlichen Adressen fragt der Knoten dann das gekürzte Netz (IPv4 /24, IPv6 /48) bei [RIPEstat](https://stat.ripe.net/) ab. Der Dienst erhält dabei die Absenderadresse des Knotens. Clientnamen und abgefragte Domains bleiben lokal. Für private und reservierte Adressen entfällt die externe Anfrage. Netzbetreiber und Registrierungsland beziehen sich auf das Netz. Sie geben keinen sicheren Aufschluss über den Standort des Geräts.

## Änderungen in 0.8.2

**Abfragen → Aufbewahrung → Daten löschen …** öffnet am Hauptserver die Auswahl für einen Knoten oder den gesamten Cluster. Markiere Einzelabfragen, Top Clients, Top Domains, Upstream-Server oder Zähler und Verlauf. „Alles auswählen“ markiert alle fünf Bereiche. Die Schaltfläche „Auswahl löschen“ löscht die markierten Daten endgültig. Einstellungen, Geräte und DNS-Cache bleiben erhalten.

Die Auswahl umfasst die letzte Stunde, die letzten 6 oder 24 Stunden, 7 oder 30 Tage oder alle Zeiträume. Wie im Dashboard zählt der laufende 15-Minuten-Block mit. Bei „Letzte Stunde“ um 14:37 Uhr beginnt der Zeitraum um 13:45 Uhr. Der Hauptserver gibt allen Knoten denselben Beginn vor. Neue Abfragen zählen nach dem Löschen wieder. Fehlt die Bestätigung eines Knotens, prüfe seine Erreichbarkeit und Version. Die Löschung wird auf diesem Knoten nicht automatisch nachgeholt. Alle beteiligten Knoten brauchen mindestens 0.8.2.

Die Clientstatistik entsteht aus Einzelabfragen. Wenn du nur „Top Clients“ löschst, bleiben die Abfragen einschließlich der Clientnamen und IP-Adressen im Protokoll. Wähle auch „Einzelabfragen“, um diese Daten zu entfernen. Umgekehrt bleiben Ranglisten und Zähler bestehen, wenn du nur Einzelabfragen löschst.

**Upstream-Server** behalten bei aktiver Protokollierung je Knoten bis zu 50 erfolgreiche Messungen pro Server, die letzte Prüfung und die Werte für die Latenzauswahl. Resolvia speichert sie alle 30 Sekunden und beim regulären Beenden verschlüsselt in `statistics/archive.sqlite`. Es gilt die Frist „Zähler und Upstreams“. Bei einem abrupten Abbruch können Messungen seit der letzten Speicherung fehlen.

Unter **Clients & Geräte → Geräte verbinden → Client-IP prüfen** siehst du die Verbindung des Browsers zum Knoten und die erkannten IP-Adressen. Für [konsoleH](deploy/konsoleh/README.md) kann Resolvia die öffentliche IP auch über einen Unix-Socket für die Statistik ermitteln.

## Änderungen in 0.8.1

**Öffentliche IP** erscheint in „Top Clients“, der Rangliste und der Clientstatistik. Bei einem Wechsel zeigt Resolvia die letzte bekannte öffentliche Quelladresse im gewählten Zeitraum. Im Abfrageprotokoll steht die Adresse der jeweiligen Anfrage. Bei einem gemeinsamen Internetanschluss können mehrere Geräte dieselbe öffentliche IP haben. Private Adressen werden nicht als öffentliche IP ausgewiesen.

**Live-Abfragen** öffnet aus der Clientstatistik das Abfrageprotokoll mit dem passenden Clientfilter. Unter „Abfragen“ kannst du den Client wechseln und zusätzlich nach Status, Domain oder öffentlicher IP filtern. Ein Gerät mit Schlüssel und ein öffentlicher DoH-Pfad mit demselben Namen haben eigene Einträge. Die erste Seite aktualisiert sich alle zwei Sekunden. Zum Lesen älterer Abfragen kannst du pausieren oder weiterblättern. „Live starten“ wechselt zurück zur ersten Seite. Das Protokoll bleibt auf dem jeweiligen Knoten.

**IPv4 und IPv6** zeigen den Anteil der DNS-Anfragen nach der IP-Version der Quelladresse. Auch private Netze zählen. Eine AAAA-Abfrage über IPv4 zählt zu IPv4. Anfragen ohne bekannte IP-Version erscheinen separat und fließen nicht in die Prozentwerte ein. Das gilt auch für Daten aus älteren Versionen. Das Diagramm berücksichtigt die gewählte Zeitspanne und die Knotenauswahl.

Für DoH braucht jeder Knoten eine verlässliche Quelladresse. Hinter Pangolin trägst du in [`DOH_CLIENT_IP` die festen Adressen der vertrauenswürdigen Proxys ein](deploy/vserver/PANGOLIN.md#clientnetze-für-doh). Dieselbe Einstellung gilt für netzabhängige DNS-Regeln. Ohne geprüfte Proxykette lässt du das Feld leer. Bei einer direkten Verbindung ohne Proxy mit unveränderter Quelladresse kannst du `DOH_CLIENT_IP=direct` verwenden. Die Anzeige beginnt mit den ersten zuordenbaren Anfragen ab 0.8.1.

Für gespeicherte Adressen gelten die Aufbewahrungsfristen für Clients und Abfragen. Clusterberichte enthalten die letzte öffentliche IP je aufgeführtem Client mit Zeitstempel. Bei ausgeschalteter Protokollierung zählt Resolvia weiterhin die IP-Versionen im Dashboard.

## Änderungen in 0.8.0

**Vor dem Update auf 0.8.0** solltest du jeden Knoten einzeln stoppen und sein vollständiges Datenverzeichnis samt Schlüsseln sowie die `.env` sichern. Bewahre die Sicherung außerhalb von `DATA_DIR` auf. Plane freien Platz für die neuen Datenbanken und den Domainindex ein. Beim ersten Start übernimmt Resolvia die Daten und entfernt alte Dateien automatisch. Für eine Rückkehr zu 0.7.9 brauchst du die passende Sicherung.

Jeder Knoten speichert seine Daten lokal. Der DNS-Server beantwortet Cache-Treffer und prüft Blocklisten weiterhin im Arbeitsspeicher.

| Datei in `DATA_DIR` | Inhalt |
| --- | --- |
| `statistics/archive.sqlite` | Minutenwerte, Viertelstundenwerte und Ranglisten für das Dashboard |
| `statistics/queries.sqlite` | Abfrageprotokoll, Clientstatistik und neuer Index für die Suche nach Clients je Domain |
| `blocklists.sqlite` | Verschlüsselte Listeninhalte mit getrennten Verweisen für lokale Einstellungen, Replikate und Quorum |
| `cache/answers.sqlite` | Verschlüsselte DNS-Antworten mit Restlaufzeit und Trefferzahl |

Jede Datenbank braucht die gleichnamige `.key`-Datei. Lass auch die von SQLite verwalteten Dateien mit den Endungen `-wal` und `-shm` im Verzeichnis. Die Domainindizierung läuft im Hintergrund. Bis sie fertig ist, durchsucht Resolvia die noch fehlenden Abschnitte im Abfrageprotokoll.

### Automatische Bereinigung

Nach dem Speichern und Prüfen entfernt Resolvia die bisherigen Statistik- und Cache-Dateien samt erkannten temporären Kopien. Die alten Schlüssel `statistics/statistics.key` und `cache/responses.key` entfallen erst, wenn keine zugehörigen Dateien mehr vorhanden sind. Bei einem Abbruch setzt Resolvia die Bereinigung beim nächsten Start fort. Dateien mit geändertem Inhalt lässt es stehen.

Für Blocklisten vergleicht Resolvia die bisherigen JSON-Dateien mit dem übernommenen Listenstand. Es entfernt nur übereinstimmende Dateien mit einer bekannten Listen-ID. Benötigen mehrere Konfigurationen dieselbe Liste, bleibt der Inhalt erhalten, bis der letzte Verweis entfällt. Eigene Dateien und Sicherungen bleiben erhalten. Es gibt keinen pauschalen Löschlauf über das Datenverzeichnis.

### Ladezeiten im lokalen Vergleich

Die Tabelle zeigt den Median aus je drei Läufen mit Beispieldaten auf demselben Rechner. Die Zeiten erfassen die Arbeit des Servers. Die Darstellung im Browser und die Internetverbindung kommen hinzu.

| Messung | 0.7.9 | 0.8.0 |
| --- | ---: | ---: |
| Dashboard für 7 Tage | 70,48 ms | 18,97 ms |
| Dashboard für 30 Tage | 333,78 ms | 80,18 ms |
| Dashboard für 90 Tage | 1 368,23 ms | 241,75 ms |
| Clients zu einer Domain | 61,44 ms | 3,31 ms |
| Speichern nach einem Cache-Treffer | 30,89 ms | 0,72 ms |
| Clientstatistik für 24 Stunden auf einem Knoten | 2,81 ms | 2,85 ms |
| Clientstatistik für 24 Stunden auf drei Knoten | 8,73 ms | 9,20 ms |
| Direkter Folgeabruf auf drei Knoten | 6,51 ms | 6,25 ms |

`node scripts/benchmark-storage.mjs` prüft 8 640 Viertelstunden mit je einer Anfrage, eine Domainsuche mit 49 Treffern in 100 000 Abfragen und das Speichern bei 1 000 Cache-Einträgen. Der letzte Wert misst den Schreibvorgang. Die DNS-Antwort hat der Client zu diesem Zeitpunkt bereits erhalten.

`node scripts/benchmark-clients.mjs` misst drei lokale Knoten mit je 100 000 Abfragen über HTTPS. Der Import mit Indexaufbau dauerte einmalig 2,87 s gegenüber 2,09 s in 0.7.9. Bei umfangreichen Protokollen kann der erste Aufbau länger dauern.

## Änderungen in 0.7.9

Die **Clientstatistik** fragt alle gewählten Knoten gleichzeitig ab. Wenn noch Antworten fehlen, zeigt Resolvia einen Zwischenstand mit den Namen der ausstehenden Knoten. Sobald die Antworten eintreffen, aktualisieren sich die Diagramme. Nach spätestens 25 Sekunden markiert der Hauptserver fehlende Berichte.

Aktualisiere alle Knoten auf mindestens 0.7.9. Jedes Replikat öffnet zum Hauptserver eine dauerhafte HTTPS-Verbindung über `POST /cluster/v1/stats?operation=stream` mit seinem bisherigen Zugang. Dafür brauchst du keinen zusätzlichen Port. Wenn ein Proxy die Antworten puffert, deaktiviere die Pufferung für diesen Pfad und für `/api/relations`. Bei einem Verbindungsabbruch versucht Resolvia, den Kanal wieder zu öffnen. Der reguläre Statistikabgleich bleibt auch mit älteren Knoten verfügbar.

Beim ersten Start berechnet ein eigener Worker aus dem vorhandenen Abfrageprotokoll die Viertelstundenwerte je Client. Der verschlüsselte Index braucht zusätzlichen Platz im Datenvolume. Bis der Aufbau abgeschlossen ist, liest Resolvia fehlende Abschnitte direkt aus dem Protokoll. Solche Abrufe können länger dauern. Jeder Knoten hält bis zu 24 Berichte für höchstens 15 Sekunden im Arbeitsspeicher. Eine neue Anfrage des Clients macht seinen Bericht sofort ungültig. Löschungen und kürzere Aufbewahrungsfristen gelten auch für Index und Zwischenspeicher.

### Ladezeiten messen

`node scripts/benchmark-clients.mjs` erzeugt drei lokale Testknoten mit je 100 000 Abfragen von 100 Clients. Der Test benötigt OpenSSL und verwendet ein temporäres Zertifikat. Er misst vom Aufruf der Statistik bis zum ersten Zwischenstand und zum vollständigen Ergebnis. Die Zeit für die Darstellung im Browser und die Internetverbindung zum Server kommen im Betrieb hinzu.

Im lokalen Test lag der Median aus drei Abrufen der Tagesansicht nach dem Indexaufbau bei 3,03 ms für einen Knoten und 9,74 ms für alle drei Knoten über HTTPS auf demselben Rechner. Der unmittelbare Folgeabruf im Cluster dauerte im Median 6,96 ms. Der Test prüft die Summe von 1 000 Anfragen pro Knoten und 3 000 im Cluster.

## Änderungen in 0.7.8

Die Seitenleiste hat jetzt neun Einträge. Innerhalb eines Bereichs wechselst du über die Reiter oben auf der Seite. Deine bisherigen Links bleiben gültig.

| Menüpunkt | Reiter |
| --- | --- |
| Performance & Cache | Performance, DNS-Cache |
| Abfragen | Abfrageprotokoll, Aufbewahrung |
| Clients & Geräte | Clients & Gruppen, Geräte verbinden |
| Lokales DNS | DNS-Umschreibungen, DNS-Zonen |
| Cluster & Failover | Cluster, DNS-Failover |
| Verwaltung | Updates, Passkeys |

Dashboard, Blocklisten und Upstream-Server öffnest du direkt über die Seitenleiste.

## Änderungen in 0.7.7

Unter **Clients & Gruppen** findest du die Gruppen und eine durchsuchbare Clientliste. Beim Bearbeiten einer Gruppe wechselst du zwischen **Geräte & Netze**, **Filter**, **Zeitplan** und **DNS-Auflösung**. Mit **Gruppe speichern** übernimmst du alle vier Bereiche. Das Fenster **DNS testen** zeigt die optionale Client-IP in einer eigenen Zeile.

Klicke in der Clientliste, unter **Top Clients**, im Abfrageprotokoll oder unter **Geräte verbinden** auf einen Client. Die **Clientstatistik** zeigt Anfragen, Sperren, Cache-Treffer, Antwortzeiten, Domains, Upstreams, Protokolle und Abfragetypen. Du kannst Zeitraum und Knoten wählen. Öffentliche DoH-Pfade und gleichnamige registrierte Geräte zählen getrennt.

Die Auswertung verwendet die gespeicherten Einzelabfragen. Die kürzeste Aufbewahrungsfrist für Clients, Domains und Abfragen bestimmt, wie weit sie zurückreicht. Die Ranglisten enthalten bis zu 500 Domains pro Knoten und insgesamt. Die Diagramme zählen auch Anfragen an weitere Domains. Mit **Aktualisieren** lädst du die Daten neu.

**Statistik löschen** entfernt nach Bestätigung die Einzelabfragen und Ranglisteneinträge des gewählten Clients für **alle Zeiträume**. Im Cluster wählst du am Hauptserver einen Knoten oder **Gesamter Cluster**. Alle beteiligten Knoten brauchen mindestens Version 0.7.7. Prüfe bei fehlender Bestätigung den betroffenen Knoten und wiederhole dort die Löschung bei Bedarf. Offline-Knoten holen sie nicht automatisch nach. Geräteschlüssel, Gruppen, Anzeigenamen und zusammengefasste Zähler bleiben erhalten. Neue Abfragen erscheinen wieder in der Statistik.

## Änderungen in 0.7.6

Auf dem Hauptserver findest du unter **Geräte verbinden → Geräteschlüssel → DNS-Stamps** jetzt auch die einzelnen Cluster-Knoten. Jeder Stamp verwendet die HTTPS-Adresse des Knotens aus `PUBLIC_ORIGIN` und den Schlüssel des ausgewählten Geräts. Gleiche Adressen erscheinen nur einmal. Die Liste zeigt die hinterlegten Ziele, auch wenn ein Knoten gerade offline ist.

Für das DNS-Failover wählst du die gemeinsame Domain. Bei einem direkten Knoten muss dein Gateway selbst zu einem anderen Server wechseln können. Unter **Feste IP-Adressen** wählst du die Domain aus, deren IPv4- und IPv6-Adressen du brauchst. Der Stamp behält den gewählten Hostnamen für die TLS-Verbindung bei.

## Änderungen in 0.7.5

Unter **Geräte verbinden → Geräteschlüssel → DNS-Stamps** kannst du für jedes registrierte Gerät einen DoH-Stamp kopieren. Im Cluster öffnest du die Ansicht auf dem Hauptserver. Füge den Wert einschließlich `sdns://` in UniFi unter **Encrypted DNS → Custom → DNS Stamp** ein.

Wähle die Domain für das DNS-Failover. Das Gateway muss sie beim Start auflösen können. Beim Öffnen fragt Resolvia auch die IPv4- und IPv6-Adressen der Domain ab. Ein Stamp mit fester IP verwendet immer diese Adresse, selbst wenn sie aus dem DNS verschwindet. Halte die Stamps geheim. Sie enthalten den jeweiligen Geräteschlüssel.

## Änderungen in 0.7.4

Unter **DNS-Umschreibungen → Einzelne Clients** hat das Feld „Clients auswählen“ jetzt einen deutlicheren Rahmen und einen Pfeil. Der Rahmen wird blau, wenn du mit der Maus über das Feld fährst, es per Tastatur auswählst oder die Liste öffnest.

## Änderungen in 0.7.3

Unter **DNS-Umschreibungen → Freigabe → Einzelne Clients** kannst du mehrere Geräte im Suchfeld auswählen. Das Dropdown zeigt Geräte mit DoH-Schlüssel, bekannte IP-Adressen und öffentliche DoH-Pfade aus den Top-Clients der letzten 24 Stunden. Im Cluster nutzt Resolvia dazu die aktuellen Berichte der Knoten. Fehlende IP-Adressen oder Pfade kannst du zeilenweise ergänzen.

**Öffentliche Pfade sind frei wählbar.** Wählst du `/dns-query/iphone`, erhält jeder mit diesem Pfad die Umschreibung. `/dns-query/iphone/test` und `/dns-query/iPhone` bleiben davon unberührt. Ein Gerät mit eigenem Schlüssel und dem Namen „iphone“ hat einen separaten Eintrag.

Ein Treffer genügt. Wähle für private Ziele nur Geräteschlüssel oder vertrauenswürdige Quelladressen. Die Auswahl bleibt in der Regel gespeichert, wenn der Name aus der Statistik verschwindet. Aktualisiere vor dem Einsatz alle Knoten. Ältere Versionen lassen Regeln mit öffentlichen Pfaden pausiert.

## Änderungen in 0.7.2

Unter **DNS-Umschreibungen → Neue Regel → Freigabe → Einzelne Clients** kannst du Geräte mit eigenem DoH-Schlüssel und einzelne IPv4- oder IPv6-Adressen auswählen. Du kannst auch bestehende Regeln bearbeiten. Aktualisiere vorher alle Knoten. Ältere Versionen sehen die neuen Regeln als pausiert.

Resolvia übernimmt bekannte IP-Adressen aus **Clients & Gruppen** und **LAN-Anzeigenamen**. Weitere Adressen kannst du direkt eintragen. Die Regel speichert die ausgewählten IP-Adressen und Geräte-IDs. Wenn du eine IP später einem anderen Gerät zuweist, gilt die Freigabe für dieses Gerät.

Die Regel greift, sobald **eine** ausgewählte IP oder **ein** ausgewählter Geräteschlüssel passt. Teilen sich Geräte eine IP-Adresse, wähle nur die gewünschten DoH-Schlüssel. Ein frei gewählter Name im öffentlichen DoH-Link genügt dafür nicht. Widerrufst du den letzten Schlüssel und bleibt kein anderer Client ausgewählt, pausiert Resolvia die Regel.

## Änderungen in 0.7.1

Unter **Performance → Cache im Cluster** siehst du für jeden Knoten das tatsächliche Cache-Limit, die belegten Einträge, die prozentuale Auslastung und den Zeitpunkt des letzten Berichts. Das gilt auch für automatisch berechnete Limits.

**Vorgeladene Domains** zählt die aktuell gültigen Domainnamen, die der Knoten auf Hinweis aus dem Cluster erfolgreich aufgelöst und gespeichert hat. A und AAAA zum selben Namen zählen zusammen einmal. Wenn der letzte gültige Eintrag abläuft oder aus dem Cache verschwindet, sinkt der Wert. **Vorladeanfragen** zählt alle gestarteten Versuche seit dem Start des Knotens, einschließlich erfolgloser Anfragen.

Aktualisiere alle Knoten auf 0.7.1, damit jeder die neuen Zähler meldet. Bei der ersten Aktualisierung von 0.7.0 fehlt den bisherigen Cache-Einträgen die Kennzeichnung für das Vorladen. Die Übersicht aktualisiert sich alle 10 Sekunden. Replikate melden ihre Werte etwa alle 20 Sekunden. Fehlende Werte und Berichte, die älter als 90 Sekunden sind, erscheinen als Strich.

## Änderungen in 0.7.0

Unter **Performance** siehst du die Anfragen pro Sekunde, den Spitzenwert seit dem Start und die Antwortzeiten für DNS und DNSSEC. P95 gibt an, nach welcher Zeit 95 % der Messungen abgeschlossen waren. Die Ansicht zeigt auch die Prozessorlast, Wartezeiten im Hauptthread, die Warteschlange des Abfrageprotokolls und die Wiederverwendung von Verbindungen. Die Upstream-Tabelle vergleicht die P95-Werte der Knoten. Die lokalen Kennzahlen gelten für den geöffneten Knoten.

### Cache und Cluster

- Unter **DNS-Cache** kannst du das Limit automatisch bestimmen lassen. Alle 30 Sekunden berechnet jeder Knoten aus dem verfügbaren Arbeitsspeicher und den Grenzen des Prozesses ein Limit zwischen 256 und 65 536 Einträgen. Der bisherige manuelle Wert bleibt gespeichert. Die Automatik ist anfangs ausgeschaltet.
- Häufig genutzte Antworten belegen einen geschützten Teil des Caches. Bei aktivierter Erneuerung prüft Resolvia beliebte Antworten auch zwischen zwei Clientanfragen und erneuert bis zu vier pro Sekunde im Hintergrund. Anfragen mit eigenem Clientprofil bleiben von diesem regelmäßigen Vorladen ausgenommen.
- Das optionale Vorladen im Cluster übermittelt bis zu 16 häufig abgefragte Domainnamen samt Typ und Trefferzahl pro Knoten. Das gilt auch bei ausgeschaltetem Abfrageprotokoll. Aktiviere diese Option nur in einem vertrauenswürdigen Cluster, nachdem alle Knoten aktualisiert wurden. Jeder Knoten fragt bis zu vier fehlende Namen pro 20 Sekunden über seine eigenen Upstreams ab. Clientdaten und DNS-Antworten bleiben beim jeweiligen Knoten. Eigene Zonen, Umschreibungen und gruppenspezifische Anfragen sind ausgenommen.
- Unterschiedliche Groß- und Kleinschreibung derselben Domain kann denselben Eintrag nutzen. Die Schreibweise der Anfrage bleibt in der Antwort erhalten. Gruppen und DNSSEC-Varianten bleiben getrennt. Für einfache A- und AAAA-Antworten kann Resolvia den ersten CNAME für eine spätere CNAME-Anfrage am selben Namen speichern.

### Verarbeitung und Verbindungen

- Mit `DNS_WORKERS=auto` nutzt Resolvia bei Bedarf bis zu drei zusätzliche DNS-Worker. Kerne, Arbeitsspeicher und das CPU-Limit von Docker begrenzen die Anzahl. DNSSEC-Prüfungen laufen bei verfügbaren Workern dort. Ab 24 gleichzeitigen Anfragen an Upstreams verteilt Resolvia auch UDP, TCP und DoT. Cache, Regeln und die Zusammenfassung gleicher Anfragen bleiben zentral. Auf konsoleH bleiben DNS-Worker aus. Mit `DNS_WORKERS=0` schaltest du sie aus. Bei Werten von 1 bis 8 nutzt Resolvia die verfügbaren Worker bereits bei geringer Last.
- Ein separater Worker komprimiert und verschlüsselt das Abfrageprotokoll und speichert es in SQLite. Bei 32 ausstehenden Stapeln wartet Resolvia auf das Speichern. Vor dem Lesen aus der Datenbank, dem Löschen oder dem regulären Beenden schließt es offene Schreibvorgänge ab.
- Für UDP nutzt Resolvia verbundene Sockets mehrfach, verteilt die Anfragen auf verschiedene Quellports und wechselt die Sockets regelmäßig. Pro Socket ist nur eine Anfrage gleichzeitig offen. Die Strategie **Niedrigste Latenz** passt die Wartezeit für eine zusätzliche Anfrage an die Messwerte an.

## Änderungen in 0.6.1

Der Abfrageverlauf nutzt die volle Breite der Karte. Auf schmalen Bildschirmen zeigt die Zeitachse weniger Beschriftungen.

## Änderungen in 0.6.0

Aktualisiere zuerst alle Knoten. Ältere Versionen kennen weder Gruppen noch Ersatzserver. Sie können einen Ersatzserver wie einen regulären Upstream verwenden. Behalte das Datenverzeichnis und die Schlüssel bei. Beim Update bleiben bestehende Einstellungen erhalten. Die Gruppenliste ist anfangs leer.

### Clients und Gruppen

Öffne **Clients & Gruppen** auf dem Hauptserver und wähle **Neue Gruppe**. Pro Gruppe kannst du Geräte mit DoH-Schlüssel, einzelne IP-Adressen und Netze eintragen. Gib benannte Geräte als `192.0.2.10 Tablet` an. Auch IPv6 und VPN-Netze sind möglich. Hinter einem Proxy muss Resolvia die tatsächliche Client-IP aus einer vertrauenswürdigen Proxykette kennen. Ohne diese Angabe funktionieren bei DoH nur Geräteschlüssel für die Zuordnung.

Ein gültiger Geräteschlüssel hat Vorrang. Danach gilt das längste passende Netz. Bei Gleichstand gewinnt das benannte Gerät, danach die erste Gruppe. Ein frei gewählter Name im öffentlichen DoH-Pfad bestimmt keine Gruppenzugehörigkeit. Für eine individuelle Richtlinie legst du eine Gruppe mit einem Gerät an. Bis zu 32 Gruppen sind möglich.

- Wähle aktive Blocklisten und Dienste. Für Werbung, Schadsoftware oder Jugendschutz hinterlegst du passende Quellen unter **Blocklisten**. Die Auswahl „Alle“ umfasst auch künftige Listen. Eigene Freigaben gelten vor Gruppensperren, Dienstregeln und globalen Listen. Die Regeln gelten auch für Subdomains und Aliasziele.
- SafeSearch leitet unterstützte Google-Suchdomains, Bing und YouTube auf ihre eingeschränkten DNS-Ziele um. Die Dienstsperren nutzen feste Domainlisten. Neue Domains und externe DNS-Dienste können die Wirkung einschränken.
- Der Zeitplan begrenzt die gesamte Filterung der Gruppe einschließlich globaler Regeln. Außerhalb des Zeitfensters oder während einer 15-minütigen Pause gelten weiter ihre Upstreams und DNS-Umschreibungen. Bei einer Sperre von 20:00 bis 7:00 Uhr wählst du den Starttag. Alle Knoten verwenden die hinterlegte Zeitzone.
- DNS-Umschreibungen erwarten pro Zeile einen Namen und ein Ziel, etwa `nas.example 192.0.2.20` oder `wiki.example docs.example`. Sie gelten nur für Mitglieder. Für gruppenspezifische Antworten gilt eine TTL von 60 Sekunden.
- Die Gruppentabelle zeigt Abfragen, Sperren, Cache-Treffer, Fehler und mittlere Antwortzeit je Zeitraum und Knoten oder im gesamten Cluster. Die Zähler beginnen mit der Zuordnung. Bisherige Abfragen erhalten nachträglich keine Gruppe. Einzelne Abfragen bleiben auf dem jeweiligen Server.

### Cache und Ersatzserver

Unter **DNS-Cache** sind zwei Optionen ab Werk aktiv. Beim dritten oder einem späteren Treffer erneuert Resolvia häufig genutzte Antworten ab 5 Sekunden TTL im letzten Fünftel ihrer Laufzeit, frühestens 60 Sekunden vor Ablauf. Der Client bekommt sofort die gültige Antwort. Für NXDOMAIN ohne Antwortdaten gilt die kürzere Zeit aus SOA-TTL und SOA-Minimum, höchstens 5 Minuten. Lokale Sperren und SERVFAIL landen nicht im Cache.

Die Nutzung abgelaufener Antworten (Serve Stale) ist ausgeschaltet. Wählst du eine Frist, darf Resolvia nach einem Ausfall oder SERVFAIL auf den alten Eintrag zurückgreifen. Vorher fragt es die verfügbaren Ersatzserver ab. Resolvia liefert nur positive Antworten mit 1 Sekunde TTL. Interne Zonen, DNSSEC-Prüfungen, Anfragen mit DO oder CD, signierte und negative Antworten bleiben ausgenommen. Cache und laufende Anfragen sind nach Gruppe und Filterstatus getrennt.

Unter **Upstream-Server** kannst du von höchstens vier Servern bis zu drei als Ersatz markieren. Mindestens ein regulärer Server bleibt aktiv. Ersatzserver gelten für alle Gruppen. NXDOMAIN ist eine gültige Antwort. Bei ungültigen DNSSEC-Nachweisen bleibt es bei SERVFAIL. Private Weiterleitungszonen verwenden ausschließlich ihren eigenen Server.

## Lokal starten

Aktuelles, gepatchtes Node.js 24 oder neuer und npm verwenden.

```sh
npm ci --ignore-scripts
npm run setup
npm start
```

[Dashboard öffnen](http://127.0.0.1:3000). Das Setup erzeugt einmalig ein zufälliges Passwort und einen DoH-Schlüssel in `.env`. Es überschreibt keine bestehende Datei. In **DNS testen** eine A- oder AAAA-Abfrage starten. Als erster Upstream ist Cloudflare über HTTPS voreingestellt. Unter **Upstream-Server** lässt er sich ersetzen.

Für den Grundbetrieb ohne QUIC genügt Node.js. Die Installation mit npm ergänzt [@currentspace/http3](https://github.com/currentspace/http3) mit quiche als nativem Modul oder WebAssembly. Für `npm test` werden dieses Paket, OpenSSL mit `-addext` und lokal verfügbare TCP- und UDP-Ports benötigt. Die Tests verwenden kurzlebige Testzertifikate und lokale Gegenstellen.

## Admin-Anmeldung mit Passkey

Über die feste HTTPS-Adresse aus `PUBLIC_ORIGIN` mit dem Passwort anmelden. Für die lokale Entwicklung `http://localhost:3000` verwenden. Unter **Passkeys** eine Bezeichnung eingeben, **Passkey erstellen** wählen und auf dem Gerät bestätigen. Bis zu 16 Passkeys sind pro Installation möglich. Bei mehreren Knoten jeden Admin-Host einzeln registrieren.

Ab 0.5.3 genügt eine Anmeldung per Passwort oder Passkey für alle Änderungen. Wer Zugriff auf die laufende Admin-Sitzung hat, kann auch Passkeys verwalten, Cluster ändern und Webupdates installieren. Die Sitzung endet nach acht Stunden oder beim Abmelden. An gemeinsam genutzten Geräten immer abmelden.

Ab 0.5.2 öffnet Resolvia bei einer neuen Anmeldung einmal die Passkey-Abfrage, wenn für diese Origin ein Passkey registriert ist. Die Auswahl und Benutzerprüfung erfolgen im Browser. Nach einem Abbruch oder einer bewussten Abmeldung bleiben **Mit Passkey anmelden** und das Passwort verfügbar. Die automatische Abfrage erfordert einen aktuellen Browser mit WebAuthn-JSON-Unterstützung.

**Entfernen** widerruft auch die mit diesem Passkey geöffneten Sitzungen. Bei Geräteverlust den Passkey auf jedem betroffenen Host löschen. Ein Passwortwechsel allein widerruft keine Passkeys. Die Dateien `passkeys.enc` und `passkeys.key` gemeinsam mit den übrigen lokalen Daten sichern. Der private Passkey verbleibt beim Authenticator. Bei Verlust des Zugangs zum Passkey-Speicher bleibt der Passwortzugang verfügbar. Nur im Wiederherstellungsfall bei gestopptem Dienst beide Dateien sichern und aus dem Datenverzeichnis verschieben, dann alle Passkeys neu registrieren.

Die Serverprüfung nutzt [SimpleWebAuthn](https://simplewebauthn.dev/docs/packages/server). Das Modul inklusive Lizenzhinweisen ist für signierte Updates eingebunden. Für einen reproduzierbaren Neubau im Projektordner `npm ci --ignore-scripts --prefix scripts/webauthn` und `node scripts/webauthn/build.mjs` ausführen.

## Clusterstatus und DNS-Test ab 0.4.6

Unter **Cluster** zeigt der Hauptserver die laufende Version pro Knoten an. Die Version stammt aus dem laufenden Dienst einschließlich signierter Webupdates. Die Replikate melden ihren Stand über den bereits geschützten Pfad `GET /cluster/v1/settings`. Es ist keine weitere Proxy-Freigabe erforderlich.

- **Synchron** bedeutet, dass das Replikat nach erfolgreicher Übernahme die Prüfsumme der aktuellen gemeinsamen Konfiguration bestätigt hat. Bei einer Änderung wartet der Hauptserver sofort auf eine neue Bestätigung. Der reguläre Abgleich erfolgt alle 30 Sekunden.
- **Teilweise aktiv** weist auf lokal fehlende Protokolle hin. Ein konsoleH-Knoten kann beispielsweise DoH bedienen, während die Listener für DoT oder DoQ fehlen.
- **Fehler** zeigt die betroffene Phase. Nach mehr als 90 Sekunden ohne Kontakt gilt der Stand als unbestätigt. Bei älteren Replikaten fehlt die Versionsmeldung. Für vollständige Angaben alle Knoten aktualisieren. Der Hauptserver hält die Kontaktzeiten im Arbeitsspeicher.
- **DNS testen** prüft zunächst den internen Resolver. Die Option **Auch im Browser über DoH testen** ruft zusätzlich den Pfad `/dns-query` der geöffneten Adresse per GET und POST ohne Schlüssel ab. Die Prüfung verwendet die eingegebene Domain und erscheint bei aktiver Protokollierung als Abfrage. Bei privatem DoH ist HTTP 403 ohne Schlüssel zu erwarten. Der Test prüft die Verbindung dieses Browsers. Andere Apps können eigene Serveradressen verwenden.
- **Abfrageprotokoll** und **Letzte Abfragen** zeigen zusammengehörige Werte untereinander. Auf schmalen Bildschirmen wird jede Abfrage als mehrzeiliger Eintrag dargestellt. Lange Namen und IPv6-Adressen werden umgebrochen.

## GitHub-Updates ab 0.4.4

0.2.0 enthält noch keinen Web-Updater. Für das erste Upgrade die Anwendung stoppen, .env und DATA_DIR sichern, die neuen Programmdateien einschließlich server.mjs und package-lock.json einspielen, `npm ci --ignore-scripts` und `npm start` ausführen. Die bisherige .env behalten. Bei Docker das Image im Compose-Projekt wechseln und `docker compose pull` sowie `docker compose up -d --wait` ausführen. Beispiele stehen unter [vServer](deploy/vserver/README.md) und [Pangolin](deploy/vserver/PANGOLIN.md).

* Resolvia prüft fünf Sekunden nach dem Start und danach alle sechs Stunden den signierten Versionshinweis auf [GitHub](https://github.com/robotsox/Resolvia/tree/updates). Für diese Prüfung muss der Server `raw.githubusercontent.com` über HTTPS erreichen. Eine Anmeldung ist nicht erforderlich.
* Bei einem neuen Stand lädt die Node.js-Anwendung das Paket im Hintergrund in den Arbeitsspeicher. Sie prüft SHA-256, Ed25519-Signatur, Basisinstallation, Pfade und Versionsnummer. Danach erscheint ein Hinweis im Adminportal. Ab 0.5.15 fragt Resolvia den signierten Versionshinweis bei jeder Prüfung mit einer neuen URL ab. Beim Öffnen der Update-Seite auf Node.js und konsoleH wird der Stand automatisch neu geprüft, wenn die letzte Prüfung länger als eine Minute zurückliegt. **Updates → Jetzt prüfen** startet den Abruf jederzeit manuell. Die Seite zeigt Version und Zeitpunkt der letzten Prüfung an. In der angemeldeten Sitzung **Update installieren** wählen. Das Paket wird erneut geprüft und unter `.resolvia-updates` abgelegt. Das Adminportal nimmt keine Uploads mehr an. Docker zeigt die verfügbare Version und den passenden Image-Tag.
* **Einmalig von 0.4.3 ohne Datei-Upload wechseln**. Bei einer kompatiblen Node.js-Installation in der bisherigen `.env` die Zeile `UPDATE_URL=https://raw.githubusercontent.com/robotsox/Resolvia/updates/Resolvia-0.4.4.resolvia` setzen, den Dienst neu starten und in der bisherigen Oberfläche **Updates → Update prüfen** ohne Dateiauswahl verwenden. Nach erfolgreicher Installation kann diese Zeile entfallen. Alternativ die vollständigen Programmdateien ersetzen und die vorhandenen Daten beibehalten.
* Beim normalen Start über server.mjs überwacht ein Elternprozess den Neustart. Meldet sich die neue Version innerhalb von 60 Sekunden nicht startbereit, wird die bisherige Version gestartet. Dies schützt vor Startfehlern, spätere Laufzeitfehler und Datenänderungen werden nicht rückgängig gemacht. Daten vorher sichern. Cluster-Knoten einzeln aktualisieren. Docker blockiert Web-Updates serverseitig.
* **konsoleH** benötigt beim Wechsel von 0.4.4 auf 0.4.5 noch einmal einen Neustart im Hosting-Panel. Ab einer laufenden 0.4.5 startet Resolvia die Anwendung nach einem bestätigten Webupdate im selben Node.js-Prozess neu. Der HTTP-Anschluss bleibt erhalten, während des Wechsels kann kurz HTTP 503 auftreten. Die Anmeldung endet. Bei einem abgefangenen Startfehler lädt Resolvia den letzten Stand. Änderungen der Umgebung oder der Basisinstallation sowie ein Prozessabbruch erfordern weiterhin einen Neustart über konsoleH.
* Das Adminportal lädt Skripte, Stylesheets und Logo mit der aktiven Versionsnummer. Offene Sitzungen erkennen einen Wechsel an der nächsten API-Antwort und laden die Oberfläche neu. Nach dem ersten Umstieg einen bereits geöffneten Tab einmal neu laden. Unter **Aufbewahrung** findest du alle vier Fristen und die Seitengröße direkt im Menü.
* Zum Veröffentlichen als Maintainer nach Versionswechsel und Tests auf dem Signierrechner `npm run release` ausführen. Das Skript verwendet den privaten Ed25519-Schlüssel unter `~/.config/resolvia/release.key` und prüft das Ergebnis gegen den eingebauten öffentlichen Schlüssel. Nur `latest.json` und das zugehörige `Resolvia-X.Y.Z.resolvia` im Zweig `updates` veröffentlichen. Ältere Pakete für bestehende Links beibehalten. Den privaten Schlüssel separat sichern, niemals auf Zielserver oder in Images kopieren. Für eine eigene unabhängige Distribution erzeugt `node scripts/release-key.mjs` einen neuen Schlüssel, falls noch keiner existiert. Vor dem Verteilen der Basisversion den dazugehörigen öffentlichen Schlüssel in src/release.mjs und src/github-updates.mjs einsetzen und die GitHub-Quelle anpassen. Änderungen am Starter, Signaturschlüssel, Updateformat oder an Abhängigkeiten erfordern eine neue Basisinstallation.

## Geschützte Cluster-Einrichtung

1. Jedem Server eine feste, eigene HTTPS-Adresse als PUBLIC_ORIGIN geben. Beispielwerte sind `https://dns-1.tl-systems.eu` und `https://dns-2.tl-systems.eu`. Jeder Server hat eine eigene .env mit eigenem Passwort und DOH_TOKEN. CLUSTER_TOKEN und CLUSTER_PRIMARY für die Web-Einrichtung leer lassen. Bereits über diese Variablen konfigurierte Cluster laufen weiter und werden über die Umgebung verwaltet.
2. Auf dem ersten Server unter **Cluster → Cluster erstellen** den Knotennamen und die gemeinsame DoH-Adresse wie `https://dns.tl-systems.eu` eintragen. Die DNS-Einträge und Zertifikate für die Namen separat bereitstellen.
3. **Replikat einladen** mit einem eindeutigen Namen wählen. Ein Einmalcode gilt zehn Minuten bis zur Verwendung oder zum Neustart des Hauptservers. Der Code wird nur bei der Ausstellung angezeigt. Eine neue Einladung für denselben Namen ersetzt die vorige. Nur an den vorgesehenen Administrator übertragen.
4. Auf dem zweiten Server unter **Cluster beitreten** den eingeladenen Namen, die feste HTTPS-Adresse des Hauptservers und den Code eintragen. Die Übernahme auf dem zweiten Server bestätigen. Die lokale Konfiguration bleibt auf der Festplatte. Eine lokale Failover-Konfiguration vor dem Beitritt sichern und über DNS-Failover löschen. Standardmäßig sind nur öffentliche Ziele zugelassen. Bei einem internen Hauptserver CLUSTER_PRIVATE=1 bewusst auf dem Replikat setzen.
5. Ab 0.4.5 den Zugriff in **Geräte verbinden** am Hauptserver prüfen, bevor die neuen Versionen miteinander synchronisieren. Öffentliche Freigaben gelten auf jedem dafür eingerichteten Replikat. Wenn der Hauptserver ein Protokoll ausgeschaltet hat, schaltet auch das Replikat es aus. Die Betreiber richten Ports, TLS-Zertifikate, erlaubte Clientnetze und Firewall je Host ein. Fehlende Anschlüsse bleiben aus. Ein Replikat zeigt die Geräte und Zugriffsmodi schreibgeschützt an. Beim Austritt gelten wieder die lokalen Einstellungen.
6. Im klassischen Cluster synchronisiert der Hauptserver die gemeinsame DoH-Adresse, alle DNS-Einstellungen, Listeninhalte und Abrufintervalle, Cache-Limit, Protokollierung, Aufbewahrungszeiten, Seitengröße und die Failover-Konfiguration einschließlich der Zieladressen. Der Hetzner-Token, private Schlüssel, lokale Admin-Zugänge und Sitzungen bleiben auf ihrem jeweiligen Host. Das integrierte Failover setzt ab 0.5.0 eine aktive Masterwahl voraus.
7. Die erste Übernahme wird vor dem Rollenwechsel geprüft. Der Hauptserver verteilt alle 30 Sekunden abgefragte Einstellungen einschließlich der Prüfwerte für Gerätezugänge sowie einen gesonderten Schlüssel für signierte DoH-Prüfungen. DoH-Adressen auf dem Hauptserver erzeugen. Das Admin-Passwort und der DoH-Hauptschlüssel bleiben lokal. Bei einem Ausfall verwendet das Replikat den letzten gültigen Stand. **Widerrufen** sperrt weitere Synchronisierung. Bereits kopierte Daten bleiben auf dem Replikat. Einen ausgeschiedenen Knoten auch aus Failover und DNS entfernen und separat außer Betrieb nehmen. Wurde ein Code verbraucht und die erste Übernahme scheitert, den Zugang widerrufen und einen neuen Code erzeugen.
6. Pro Server DATA_DIR und die zugehörigen Schlüssel sichern. Die Mitgliedschaft liegt verschlüsselt in cluster.enc. Standardmäßig liegt cluster.key daneben. Für getrennte Schlüsselablage vor der ersten Einrichtung CLUSTER_STORAGE_SECRET auf 64 zufällige Hex-Zeichen setzen und separat sichern. Der letzte Datenstand in replica.json unterliegt dem Dateischutz des Servers.

### Klassischen Cluster löschen oder verlassen

1. Die Replikate und danach den Hauptserver auf 0.4.2 oder neuer aktualisieren. Gemeinsame DNS-Einträge, DOH_ORIGIN und Failover vorher prüfen. Die Clusterlöschung ändert weder DNS-Einträge noch die Failover-Konfiguration. Eine laufende Automatik bleibt aktiv und kann weiterhin Einträge ändern.
2. Am Hauptserver unter **Cluster → Cluster löschen** den Namen des Hauptservers eingeben, die Auflösung bestätigen. Der Hauptserver arbeitet mit seinen Einstellungen als Einzelserver weiter. Einladungen und Replikatzugänge erlöschen sofort. Ein neuer Cluster ist direkt möglich.
3. Replikate wechseln beim nächsten erfolgreichen Abgleich, regulär alle 30 Sekunden, zu ihren lokalen Einstellungen und Gerätezugängen von vor dem Beitritt. Ohne frühere lokale Einstellungen gelten die Standardwerte. Der Knoten entfernt die synchronisierte Kopie, leert den DNS-Cache und löscht das lokale Abfrageprotokoll. Lokale Passkeys und Protokollfreigaben bleiben erhalten. Bei einem normalen Verbindungsfehler bleibt der letzte gültige Stand erhalten. Den Wechsel auf jedem Knoten prüfen.
4. Zum Trennen eines einzelnen Replikats dort **Cluster → Cluster verlassen** wählen. Das funktioniert auch ohne erreichbaren Hauptserver. Bleibt die Bestätigung des Hauptservers aus, dort den bisherigen Zugang manuell widerrufen. In Pangolin dafür den genauen Pfad `POST /cluster/v1/leave` wie in [der Proxy-Anleitung](deploy/vserver/PANGOLIN.md) freigeben.

Damit auch später zurückkehrende Knoten die Auflösung erkennen, speichert der Hauptserver in `cluster-retired.enc` verschlüsselte Prüfwerte der letzten Auflösung mit registrierten Replikaten. Sie gewähren keinen Zugriff auf Einstellungen oder Statistiken. Bei älteren, bereits widerrufenen oder dauerhaft getrennten Knoten den Austritt lokal vornehmen. Bei Clustern mit Umgebungsvariablen stattdessen CLUSTER_TOKEN und CLUSTER_PRIMARY auf allen betroffenen Hosts entfernen und die Prozesse neu starten.

## Dashboard im Cluster

Ab 0.5.2 öffnet das Dashboard standardmäßig **Gesamter Cluster**. Unter **Dashboard → Statistiken für** lässt sich während der Sitzung ein einzelner Knoten wählen. Standalone-Installationen zeigen den lokalen Host.

**Top zugelassene Domains** zählt erfolgreiche DNS-Antworten (NOERROR) ab 0.5.2, einschließlich Cache-Treffern und Umschreibungen. **Top blockierte Domains** zählt von Resolvia gesperrte Anfragen, auch aus älteren Zeitfenstern mit gespeicherten Sperrzählern. Fehler und reguläres NXDOMAIN gehören zu keiner Gruppe. Beim Klick auf eine Domain zeigt die Detailansicht die zugehörigen Clients mit demselben Filter. Die Ranglisten folgen der Domain-Aufbewahrung.

Replikate senden über den mit ihrem Cluster-Schlüssel geschützten Pfad `POST /cluster/v1/stats` alle 20 Sekunden einen Bericht. Knoten mit fehlendem oder über 90 Sekunden altem Bericht werden ausgewiesen und aus den Summen ausgenommen. Die Clusteransicht auf Replikaten benötigt den Hauptserver. Alle Uhren synchronisieren. Die Durchschnittszeit wird über alle ausgewählten Abfragen berechnet.

Mitglieder können zusammengefasste Zeitreihen, Cache-Zähler, Upstream-Messungen und bei aktivierter Protokollierung häufige Domains und Clients einschließlich Namen oder IPs abrufen. Nur vertrauenswürdige Hosts aufnehmen. Die Protokolldatenbanken und Cache-Inhalte bleiben lokal. Ab 0.8.6 können Mitglieder einzelne Protokollseiten anfordern. Für die Clusteransicht fließen pro Host und Kategorie bis zu 500 Ranglisteneinträge ein. Bei mehr Einträgen sind die Top-5-Näherungswerte im Dashboard gekennzeichnet. Bei deaktivierter Protokollierung entfallen die Ranglisten nach dem nächsten Abgleich.

**Alle ansehen** öffnet die durchsuchbare Rangliste für Clients, Domains oder Upstreams. Ein Klick auf einen Client öffnet die abgefragten Domains. Bei einer Domain zeigt Resolvia die zugehörigen Clients. Über **Zurück** bleiben Suchtext, Sortierung und Seite erhalten. Die Diagramme zeigen bei Mausbewegung oder Antippen ihre Werte mit Legende. Mit Tab und Pfeiltasten lassen sich Messpunkte per Tastatur auswählen. Ab 0.4.8 enthalten die Berichte auch aggregierte Sperren, Cache-Treffer, Fehler, Antwortzeiten und die letzte Aktivität pro Ranglisteneintrag. Pro Kategorie stehen bis zu 500 Einträge aus höchstens 24 Stunden zur Verfügung. Kürzere Aufbewahrungszeiten gelten weiterhin. Bei älteren Berichten oder gemischten Versionen können Detailwerte fehlen. Der Aufruf zeigt eine Momentaufnahme. Zum Aktualisieren die Ansicht erneut öffnen.

## DNS-Zonen und LAN-Namen ab 0.5.3

Die Zonenliste startet leer. Alle Adressen hier sind Beispiele. Für **DNS-Zonen → Neue Zone** muss ein eigener DNS-Server die betreffenden Daten kennen. Die Funktion fragt weder einen automatisch ermittelten LAN-Resolver noch öffentliche Ersatzserver nach den Namen deiner Geräte.

1. Zuerst alle Clusterknoten aktualisieren. Auf jedem Knoten mit Zugriff auf das LAN ausdrücklich `ALLOW_PRIVATE_UPSTREAMS=1` in der Serverumgebung setzen. Dies erlaubt auch private Ziele für die normalen Upstreams. Bei bestehenden Compose-Dateien unter `services.resolvia.environment` die Zeile `ALLOW_PRIVATE_UPSTREAMS: "${ALLOW_PRIVATE_UPSTREAMS:-0}"` ergänzen, den Wert in der .env setzen und den Container neu erstellen. Die Zonen selbst werden synchronisiert. Die Freigabe und Netzverbindung sind pro Knoten lokal.
2. Am Master zum Beispiel `192.168.50.0/24` oder `50.168.192.in-addr.arpa` eintragen. IPv6 akzeptiert beispielsweise `fd12:3456::/32` oder `6.5.4.3.2.1.d.f.ip6.arpa`. Präfixlängen müssen bei IPv4 durch 8 und bei IPv6 durch 4 teilbar sein. Für normale interne Namen eine separate Zone wie `lan.example` anlegen.
3. Die private IP des zuständigen DNS-Servers, beispielsweise `192.168.50.1`, und UDP oder TCP mit dem passenden Port eintragen. Bei UDP wechselt Resolvia für abgeschnittene Antworten auf TCP. Keine Weiterleitungsschleife zurück zu Resolvia konfigurieren.
4. Über **DNS testen** mit Typ **PTR** und der IP eines bekannten Geräts prüfen. Sichtbare private IPs in Top Clients und im Abfrageprotokoll erhalten beim nächsten Abruf den ermittelten Namen. Die Abfragen laufen im Hintergrund mit bis zu acht parallelen Anfragen. Ein positiver Name bleibt bis zur TTL, höchstens fünf Minuten, im Speicher. Bei Fehlern bleibt für 30 Sekunden die IP sichtbar. Die ursprüngliche IP bleibt Statistikschlüssel. Manuelle Anzeigenamen und exakte lokale Adressregeln gehen vor. Frei gewählte öffentliche DoH-Gerätenamen lösen keine Abfrage aus.

Direkte Zonenanfragen erfordern eine private Quell-IP. Bei DoH hinter einem Proxy dafür die vertrauenswürdige Proxykette über `DOH_CLIENT_IP` konfigurieren. Sperrregeln und passende lokale Umschreibungen haben Priorität. Bei mehreren passenden Zonen entscheidet der längste Namenssuffix. Eine pausierte Zone verweigert Anfragen, ein unerreichbares oder lokal gesperrtes Ziel liefert SERVFAIL. Nach dem Löschen gelten wieder die verbleibenden Regeln. Private PTR-Abfragen ohne passende Zone bleiben lokal.

## Leistung selbst messen

`node scripts/benchmark.mjs` vergleicht Cache, Sperrregeln, lokale Antworten und Weiterleitungen mit einer simulierten Gegenstelle. Mit `--disk` wird auch das verschlüsselte SQLite-Protokoll in einem temporären Verzeichnis geschrieben. Ausgegeben wird der Median aus sieben Durchläufen nach dem Aufwärmen. `node scripts/benchmark-stream.mjs` misst separat echte TCP- und DoT-Verbindungen über Loopback mit einem temporären Zertifikat. Diese Werte zeigen den lokalen Aufwand. Die Latenz am Endgerät hängt zusätzlich von Netz, Protokoll und Upstream ab.

### Clientnetze, Rückwärtsauflösung und Sperrgründe ab 0.5.2

- **Private Netze** umfasst 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, fc00::/7 sowie IPv4- und IPv6-Loopback. **Benutzerdefiniert** erlaubt bis zu 64 einzelne IPs oder CIDR-Netze pro Regel. Mehrere Einträge durch Zeilenumbruch oder Komma trennen. /0 ist gesperrt. **Alle Clients** umfasst auch öffentliche und unbekannte Quellen.
- Entscheidend ist die sichtbare Quelladresse. Hinter NAT oder einem vorgeschalteten DNS-Forwarder kann sie für mehrere Geräte gleich sein. UDP, TCP, DoT und DoQ verwenden die Transportadresse. Die Netzregeln gelten zusätzlich zu den lokal konfigurierten Zugriffsmodi. In **DNS testen** kann der interne Test eine Client-IP simulieren. Leer entspricht 127.0.0.1. Die zusätzliche DoH-Prüfung aus dem Browser nutzt die tatsächliche Verbindung.
- Ohne vertrauenswürdige Client-IP gelten für DoH und DoH3 die Regeln für **Alle Clients** und die Freigaben per Geräteschlüssel oder öffentlichem DoH-Pfad. Ohne Reverse-Proxy bei erhaltener Quelladresse lokal `DOH_CLIENT_IP=direct` setzen. Hinter einem Proxy ausschließlich [vertrauenswürdige Proxy-IPs eintragen](deploy/vserver/PANGOLIN.md#clientnetze-für-doh). Eine frei gewählte Gerätebezeichnung oder ein Token erteilt keine Netzfreigabe. Proxy-Einstellungen sind pro Knoten lokal.
- Eine nicht passende Regel wird übersprungen. Ohne sichtbare Regel greifen der reguläre Cache und die Upstreams. Die privaten Antworten der Umschreibungen landen nie im gemeinsamen Cache. Eigene öffentliche DNS-Einträge oder private Antworten aus anderen Upstreams werden dadurch nicht unterdrückt. Die Freigaben gelten bei jedem lokalen CNAME-Schritt.
- Aktive A- und AAAA-Regeln für private Ziele erzeugen lokale PTR-Antworten mit derselben Freigabe und TTL. Platzhalter und Aliase erzeugen keine PTR-Einträge. Bei mehreren passenden Namen gilt der erste. Ohne lokale Regel und ohne Weiterleitungszone endet eine private PTR-Abfrage lokal mit NXDOMAIN. Beispiel für 10.42.42.20 ist `20.42.42.10.in-addr.arpa`. IPv6 nutzt `ip6.arpa`.
- Die Statistik verwendet den aktuellen Namen zur privaten IP. Unter **Geräte verbinden → LAN-Anzeigenamen** lässt sich pro Zeile eine Zuordnung wie `10.42.42.20 NAS im Büro` eintragen. Sie hat Vorrang und ändert keine DNS-Antwort. Die ursprüngliche IP bleibt der Schlüssel für ältere Abfragen, auch nach einer DHCP-Neuvergabe. Weitere Namen werden nur über ausdrücklich eingerichtete DNS-Zonen ermittelt. Anzeigenamen und Regelnetze werden mit den DNS-Einstellungen synchronisiert.
- Sperren bleiben NXDOMAIN. Bei EDNS(0) übermittelt Resolvia zusätzlich [Extended DNS Errors](https://www.rfc-editor.org/rfc/rfc8914.html) mit Code 15 (Blocked). Ohne erreichbaren Upstream meldet es SERVFAIL mit Code 22, bei sonstigen lokalen Auflösungsfehlern Code 0. Listennamen bleiben im Adminportal. Die Anzeige hängt vom Endgerät ab. Es erfolgt keine HTTPS-Umleitung.

### DNS-Umschreibungen ab 0.5.1

Unter **DNS-Umschreibungen → Neue Regel** den Namen, Typ, Ziel und die TTL in Sekunden eintragen. Änderungen speichern. Über **Bearbeiten** kann eine Regel auch pausiert werden. Im Cluster zuerst alle Knoten aktualisieren und die Regeln anschließend am Master anlegen. Ab 0.5.2 gilt für neue Regeln und bisherige Regeln ohne Netzauswahl die Einstellung **Private Netze**. Bisher öffentlich gewünschte Umschreibungen auf **Alle Clients** umstellen. Ältere Nodes können vor dem Upgrade noch den alten Stand ausliefern.

| Domain | Typ | Ziel | TTL |
| --- | --- | --- | --- |
| `nas.home.arpa` | A | `10.42.42.20` | 300 |
| `nas.home.arpa` | AAAA | `fdcc:ad94:bacf:61a3::20` | 300 |
| `files.home.arpa` | CNAME | `nas.home.arpa` | 300 |
| `*.lab.home.arpa` | A | `10.42.42.40` | 60 |

- Die Filterprüfung erfolgt zuerst. Bei einer Sperre die Ausnahme unter **Blocklisten** prüfen. Danach gilt der exakte Name vor dem längsten passenden Wildcard-Suffix. Ein Platzhalter erfasst auch tiefere Subdomains, der Basisname bleibt unberührt.
- Pro Name und Adresstyp sind bis zu 16 Ziele mit einheitlicher TTL möglich. Bei einem lokalen Adressnamen ohne Eintrag für den abgefragten Typ antwortet Resolvia mit NOERROR und leerem Antwortbereich. So bleibt der Name lokal.
- Ein aktiver CNAME steht alleine. Bei A und AAAA verfolgt Resolvia das Ziel lokal oder über den regulären Resolver. Die Filter gelten auch für Aliasziele. Für andere Typen wird der CNAME selbst geliefert. Schleifen und lokale Ketten über 12 Aliase werden abgelehnt.
- Die TTL reicht von 0 bis 86400 Sekunden. Clients können alte Antworten bis zum Ablauf ihrer TTL verwenden. Mit **DNS testen** direkt am Knoten prüfen. Das Abfrageprotokoll bietet den Filter **Umgeschrieben**. Die Regeln ändern keine Einträge bei Hetzner.

**Blockiergründe** stehen unter der Domain im Abfrageprotokoll und in den letzten Abfragen auf dem Dashboard. Auch **DNS testen** zeigt die Namen aller aktiven Listen, die den geprüften Namen oder eine übergeordnete Domain sperren. Manuelle Sperrregeln werden gesondert ausgewiesen. Löst ein DNS-Alias die Sperre aus, erscheint der erste gesperrte Alias mit seinen Treffern. Im Protokoll kannst du nach Listennamen und Alias suchen. Der gespeicherte Grund bleibt nach Änderungen an den Listen erhalten. Für ältere Abfragen ohne diese Angaben wird kein Grund nachträglich ermittelt.

**Verknüpfungen ab 0.4.9** beruhen auf noch gespeicherten Einzelabfragen. Dashboard und Cluster zeigen den gewählten Zeitraum, das lokale Abfrageprotokoll den verfügbaren Zeitraum und die Tagesranglisten den gewählten UTC-Tag. Die kürzeste Frist für Clients, Domains und Abfragen begrenzt die Daten. Gleichnamige öffentliche DoH-Namen und registrierte Geräte bleiben getrennt. Lokal sind bis zu 20.000 Zuordnungen sichtbar, in der Clusteransicht bis zu 500 je Knoten und insgesamt. Für vollständige Ergebnisse alle Knoten aktualisieren.

Für eine Clusterabfrage sendet der Hauptserver den ausgewählten Namen an die beteiligten Knoten. Diese liefern gruppierte Zähler, aufsummierte Antwortzeit und letzten Zeitpunkt zurück. Damit können angemeldete Administratoren auf vertrauenswürdigen Clusterknoten erkennen, welche Namen und Domains zusammengehören. Die erste Auswertung wartet bis zu 25 Sekunden auf Berichte. Für Folgeabfragen prüfen die beteiligten Replikate 30 Sekunden lang alle zwei Sekunden, ob weitere Abfragen vorliegen. Fehlende Berichte werden angezeigt.

Ab 0.5.4 gilt die Zeitauswahl oben rechts für das gesamte Dashboard. Die letzten 1, 6 oder 24 Stunden umfassen das laufende und die vorangegangenen 15-Minuten-Intervalle. Kurze Aufbewahrungsfristen können die verfügbare Historie verkürzen. Ältere Clusterknoten ohne passende Kurzberichte werden als fehlend angezeigt. Die aktuelle Cache-Belegung und der Failover-Status bleiben Live-Werte.

Ab 0.5.5 stehen zusätzlich **Letzte 7 Tage**, **Letzte 30 Tage** und **Benutzerdefiniert** bereit. Anfang und Ende sind lokale Kalendertage einschließlich des Endtags. Heute endet im laufenden Viertelstundenblock. Die Auswahl reicht bis zu 90 Tage zurück. Unter **Aufbewahrung** die gewünschten Fristen für Zähler, Clients, Domains und Einzelabfragen prüfen. Nur noch gespeicherte Daten werden ausgewertet. Für die neuen Ansichten alle Clusterknoten auf mindestens 0.5.5 bringen.

Die neuen Ansichten aktualisieren sich einmal pro Minute. Je nach Länge des Zeitraums fasst Resolvia die gespeicherten Viertelstunden zu Stunden, Sechsstundenblöcken oder UTC-Tagen zusammen. Randintervalle zählen nur anteilig nach enthaltenen Viertelstunden. Top-Listen verwenden höchstens 100.000 verschiedene Einträge je Kategorie und Knoten, anschließend bis zu 500 Ergebnisse je Rangliste. Die Einzelabfragen bleiben auf ihrem jeweiligen Knoten.

Die Kachel **Ø Antwortzeit** öffnet ein Liniendiagramm für den gewählten Knoten oder Cluster und Zeitraum. Jeder Punkt zeigt den Mittelwert des jeweiligen Intervalls einschließlich der Cache-Treffer. Intervalle ohne Anfragen bleiben leer. Der Gesamtmittelwert gewichtet jede Anfrage gleich.

Im **Abfrageverlauf** sind Cache-Treffer grün dargestellt und in der blauen Gesamtzahl enthalten. Die Detailansicht zeigt die ausgewählten Intervalle. Die Cache-Trefferquote bezieht sich auf cachefähige Anfragen.

**Upstream-Antwortzeiten** vergleicht bis zu 50 erfolgreiche Messungen je Knoten und Upstream im gewählten Zeitraum, einschließlich der Serverprüfungen. Der Median ist der mittlere Wert der sortierten Zeiten. Beim P95 liegen mindestens 95 % der Antwortzeiten auf oder unter diesem Wert. Ein Strich kennzeichnet fehlende Werte. Die Tabelle unter **Details** lässt sich durchsuchen und sortieren.

Im Verlauf teilen sich alle Knoten die Zeitachse und die Skala in Millisekunden. Mit der Maus, per Touch oder mit den Pfeiltasten am Schieberegler wählst du den Zeitpunkt. Pro Knoten siehst du die letzte erfolgreiche Messung bis dahin mit ihrer tatsächlichen Uhrzeit. Mit **Zurück zum Vergleich** gelangst du zur Übersicht.

Resolvia gruppiert die Messungen nach Server, Port und Protokoll. Bei mehreren DoH-Profilen mit demselben Host, Port und Protokoll unterscheidet die Anzeige die Profile anhand der Konfigurationsreihenfolge. Pfade und URL-Parameter werden im Statistikbericht ausgelassen.

## Statistiken speichern und löschen

Ab 0.4.3 speichert jeder Server die eigenen Statistikdaten verschlüsselt in `DATA_DIR/statistics/`. Bei Docker das bestehende Volume an `/app/data` einschließlich des Schlüssels `statistics/statistics.key` behalten und gemeinsam sichern. Wer Schlüssel und Daten lesen kann, kann die Statistiken entschlüsseln. Der erste Wechsel von 0.4.2 übernimmt keine früheren RAM-Zähler.

Unter **Aufbewahrung** und im **Abfrageprotokoll** stehen ab 0.4.7 Auswahllisten für die vier Fristen bereit. Die Vorschau zeigt sofort, wie lange einzelne Abfragen gespeichert bleiben. Die Änderungen werden erst beim Speichern wirksam. Abweichende bisherige Werte bleiben bis zur Änderung in der Auswahl erhalten. Für Zähler und Upstreams, Clients und IP-Adressen, Domains und einzelne Abfragen gelten jeweils 1 bis 2160 ganze Stunden (90 Tage), standardmäßig 24 Stunden. Einzelabfragen enthalten Client und Domain und laufen daher spätestens mit der jeweils kürzeren dieser beiden Fristen ab. Registrierte Geräte und deren Zugangsschlüssel bleiben von der Löschung der Ranglisten unberührt.

Bei aktivierter Protokollierung speichert Resolvia ab 0.4.4 vollständige Abfrageeinträge lokal. Der Inhalt wird komprimiert und verschlüsselt in `statistics/queries.sqlite` gespeichert. Die Indizes enthalten Zeiten, laufende Nummern und schlüsselabhängige Prüfwerte für die Zuordnung von Clients und Domains. Gleichnamige öffentliche Pfade und Geräte haben unterschiedliche Prüfwerte. Den Ordner samt `queries.key` bei gestopptem Dienst sichern. Die Datenbank benötigt einen beschreibbaren lokalen Datenträger und Node.js 24 mit dem eingebauten SQLite-Modul. Die Einträge werden spätestens jede Sekunde, nach bis zu 128 Abfragen und beim regulären Stoppen geschrieben. Bei hartem Abbruch können noch nicht geschriebene Einträge fehlen. Je nach Verkehr und Frist ausreichend freien Speicher einplanen.

**Abfragen pro Seite** bestimmt die Anzahl angezeigter Einträge (1 bis 1000, Standard 250). Das Limit beeinflusst die Speicherung nicht. Ältere Einträge sind mit **Weiter** erreichbar. Die Suche findet Domains und Clients, der Statusfilter grenzt die Ergebnisse ein. Bei großen Datenmengen durchsucht jede Seite bis zu etwa 25.000 Einträge. Die Protokolle bleiben auf dem jeweiligen Server, nur Einstellungen und zusammengefasste Statistiken werden ausgetauscht.

Auf dem Hauptserver speichern. Die Replikate wenden die Fristen beim Abgleich an. Ältere Daten entfallen beim Verkürzen sofort, beim regulären Ablauf für Statistiken in Viertelstundenblöcken und für Einzelabfragen bei der nächsten Bereinigung (alle 30 Sekunden). Eine spätere Verlängerung holt gelöschte Werte nicht zurück. Bei deaktivierter Protokollierung bleiben die anonymen Zähler aktiv. **Leeren** entfernt die lokalen Einzelabfragen und alle gespeicherten Ranglisten dieses Knotens.

Das Dashboard zeigt den Verlauf und die UTC-Tagesübersicht im ausgewählten Zeitraum für den gewählten Host oder das Cluster. Die vollständige lokale Tageshistorie steht im Abfrageprotokoll. Unter **Abfrageprotokoll → Ranglisten dieses Servers** einen UTC-Tag für ältere Top-Clients, Upstreams und Domains wählen. Die Dateien werden alle 30 Sekunden und beim regulären Beenden aktualisiert. Nach einem harten Abbruch können die letzten 30 Sekunden fehlen. Der Erreichbarkeitsstatus der Upstreams bleibt im RAM.

## Cache, Upstreams und Messungen

**DNS-Cache** zeigt die gültigen Antworten dieses Knotens. Die Suche prüft den exakten Namen einschließlich aller Fragetypen und löst keine externe DNS-Anfrage aus. Angezeigt werden IPs, Aliase, Quelle, Restlaufzeit und Treffer. Entfernen löscht alle Varianten dieses Namens. Andere Subdomains bleiben unberührt. Die angezeigte Datenmenge zählt die DNS-Pakete ohne Verwaltungsdaten. Auch bei deaktivierten Protokollen sind gültige Cache-Einträge für angemeldete Administratoren sichtbar.

**Cache bei Updates** bleibt im bisherigen Datenverzeichnis oder Docker-Volume erhalten. Resolvia sichert Änderungen alle 30 Sekunden und beim regulären Beenden. Nach einem harten Abbruch können die letzten Änderungen fehlen. Beim Start prüft Resolvia DNS-Antworten, Regeln, Upstreams und Restlaufzeit. Die Ausfallzeit wird von der TTL abgezogen. Die lokale Uhr muss stimmen. Der Cache enthält Domains und Antworten auch bei ausgeschaltetem Abfrageprotokoll. Schütze das Datenverzeichnis samt Schlüsseln.

Die Größe wird in Einträgen festgelegt. Standard sind 2.048, möglich sind 0 bis 65.536. Null deaktiviert den Cache. Bis zu 75 % der Plätze sind für mehrfach genutzte positive Antworten geschützt. Seltener genutzte Einträge entfallen zuerst. Der Hauptserver synchronisiert die Obergrenze und die Upstream-Konfiguration. Replikate prüfen bei der Synchronisierung die gespeicherten Namen und Aliase gegen die aktuellen Regeln. Ein Wechsel der Upstream-Liste verwirft die bisherigen Antworten. DNS-Antworten und manuelle Löschungen bleiben lokal.

**Upstream-Server** bietet bis zu vier Einträge. Pro Zeile Protokoll und Anbieter auswählen oder eine eigene Adresse eintragen. Die letzte Dauer umfasst auch den nötigen Verbindungsaufbau. **Zeiten messen** sendet an alle gespeicherten Server parallel eine A-Abfrage für example.org. Der lokale Cache und die Abfragestatistiken bleiben unberührt. Der Test beeinflusst die Erreichbarkeitsbewertung.

### DoH-Transport und DNSSEC ab 0.5.7

**DoH · HTTPS** handelt HTTP/2 oder HTTP/1.1 per TLS aus. Kündigt der Server HTTP/3 über Alt-Svc auf demselben Host und Port an, versucht Resolvia QUIC für weitere DNS-Anfragen. **DoH · HTTP/3** versucht direkt QUIC. Nach einem Fehler oder spätestens nach 200 ms startet die TLS-Alternative am selben Ziel. Die erste erfolgreiche HTTP-Antwort gewinnt. Bei einem QUIC-Fehler pausiert dieser Transport für eine Minute. HTTP/3 benötigt das optionale native Modul und ausgehendes UDP. TCP/TLS bleibt als Rückfallweg verfügbar. DoQ bleibt ein eigenes Protokoll. Die Anzeige unter **Upstream-Server** und im Dashboard nennt den tatsächlich verwendeten HTTP-Transport der jeweiligen Messung. Zwischen zwei Messungen kann er wechseln.

1. Zunächst alle Clusterknoten auf mindestens 0.5.8 aktualisieren. Unter **Upstream-Server** die gewünschten Server wählen. Beim Öffnen und bei Änderungen prüft jeder Knoten jeden Eintrag mit example.org (A), DNSKEY und DS. Eigene Adressen werden beim Verlassen des Felds getestet. Der Test verändert weder die DNS-Statistik noch die Pausierung. **Zeiten messen** wiederholt ihn zusätzlich zur normalen Latenzmessung.
2. **DNSSEC möglich** bedeutet, dass Resolvia die Antwort lokal bis zur Wurzel validieren konnte. Der Test prüft die Eignung für lokale Validierung. Er trifft keine Aussage darüber, ob der Anbieter selbst validiert. Bei **fehlgeschlagen** oder **unbestimmt** ist die Aktivierung gesperrt. Erreichbarkeit, Uhrzeit und eventuell filternde Upstreams prüfen.
3. **DNSSEC lokal validieren** einschalten und speichern. Der Hauptserver fordert für jeden Upstream eine erneute Bestätigung aller Knoten an. Bei einer fehlgeschlagenen Prüfung, einem fehlenden Bericht oder einer älteren Knotenversion bleibt die bisherige Konfiguration erhalten. Im Cluster wird die Einstellung repliziert, die Erreichbarkeit kann je Knoten abweichen. Bei späteren Fehlern bleibt die Prüfung aktiv. Standardmäßig ist sie ausgeschaltet.

**DNSSEC aktiv** erscheint nach erfolgreicher Prüfung, sobald der Knoten die lokale Validierung für den gespeicherten Server eingeschaltet hat. Während der Synchronisierung können sich die Tags der Knoten unterscheiden. In den Antwortzeiten und den Details von **Top Upstreams** steht der DNSSEC-Tag für die aktuelle Einstellung. Die HTTP-Version stammt aus der letzten Messung im gewählten Zeitraum.

Ab 0.5.8 zeigt jede Zeile unterhalb eines Upstreams den Prüfstatus, den tatsächlich verwendeten Transport und die Antwortzeit der ersten Testabfrage eines Knotens. Die Zeiten der zusätzlichen Schlüsselnachweise sind darin nicht enthalten. Bei HTTP/3 mit Ausweichverbindung wird der tatsächlich verwendete HTTP-Standard mit dem Zusatz **Fallback** angezeigt. Bei DoT, DoQ und klassischem DNS entfällt die HTTP-Version. Eine Zeitüberschreitung lässt die Ursache offen.

Der Hauptserver verteilt auch noch ungespeicherte Zieladressen samt Pfad an die vertrauenswürdigen Clusterknoten. Replikate dürfen nur Prüfungen der gespeicherten Ziele anfordern. Die Aufträge laufen über den authentifizierten Statistikkanal. Es ist keine weitere Portfreigabe für die Clusterkommunikation nötig. Das Warten auf die Knoten dauert im ersten Durchlauf bis zu 36 Sekunden. Die Oberfläche verwendet erfolgreiche Testergebnisse bis zu fünf Minuten und andere Ergebnisse bis zu 30 Sekunden erneut. **Zeiten messen** stößt einen neuen Test an. Das Speichern mit eingeschalteter Prüfung erfordert unabhängig von der Anzeige einen erfolgreichen aktuellen Test aller Server auf allen Knoten.

Der Resolver fordert DNSSEC-Daten vom gewählten Upstream an und prüft Signaturen, DNSKEY, DS, CNAME-Ketten und negative Nachweise (NSEC und NSEC3). Die [IANA-Vertrauensanker](https://www.iana.org/dnssec/files) 20326 und 38696 werden mit Resolvia ausgeliefert und über Softwareupdates gepflegt. DNSKEY und Delegationsnachweise werden je Upstream höchstens eine Stunde und höchstens bis zum Ablauf ihrer Gültigkeit gespeichert. Der Antwortcache berücksichtigt die verbleibende Gültigkeit und wird beim Moduswechsel verworfen. Ein übernommenes AD-Bit gilt nie als Nachweis. Nur lokal validierte Antworten an Clients mit DO oder AD erhalten AD.

Im Abfrageprotokoll und unter **Letzte Abfragen** sind der DNSSEC-Status und jede zutreffende Blockliste als separate Tags sichtbar. Bei mehreren Treffern bleiben alle Listennamen erhalten.

**DNSSEC** im Dashboard zählt gültige und nachweislich unsignierte Antworten inklusive Cache-Treffern sowie ungültige und unbestimmte Prüfungen für den gewählten Zeitraum und Knoten oder Cluster. Bei ungültigen oder unbestimmten Ergebnissen liefert Resolvia SERVFAIL und bei EDNS [EDE 6 bzw. 5](https://www.rfc-editor.org/rfc/rfc8914.html). Lokale Regeln, private Forwarder-Zonen und Anfragen mit CD (Prüfung durch den Client) bleiben außerhalb der Validierung und erhalten kein AD.

Unterstützt werden moderne RSA-, ECDSA- und EdDSA-Signaturen (Algorithmen 8, 10, 13–16) sowie DS mit SHA-256 oder SHA-384. Bei nicht unterstützten Verfahren, nicht belegbaren synthetischen DNAME-Antworten, direkten RRSIG- und ANY-Abfragen oder überschrittenen Prüflimits kann SERVFAIL auftreten. Pro Prüfung gelten unter anderem höchstens 24 zusätzliche Abfragen, 48 Signaturprüfungen und 50 NSEC3-Iterationen pro Hashkette. Für eine erste Kontrolle eignen sich example.org und die absichtlich fehlerhaft signierte Testdomain dnssec-failed.org.

### Auswahlstrategie

| Strategie | Verhalten |
| --- | --- |
| Niedrigste Latenz | Resolvia gewichtet geglättete Antwortzeit, Schwankung und Fehlerquote. Neue Server erhalten zuerst eine Messung. |
| Priorität | Beginnt beim ersten verfügbaren Eintrag. Bestehende Konfigurationen ohne Modus verwenden diese Reihenfolge. |
| Round Robin | Verteilt Anfragen reihum. |
| Schnellste Antwort | Alle verfügbaren Server erhalten die Domain gleichzeitig. Die erste gültige Antwort einschließlich NXDOMAIN zählt. Dies steigert Datenverkehr und die Anzahl der Empfänger. |

Bei **Niedrigste Latenz** wartet Resolvia anfangs 100 ms. Ab acht Messungen beträgt die Wartezeit das 1,25-Fache des P95, mindestens 12 und höchstens 100 ms. Ein gemeinsames Budget begrenzt zusätzliche Anfragen bei Verzögerungen. Bei **Priorität** und **Round Robin** startet nach jeweils 100 ms ein weiterer Server. Verbindungsfehler führen sofort zum nächsten Versuch. Bei einer fehlenden Antwort pausiert der betreffende Server. Resolvia prüft ihn nach 5, 10, 20 und danach jeweils 30 Sekunden erneut mit example.org. Erst nach Erfolg wird er wieder verwendet. Ein einzelnes SERVFAIL oder REFUSED kann domainspezifisch sein und löst einen Ersatzversuch aus. Für Ausfallsicherheit mindestens zwei unabhängige Upstreams einrichten. Fallen alle regulären Server aus, versucht Resolvia die konfigurierten Ersatzserver. Es gibt keine Garantie für unterbrechungsfreien Betrieb.

Gleichzeitige, cachefähige Fragen mit identischen DNS-Daten bis auf die Transaktions-ID teilen einen laufenden Abruf. Das Dashboard zeigt die Cache-Trefferquote, mittlere Bearbeitungszeit pro Viertelstunde, letzte Upstream-Messungen und bei eingerichtetem Failover den Status der Knoten. Die Messwerte stammen vom jeweiligen Server.

## Betrieb und Protokolle

### Öffentliche HTTP/3-Erreichbarkeit

Ab 0.5.9 zeigt **Geräte verbinden → DoH über HTTP/3 · Erreichbarkeit** den letzten Test pro Knoten. Jeder Knoten braucht eine eigene über HTTPS erreichbare `PUBLIC_ORIGIN`. Die gemeinsame `DOH_ORIGIN` bleibt die Adresse für Geräte. Seit 0.5.10 prüft Resolvia diese Domain separat. Die Zeile **Cluster-Domain** nennt bei Erfolg den antwortenden Knoten. Der Zähler für aktive Knoten wertet nur die Tests ihrer eigenen Adressen aus.

Seit 0.5.11 zeigt **Einzelprüfung** zusätzlich für jede öffentliche IPv4- und IPv6-Adresse der Cluster-Domain ein eigenes Ergebnis mit Zeit, Prüfer und bei Erfolg dem antwortenden Knoten. Der Hauptserver kombiniert die A- und AAAA-Antworten seines DNS-Resolvers mit allen gespeicherten Failover-Adressen derselben Domain, auch wenn sie aktuell aus dem DNS entfernt sind. Identische Adressen erscheinen einmal. Die Prüfung umfasst bis zu 128 Adressen, wobei alle bis zu 64 konfigurierten Adressen Vorrang haben. Eine unvollständige DNS-Abfrage oder ein überschrittenes Limit wird angezeigt. Die Verbindung geht direkt an die jeweilige IP. Port, HTTP-Host und TLS-Servername stammen aus der gemeinsamen HTTPS-Adresse. Für IPv6 braucht der prüfende Knoten einen funktionierenden IPv6-Netzzugang. Ein erfolgreicher Domain-Test allein bestätigt nur den dabei erreichten Weg.

**Jetzt prüfen** startet den Test der Knoten und der gemeinsamen Domain am Hauptserver oder von einem Replikat aus. Laufende Prüfungen werden übernommen. Die Ergebnisse erscheinen automatisch nach dem nächsten Austausch der Clusterberichte. Zwischen manuellen Starts liegen mindestens 15 Sekunden. Aktualisiere für die Einzelprüfung alle Knoten auf mindestens 0.5.11. Jeder Prüfer arbeitet seine Aufträge nacheinander ab. Die Messung läuft im Hintergrund, üblicherweise alle fünf Minuten. Bei Fehlern folgen frühere Wiederholungen. Ein frischer Clusterbericht kann bis zum nächsten Statistikabgleich dauern.

- **HTTP/3 aktiv · Proxy** bedeutet, dass der externe Anschluss QUIC annimmt und die Anfrage intern über HTTP/1.1 oder HTTP/2 weitergibt. Hinter Pangolin oder konsoleH genügt hierfür die passende Freigabe von **DoH · HTTPS**. Der Proxy muss mindestens einen der beiden Anfrageheader `Authorization` oder `X-Resolvia-Check` und den Antwortheader `X-Resolvia-HTTP3` durchreichen.
- **HTTP/3 aktiv · Nativ** bedeutet, dass die Anfrage direkt über den HTTP/3-Listener von Resolvia verarbeitet wurde.
- **Selbsttest** kennzeichnet die Prüfung der eigenen öffentlichen Adresse, wenn kein anderer geeigneter Prüfer zur Verfügung steht. Sonst prüft ein anderer Knoten. Ausgehendes UDP zum HTTPS-Port und das optionale HTTP/3-Modul sind auf dem prüfenden Host erforderlich. Ein fehlgeschlagener Test kann auch vom Netz dieses Hosts abhängen. Er löst kein DNS-Failover aus.

Seit 0.5.12 verteilt der Hauptserver die Prüfaufträge nur an verfügbare Prüfer mit QUIC-Modul. Knoten ohne Modul können weiterhin über ihren HTTPS-Proxy antworten. Der Hinweis am Knotennamen bezieht sich auf ausgehende Prüfungen. Ist kein Prüfer verfügbar, bleibt die Erreichbarkeit ungeklärt. Bei Verbindungsfehlern zeigt die Oberfläche nach Möglichkeit den Fehlercode des Prüfers oder den HTTP-Status an.

Ab 0.5.13 nutzen HTTP/3 und DoQ für temporäre Zertifikatsdateien das beschreibbare System-Tempverzeichnis oder bei schreibgeschütztem Dateisystem `DATA_DIR/.quic-tmp` mit privaten Zugriffsrechten. Die Docker-Vorlagen stellen für `/tmp` ein eigenes tmpfs bereit. Bestehende Installationen mit schreibbarem Datenvolume benötigen nur das neue Image. Der Fehlercode `EROFS` bezeichnet einen lokalen Schreibfehler am Prüfer.

Ab 0.5.14 pausiert ein lokaler Speicherfehler den betroffenen Prüfer fünf Minuten lang. Andere Prüfer übernehmen die offenen Ziele. **Jetzt prüfen** hebt die Speicherpause für einen erneuten Versuch auf. Eine gültige DNS-Antwort über HTTP/3 ohne passenden Knotennachweis erscheint separat. Nur erfolgreiche Antworten mit gültigem Nachweis zählen als bestätigt. Bei DNS-Fehlern zeigt die Oberfläche den Antwortcode für die Testabfrage an.

Der Test löst `example.org` (A) über `/dns-query` mit Zertifikatsprüfung und ohne HTTP/2-Fallback auf. Bei einer Sperrregel für diese Domain erscheint ein fehlgeschlagener DNS-Test. Eine kurzlebige Einmalberechtigung ist auf dieses Paket beschränkt. Der erwartete Antwortwert wird über den authentifizierten Clusterkanal abgeglichen. Der Test erzeugt keinen Eintrag im Abfrageprotokoll. Private Zieladressen sind ausgeschlossen.

### Zugriffsmodi

Unter **Geräte verbinden → Protokolle und Zugriff** am Einzel- oder Hauptserver je Protokoll zwischen **Aus**, eingeschränktem Zugriff und **Öffentlich** wählen. Änderungen werden in `DATA_DIR/protocols.json` gespeichert. Replikate speichern die Vorgaben des Hauptservers separat in `replica.json`. Die Tabelle zeigt die Voreinstellungen. Fehlende Listener zuerst über Umgebung und Docker-Ports bereitstellen. Die Schalter für DoH und natives HTTP/3 steuern DNS-Anfragen. Das Adminportal bleibt erreichbar. Bei einem Proxy gilt das im Backend ankommende Protokoll.

**Öffentliches DoH** erlaubt GET und POST ohne Token an `https://dns.tl-systems.eu/dns-query`. Für eine gemeinsame Adresse die Einstellung auf jedem beteiligten Knoten aktivieren. Individuelle Geräteschlüssel bleiben verwendbar. Ab 0.4.2 akzeptiert der öffentliche Modus auch beliebige Unterpfade wie `/dns-query/test` und `/dns-query/test/handy`. Unbekannte oder widerrufene Pfadschlüssel zählen als öffentliche Anfragen. Ein ungültiger Authorization-Header wird weiterhin abgewiesen. Im privaten Modus bleibt ein gültiger Schlüssel erforderlich. Das Abschalten von DoH kann die signierte Hetzner-Prüfung fehlschlagen lassen.

**Öffentliche Gerätenamen ab 0.4.3** erscheinen bei aktiver Protokollierung in „Top Clients“ und im lokalen Abfrageprotokoll. `/dns-query/iphone` ergibt `iphone`, `/dns-query/test/handy` ergibt `test/handy`. Der Name ist frei wählbar und mit „Öffentlich“ markiert. Identische öffentliche Namen werden pro Host und clusterweit zusammengezählt, getrennt von gleichnamigen registrierten Geräten. Für die getrennte Anzeige alle Knoten aktualisieren. Verwende keine vertraulichen Angaben. Ohne Namen, bei ungültiger Kodierung, Steuerzeichen, mehr als 64 Zeichen oder schlüsselähnlichen Werten bleibt die Anzeige „Öffentlich · IP“. Gültige Schlüssel haben Vorrang. Die Anfragelimits richten sich weiterhin nach der Verbindung und der Quelladresse.

**Öffentliche DNS-Ports** akzeptieren jede erreichbare Client-IP, auch außerhalb von DNS_CLIENTS. Bevorzugt nur DoH freigeben. [Offene UDP-Resolver können für Reflexionsangriffe missbraucht werden](https://www.rfc-editor.org/rfc/rfc5358.html). Bei öffentlichen direkten Listenern lehnt Resolvia ANY ab. UDP-Antworten über 512 Bytes oder über der dreifachen Anfragelänge erfordern einen erneuten Abruf per TCP. Dafür auch TCP erlauben. Die öffentliche Nutzung ist je Instanz auf 300 Anfragen pro Sekunde und 60 je sichtbarer Gegenstelle begrenzt. Hinter einem Proxy teilen sich dessen Nutzer dieses Limit. Der Proxy sollte zusätzlich pro tatsächlicher Quelladresse begrenzen. Diese Maßnahmen ersetzen keinen netzseitigen DDoS-Schutz.


| Dienst | Einstellung | Üblicher Port | Zugriff |
| --- | --- | --- | --- |
| Dashboard und DoH, HTTP/1.1 oder HTTP/2 | `WEB_TLS=1` oder vorgeschaltetes HTTPS | 443/TCP | Admin-Sitzung bzw. DoH-Schlüssel |
| DoH über HTTP/3 | `HTTP3=1` aktiviert zusätzlich HTTPS über TCP | 443/UDP | DoH-Schlüssel |
| DNS über TLS | `DOT_PORT` | 853/TCP | Clientnetze |
| DNS über QUIC | `DOQ_PORT` | 853/UDP | Clientnetze |
| DNS über UDP und TCP | `DNS_PORT` | 53/UDP und 53/TCP | Clientnetze |

Ohne Konfiguration startet nur HTTP auf 127.0.0.1:3000. Alle Optionen stehen in [.env.example](.env.example). Prozessvariablen haben Vorrang. Pro Datenverzeichnis genau einen Serverprozess starten. Für HTTPS, DoT, DoQ und HTTP/3 direkt in Node.js werden `TLS_CERT` (PEM mit Zertifikatskette) und `TLS_KEY` benötigt. Nach einem Zertifikatswechsel neu starten. `PUBLIC_ORIGIN` muss der externen Adresse inklusive eines abweichenden Ports entsprechen. Die Ausgabe für HTTP/3 kündigt den externen Port über Alt-Svc an.

**Geräte verbinden** erzeugt individuelle DoH-Adressen. Der Pfad lautet `/dns-query/<Schlüssel>`. Alternativ unterstützt `/dns-query` den Header `Authorization: Bearer <Schlüssel>`. GET verwendet den Parameter `dns` mit ungepolstertem Base64url, POST den Typ `application/dns-message`. Die Token in Pfaden können in Zugriffsprotokollen auftauchen. Wo möglich den Header verwenden, Pfade in Proxy-Logs ausblenden und Schlüssel bei Verdacht auf Weitergabe widerrufen. Ein Wechsel von `DOH_TOKEN` entwertet alle bisherigen Geräteadressen.

**Netzwerkzugriff** ist für DNS, DoT und DoQ anfangs auf Loopback beschränkt. `DNS_HOST` legt die lokale Bindeadresse fest. `DNS_CLIENTS` enthält eine durch Kommas getrennte Liste zugelassener IP-Adressen oder CIDRs. Auch an der Firewall auf die gewünschten Netze beschränken. Bei einem Proxy oder NAT die tatsächlich sichtbare Quelladresse kontrollieren, bevor Ports ins Internet freigegeben werden. Für die Auflösung von Upstream-Hostnamen muss der Systemresolver unabhängig von Resolvia funktionieren.

### Hetzner konsoleH

Für einen Managed Server siehe die [Anleitung zur konsoleH-Installation](deploy/konsoleh/README.md). Dieser Modus unterstützt das Adminportal und DoH. Bei Managed Servern kann der Support eingehende Firewallregeln ändern. Die Anwendung öffnet im konsoleH-Modus keine eigenen DNS-Ports.

[Node.js in konsoleH](https://docs.hetzner.com/de/managed/administration-on-konsoleh/nodejs/) steht laut Hetzner ab Webhosting L/XL bereit. Die Aktivierung ersetzt die bisherige Webanwendung der ausgewählten Domain. Eine eigene Subdomain verwenden. Die [Webhosting-Firewall](https://docs.hetzner.com/de/managed/administration-on-konsoleh/managed-firewall/) erlaubt keine eigenen eingehenden Freigaben für Port 53 oder 853. HTTP/3 am öffentlichen Anschluss bestimmt der Hoster.

1. Projekt ohne lokale Geheimnisse, Daten und node_modules außerhalb von public_html in einen eigenen Ordner laden. Frische Zugangsdaten dort mit `npm run setup` erzeugen oder über konsoleH setzen.
2. Unter Node.js den Projektordner als Arbeitsverzeichnis und `server.mjs` als Skript wählen. Node.js 24 auswählen. Für Standard-DoH ist keine Paketinstallation nötig.
3. `KONSOLEH=1` und beispielsweise `PUBLIC_ORIGIN=https://dns.tl-systems.eu` setzen. HTTPS für die komplette Domain erzwingen. Keine eigenen TLS- oder DNS-Listener einschalten. Ohnehin vom Hoster gesetztes PORT übernehmen, sonst verwendet die App den dokumentierten listen-Aufruf ohne Port.
4. App aktivieren und Login, DNS-Test sowie eine echte Abfrage über die externe DoH-Adresse prüfen. Den Speicher entsprechend den Listengrößen dimensionieren. Für ausgehende Abfragen ist DoH auf TCP 443 die erste Wahl.

### Gateway für ein Heimnetz

Auf einem separaten Rechner im LAN das Projekt mit eigener `.env` und `npm run gateway` starten. Ein Beispiel für einen Rechner mit der lokalen Adresse 192.168.10.2 folgt.

```dotenv
DOH_URL=https://dns.tl-systems.eu/dns-query
DOH_TOKEN=<Schlüssel des Webservers oder individueller Geräteschlüssel>
DNS_HOST=192.168.10.2
DNS_CLIENTS=192.168.10.0/24
DNS_PORT=5353
```

Für Standardclients Port 53 per Firewall an 5353 weiterleiten oder die nötigen Binderechte gezielt vergeben. Für DoT und DoQ auf demselben Gateway zusätzlich `DOT_PORT=8853`, `DOQ_PORT=8853` und Zertifikatspfade setzen. Der Webserver sieht das Gateway als einen Client. Die Geräte können alternativ direkt eigene DoH-Adressen verwenden.

## Docker

Die Tests auf GitHub starten den Container, prüfen die Anmeldeseite auf den Namen Resolvia und speichern bei einem erfolgreichen Push auf main das getestete Image für Linux/amd64 drei Tage als Workflow-Artefakt. Nach dem Entpacken lässt es sich mit `docker load -i resolvia.tar` laden. Das Image enthält keine Zugangsdaten. Für den Start werden ADMIN_PASSWORD und DOH_TOKEN benötigt.

Bei einer bestehenden Installation vor dem Wechsel den Namen des bisherigen Datenvolumes prüfen. Das neue Compose-Projekt legt sonst ein leeres Volume an. Um vorhandene Daten weiterzuverwenden, im Abschnitt `volumes` bei `resolvia_data` den bisherigen Volume-Namen unter `name` eintragen.

Nach `npm run setup` startet `docker compose up -d --build` die lokale Oberfläche auf 127.0.0.1:3000. Die Konfiguration und Listen liegen im Volume resolvia_data. Der Container läuft als Benutzer node und schreibt ausschließlich in das Datenvolume. Ohne lokale Node-Installation lässt sich die Datei auf Linux oder macOS auch so erzeugen.

```sh
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/app" -w /app node:24-alpine node scripts/setup.mjs
docker compose up -d --build
```

Für einen eigenen Server mit freien Ports und Docker Compose ab 2.24.4 liegen zwei optionale Konfigurationen vor. Die Zertifikatsdateien müssen unter `certs/fullchain.pem` und `certs/privkey.pem` für die Container-UID 1000 lesbar sein. Keine Symlinks auf Dateien außerhalb des Mounts verwenden. Für einen einzelnen DNS-Server `PUBLIC_ORIGIN` und `DNS_CLIENTS` in .env setzen, die Firewall vorab konfigurieren und dann starten.

```sh
docker compose -f compose.yaml -f compose.tls.yaml up -d --build
```

Die TLS-Variante veröffentlicht 53, 853 und 443 auf TCP und UDP. Die Cluster-Variante unten veröffentlicht ausschließlich TCP und UDP 443. Auf dem Webspace selbst ist kein Docker erforderlich.

## Automatische Masterwahl ab 0.5.0

Das integrierte DNS-Failover braucht einen über die Weboberfläche eingerichteten Cluster mit 3 bis 9 festen Mitgliedern. Die bisherige Automatik in der Webanwendung pausiert mit dem Update, bis die Wahl aktiviert und das Failover neu freigegeben ist. Ein separater Beobachter ist dann überflüssig.

1. Alle Datenverzeichnisse samt Schlüsseln und Umgebungsvariablen sichern. Erst die Replikate, dann den bisherigen Hauptserver aktualisieren. Alle Knoten brauchen bei der Einrichtung dieselbe Version, eine synchronisierte Uhr und je eine eigene feste HTTPS-Adresse in `PUBLIC_ORIGIN`. Die gemeinsame DoH-Domain muss auf allen Ziel-IP-Adressen mit gültigem TLS funktionieren.
2. Hinter Pangolin auf **jedem** festen Knotennamen die Pfade `POST /cluster/v1/quorum` und `POST /cluster/v1/stats` untereinander freigeben. Den Authorization-Header, Query-Parameter und den Body unverändert durchreichen. Keinen Browser-Login, Redirect oder Cache auf diesen Pfaden einsetzen. Wenn möglich auf die Quell-IP-Adressen der Knoten beschränken. Die Admin-API geschützt lassen. Bei großen Blocklisten das Body-Limit des Proxys und den freien Arbeitsspeicher prüfen. Für interne Verwaltungsadressen ist auf den beteiligten Knoten `CLUSTER_PRIVATE=1` nötig.
3. Externe Beobachter für die Domain stoppen. Offene Einladungen widerrufen. Auf dem bisherigen Hauptserver unter **Cluster → Automatische Masterwahl** die festen Adressen der Mitglieder prüfen und bestätigen. Zur Ersteinrichtung müssen alle erreichbar sein. Bei einer Unterbrechung die Verbindungen wiederherstellen und die automatische Wiederholung abwarten.
4. Unter **Cluster** auf jedem Knoten Master, Amtszeit, bestätigte Stimmen, Erreichbarkeit, Version und Konfigurationsstand prüfen. Am gewählten Master unter **DNS-Failover** die Vorschau einrichten, Ergebnisse prüfen und erst dann **Automatik** bestätigen. Ein bisher lokal gespeichertes Failover des Hauptservers wird pausiert übernommen.
5. Die Mitgliedschaft bleibt nach Aktivierung fest. Einladungen, Austritt, Widerruf und Auflösung sind in diesem Modus gesperrt. Pro Datenverzeichnis nur eine Instanz starten. Einen ausgefallenen Knoten mit seinem aktuellen persistenten Speicher und derselben Adresse zurückbringen. Bei dauerhaftem Verlust den restlichen Verbund vor einem Neuaufbau vollständig stoppen und isolieren. Keine ältere Sicherung eines einzelnen Wahlknotens in einen laufenden Verbund einspielen. Der Rückweg zum gesicherten klassischen Cluster setzt einen koordinierten Stopp aller Wahlknoten voraus und verliert spätere Änderungen.

Jedes Mitglied ist vertrauenswürdig zu betreiben. Der DoH-Hauptschlüssel des ursprünglichen Hauptservers, der Prüfschlüssel und die Hetzner-Zugangsdaten werden für die Übernahme verschlüsselt an alle Mitglieder übertragen. Passkeys, Admin-Passwörter, Listener, Zertifikate, DNS_CLIENTS, Cache-Inhalte und Protokolldatenbanken bleiben lokal. Die Wahl speichert Amtszeit, Stimme und gemeinsame Stände in `DATA_DIR/quorum*.enc` mit `CLUSTER_STORAGE_SECRET` oder dem lokalen `quorum.key`. Die Listeninhalte liegen ab 0.8.0 in `blocklists.sqlite`. Sichere dazu auch `blocklists.key`. Wer Schlüssel und Daten besitzt, kann sie lesen. Alte lokale Dateien des klassischen Betriebs bleiben erhalten. Bei einem Sicherheitsvorfall Zugangsdaten rotieren.

### Mehrheitsentscheidungen und Hetzner Console

Die Mehrheit beträgt immer die Hälfte der festen Mitglieder, abgerundet, plus eins. Bei drei Knoten wählen zwei einen Master. Nach etwa 8 bis 13 Sekunden ohne Masterkontakt beginnen Neuwahlen mit zufälliger Wartezeit. Bei Stimmengleichheit kann es länger dauern. Ein abgetrennter Knoten beantwortet weiterhin DNS mit seinem letzten bestätigten Stand. Er kann weder gemeinsame Einstellungen bestätigen noch eine neue Änderung bei Hetzner einleiten. Der frühere Master übernimmt bei seiner Rückkehr den aktuellen Stand. Eine automatische Rückübertragung der Rolle findet nicht statt.

Die Wahl verwendet persistente Stimmen pro Amtszeit und vollständige Konfigurationsstände. Ein Kandidat mit älterem Stand erhält keine Stimme von einem aktuelleren Mitglied. Der Master bestätigt seinen Stand zuerst in der neuen Amtszeit mit einer Mehrheit. Jede Änderung braucht eine dauerhafte Mehrheit. Bricht die Verbindung während des Speicherns ab, kann der nächste Master die ausstehende Änderung noch bestätigen. Vor dem Wiederholen den Stand prüfen.

In der Hetzner Console A- und AAAA-Einträge für die gemeinsame Domain wie `dns.tl-systems.eu` vorbereiten. Keinen CNAME unter dem gemeinsamen Namen verwenden. Für eine Vorschau braucht das Projekt mit der Primärzone Lesezugriff, für Automatik Schreibzugriff. Unter **DNS-Failover** die Zone, gemeinsame Domain, den Projekt-Token und 2 bis 64 öffentliche IP-Adressen eintragen. IPv4 und IPv6 werden einzeln geprüft. Die Anzahl überwachter IPs bestimmt die Wahlmehrheit nicht. Die Server müssen die verwendeten IP-Familien erreichen können.

Die Knoten prüfen jede konfigurierte IP per DoH, auch eine bereits entfernte Adresse. Eine Prüfrunde zählt nur dann als Erfolg oder Ausfall, wenn die Mehrheit aller Mitglieder dafür stimmt. Fehlende Antworten eines Prüfers zählen als Enthaltung. Unentschiedene Runden unterbrechen die Serie. Ohne ein bestätigtes gesundes Ziel bleiben alle Einträge erhalten. Vor jedem Schreibzugriff holt der Master erneut Bestätigungen für seine Amtszeit und den Konfigurationsstand ein. Ein von Hetzner bereits angenommener Auftrag kann bei einem Masterwechsel noch abgeschlossen werden. Den DNS-Stand nach einer Störung prüfen.

**Jetzt prüfen** verwendet den gespeicherten Modus und kann in der Automatik DNS ändern. **Pausiert** stoppt die Zeitsteuerung und erlaubt manuelle Prüfungen ohne Änderungen. Das Entfernen aus der Liste und das Löschen der Konfiguration lassen DNS-Einträge bestehen.

### Separater Altbetrieb ohne Weboberfläche und ohne Wahlquorum

Den eigenständigen Prozess für dieselbe Domain niemals parallel zur Automatik der Oberfläche starten. Er liest ausschließlich die Umgebungsvariablen. `failover.env.example` nach `failover.env` kopieren. HETZNER_ZONE, FAILOVER_DOMAIN, FAILOVER_IPS, den DoH-Geräteschlüssel als DOH_TOKEN und den HCLOUD_TOKEN des Hetzner-Projekts eintragen. Zum Test `docker compose -f compose.failover.yaml up --build` oder `node --env-file=failover.env failover.mjs` starten. Bei korrekter Vorschau `FAILOVER_APPLY=1` setzen und mit `docker compose -f compose.failover.yaml up -d --build` oder als dauerhaften Node-Prozess neu starten.

### Verhalten bei Ausfällen

Die Standardprüfung sendet alle 20 Sekunden nach Ende der letzten Runde eine DoH-Abfrage für example.org direkt an jede IP mit dem TLS-Namen der gemeinsamen Domain. Wähle mit FAILOVER_PROBE_NAME eine erlaubte, unabhängig auflösbare Domain mit A-Antwort. Die Abfrage umgeht den lokalen Resolvia-Cache. Nach drei Fehlern entfernt der Dienst die betroffene IP über die [Hetzner Cloud API](https://docs.hetzner.cloud/reference/cloud). Zwei Erfolge nehmen sie wieder auf. Der Dienst bestätigt zuerst hinzugefügte Ziele, bevor er andere entfernt. Er verwaltet nur die konfigurierten Adressen. Beim dauerhaften Ausscheiden eines Knotens dessen Adresse auch manuell aus der DNS-Zone entfernen. FAILOVER_TTL gilt für neu angelegte Einträge.

Bei gleichzeitigem Ausfall aller Prüfungen bleiben die DNS-Einträge erhalten. Bei Verlust des Quorums pausieren die Änderungen. Die Erkennung erfolgt über DoH. Ein isolierter Defekt anderer Protokolle löst keine Entfernung aus. DNS-Caches und bereits offene Verbindungen können die Umschaltung verzögern. Der eigenständige CLI-Beobachter ist kein Teilnehmer des Wahlverfahrens.

## Alternative mit HTTP-Verteiler

Beispiel für zwei Knoten und einen vorgeschalteten Verteiler. Alle Namen sind Beispiele. Für jede Adresse müssen DNS-Einträge und gültige TLS-Zertifikate bestehen. Die beiden Knotennamen müssen direkt zum jeweiligen Server führen, damit keine Schleife entsteht.

```text
dns.tl-systems.eu  →  edge.mjs  →  dns-1.tl-systems.eu  (Hauptserver)
                               →  dns-2.tl-systems.eu  (Replikat)
```

1. Je Knoten eine eigene Installation und ein eigenes Datenverzeichnis anlegen. Mit `openssl rand -hex 32` einen unabhängigen gemeinsamen CLUSTER_TOKEN erzeugen. Beide Server erhalten für diese gemeinsame Adresse auch denselben DOH_TOKEN. Admin-Passwörter separat setzen. Ein Replikat mit Kopie des gemeinsamen Schlüssels muss genauso vertrauenswürdig sein wie der Hauptserver.
2. Auf beiden Knoten `PUBLIC_ORIGIN=https://dns.tl-systems.eu` setzen. Für jeden Knoten den passenden öffentlichen HTTPS-Zugang bereitstellen, etwa über konsoleH oder einen eigenen TLS-Proxy. Auf dem Hauptserver `NODE_NAME=dns-1` setzen und CLUSTER_PRIMARY weglassen. Auf dem Replikat `NODE_NAME=dns-2` und `CLUSTER_PRIMARY=https://dns-1.tl-systems.eu` setzen. Bei einer privaten IP des Hauptservers auf dem Replikat zusätzlich `CLUSTER_PRIVATE=1` setzen. Zuerst den Hauptserver starten.
3. Auf dem Verteiler eine separate .env mit den folgenden beiden Werten anlegen. Die öffentliche Domain zeigt nur auf den Verteiler. Er benötigt weder das Admin-Passwort noch den Clusterschlüssel.

```dotenv
PUBLIC_ORIGIN=https://dns.tl-systems.eu
EDGE_NODES=https://dns-1.tl-systems.eu,https://dns-2.tl-systems.eu
```

Für den Verteiler mit HTTP/3 und eigenen Zertifikaten den folgenden Befehl verwenden.

```sh
docker compose -f compose.yaml -f compose.edge.yaml up -d --build
```

Alternativ `npm run edge` mit den HTTPS-Einstellungen aus dem Abschnitt Betrieb oder auf konsoleH mit `KONSOLEH=1` und Startskript `edge.mjs` ausführen. Für DNS, DoT und DoQ kann neben dem Verteiler das beschriebene Gateway auf demselben Rechner laufen. Es leitet an die gemeinsame DoH-Adresse weiter.

Der Verteiler verteilt DoH im Rundlauf und versucht bei Verbindungsfehlern, HTTP 429, Serverfehlern und SERVFAIL den nächsten Knoten. Die Verwaltung geht immer an den ersten Knoten. Im Dashboard ist zunächst dieser Host ausgewählt. Bei einem Ausfall des Hauptservers können die Replikate weiter auflösen, Änderungen müssen bis zur Wiederherstellung warten. Es gibt keine automatische Wahl eines neuen Hauptservers. Der einzelne Verteiler bleibt ein möglicher Ausfallpunkt.

Replikate prüfen über HTTPS alle 30 Sekunden den Konfigurationsstand. Bei Änderungen übernehmen sie auch im Cluster über Umgebungsvariablen die DNS-Einstellungen einschließlich Protokollmodi, Filter, Geräte, Zeitpläne und Speichergrenzen. Der erste Start benötigt einen erfolgreichen Abgleich. Danach liest der Knoten den letzten gültigen Stand aus `replica.json` und die zugehörigen Listen aus `blocklists.sqlite`. Beim Widerruf eines Schlüssels den Abgleich auf allen Knoten prüfen. Offline-Replikate können veraltete Regeln haben. Zugangsgeheimnisse, Zertifikate, Listener, Cache und Protokolldatenbanken bleiben lokal.

## Filter und Auswertungen

Ab 0.4.1 verarbeitet Resolvia Downloads in Abschnitten und unterstützt auch gzip. Das Zeitlimit pro Abruf beträgt 90 Sekunden. Die zuletzt gültige Liste bleibt bei Download- oder Prüfungsfehlern aktiv. Große Listen erhöhen den Arbeitsspeicherbedarf auf allen Knoten. Im Cluster zuerst die Replikate aktualisieren, anschließend den Hauptserver. Ältere Replikate akzeptieren höchstens 500.000 Einträge. Bei einem Proxy die Übertragung von Clusterständen bis 128 MiB zulassen.

Unter **Blocklisten** die folgenden HaGeZi-Quellen jeweils einzeln hinzufügen. Den bisherigen jsDelivr-Link mit dem Pfad `domains/pro.txt` und dem Versionsbezeichner `@latest` aktualisiert Resolvia beim erfolgreichen Import automatisch auf die neue Domainliste. Bei anderen URLs folgt es keinen Weiterleitungen.

- [Fake](https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/fake.txt)
- [Pro als Domainliste](https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/wildcard/pro-onlydomains.txt)
- [Threat Intelligence Feeds](https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/tif.txt)

### Grenzen und Formate

- Bis zu vier Upstreams in Prioritätsreihenfolge. Unterstützte Adressen sind https://, h3://, tls://, quic://, udp:// und tcp://. Bei abgeschnittener UDP-Antwort folgt ein TCP-Versuch. Für private Upstreams ausdrücklich `ALLOW_PRIVATE_UPSTREAMS=1` setzen. Nur vertrauenswürdige Personen als Administrator zulassen.
- HTTPS-Blocklisten auf Port 443 ohne Weiterleitungen, maximal 16 Quellen mit je 64 MiB (auch entpackt), insgesamt 2.000.000 Einträge und 124 MiB gespeicherte Listendaten. Innerhalb einer Liste zählt jeder Name einmal. Überlappungen zwischen Listen und pausierte Listen zählen zum Speicherlimit. Unterstützt werden Domains, Hosts-Dateien und einfache Regeln wie `||ads.example.org^`. Komplexe Adblock-Syntax wird übersprungen. Der Einzel- oder Hauptserver prüft beim Start und jede Minute, welche aktiven Listen fällig sind. Unter **Blocklisten** je Liste 1 bis 720 ganze Stunden ab dem letzten erfolgreichen Download wählen. Bestehende Listen behalten 24 Stunden. 0 bedeutet nur manuell. Nach Fehlern erfolgt ein neuer Versuch nach einer Stunde. Bei einem Downloadfehler bleibt der letzte Stand erhalten.
- Sperren gelten für Subdomains und CNAME-Ziele. Ausnahmen haben Vorrang. Die Sperrantwort lautet NXDOMAIN. Positive Antworten werden bis zur kürzesten TTL und höchstens eine Stunde zwischengespeichert.
- Das Dashboard zeigt Abfrageverlauf, DNSSEC-Ergebnisse und Ranglisten im gewählten Zeitraum. DNS übermittelt Domainnamen, keine vollständigen URLs. Die Ranglisten zählen pro Viertelstunde bis zu 1.000 verschiedene Werte je Kategorie. Top Upstreams zählt beantwortete Weiterleitungen nach Host, ohne Cache-Treffer. Tests zählen als Abfragen.
- Einzelabfragen und Statistiken überstehen einen Neustart mit demselben Datenverzeichnis. Beim Deaktivieren der Protokollierung werden Abfrageliste und Ranglisten gelöscht. Unpersönliche Zähler laufen weiter.

Protokollgrundlagen sind [DoH](https://www.rfc-editor.org/rfc/rfc8484), [DoT](https://www.rfc-editor.org/rfc/rfc7858) und [DoQ](https://www.rfc-editor.org/rfc/rfc9250). [Tabler 1.8.4](public/tabler-LICENSE.txt) und [Tabler Icons 3.60.0](public/icons-LICENSE.txt) liegen im Projekt und verwenden die MIT-Lizenz.
