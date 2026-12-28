# Resolvia 0.8.10 auf einem Hetzner Managed Server

**Vor dem Update auf 0.8.0** solltest du jeden Knoten einzeln stoppen und sein vollständiges Datenverzeichnis samt Schlüsseln sowie die `.env` sichern. Bewahre die Sicherung außerhalb von `DATA_DIR` auf. Plane freien Platz für die neuen Datenbanken und den Domainindex ein. Beim ersten Start übernimmt Resolvia die Daten und entfernt alte Dateien automatisch. Für eine Rückkehr zu 0.7.9 brauchst du die passende Sicherung.

Dieses Paket startet das Adminportal und DNS-over-HTTPS (DoH) als Node.js-Webanwendung. HTTPS übernimmt Hetzner. Für dieses Beispiel bleibt der vServer unter `dns-01.tl-systems.eu` der Hauptserver. Der Managed Server bekommt die separate Adresse `dns-02.tl-systems.eu`. Für einen Einzelserver dieselben Schritte ohne Clusterbeitritt durchführen. Die Beispielnamen an die eigene Installation anpassen.

## 1. Hosting vorbereiten

1. In der Hetzner Console die neue Subdomain mit den für das Managed Hosting angegebenen DNS-Einträgen verbinden. Die gemeinsame Domain `dns.tl-systems.eu` und das bestehende Failover zunächst unverändert lassen.
2. In konsoleH unter **Produktübersicht → Managed Server → Hosting-Typen** Node.js für den passenden Hosting-Typ freischalten. Danach beim gewünschten Hosting die **eigene Domain → Node.js** wählen. Die Aktivierung ersetzt die bisherige Webanwendung dieser Domain. Vorher Zertifikat und HTTPS-Weiterleitung einrichten. [Node.js bei Hetzner](https://docs.hetzner.com/de/managed/administration-on-konsoleh/nodejs/)
3. Das Archiv lokal entpacken und den gesamten Ordner `resolvia` per SFTP direkt ins Home-Verzeichnis des Hosting-Benutzers laden. Der Pfad ist `~/resolvia/server.mjs`, außerhalb von `public_html`. Keine vorhandene Installation überschreiben. Für den Standardbetrieb sind keine npm-Downloads nötig.

## 2. Erstinstallation

Per SSH als Hosting-Benutzer anmelden. `node -v` muss mindestens Version 24 anzeigen. Bei älterer Version zuerst die SSH-Version nach der verlinkten Hetzner-Anleitung für dieses Hosting wählen.

```sh
cd ~/resolvia
node -v
node scripts/setup.mjs
```

Der letzte Befehl erzeugt einmalig die geschützte Datei `.env` mit ADMIN_PASSWORD und DOH_TOKEN. Das ausgegebene Passwort im Passwortmanager speichern. Alternativ ohne SSH beide Werte direkt als Umgebungsvariablen in konsoleH setzen. Zwei unterschiedliche, zufällige Werte verwenden, beispielsweise jeweils 64 zufällige Hex-Zeichen. Keine Zugangsdaten vom vServer kopieren.

## 3. Node.js konfigurieren

| Feld in konsoleH | Wert |
| --- | --- |
| Arbeitsverzeichnis | `resolvia` |
| Skriptpfad | `server.mjs` |
| Version | Node.js 24 |
| Argumente | leer |
| Speicherlimit | als Startwert für die drei großen HaGeZi-Listen 1.024 MiB, sofern verfügbar. Die tatsächliche Auslastung prüfen. |
| Logdatei | optional `resolvia/server.log` |

Unter **Umgebungsvariablen** jeden Wert einzeln setzen.

```dotenv
KONSOLEH=1
PUBLIC_ORIGIN=https://dns-02.tl-systems.eu
NODE_NAME=dns-02
DATA_DIR=data
```

PORT, DNS_PORT, DOT_PORT, DOQ_PORT, WEB_TLS und HTTP3 nicht selbst setzen. Für die Cluster-Einrichtung im Webinterface CLUSTER_TOKEN und CLUSTER_PRIMARY freilassen. Speichern und aktivieren. Nur eine Instanz mit diesem Datenverzeichnis betreiben. Kein zusätzliches `npm start` in der SSH-Sitzung ausführen.

## 4. Zugriff testen

1. Die feste Adminadresse `https://dns-02.tl-systems.eu` öffnen und mit dem neuen Passwort anmelden. Unter **Passkeys** den ersten Passkey für diesen Host registrieren. Für Änderungen reicht die angemeldete Sitzung.
2. Unter **Upstream-Server** HTTPS verwenden und über **DNS testen** eine A-Abfrage für `example.org` ausführen. Für Anfragen, Updates und Clusterzugriffe muss ausgehendes HTTPS möglich sein.
3. Ohne Schlüssel sollte `curl -i https://dns-02.tl-systems.eu/dns-query` im Standardmodus HTTP 403 liefern. Unter **Geräte verbinden** eine persönliche DoH-Adresse einrichten. Öffentlichen DoH-Zugriff nur bei Bedarf aktivieren. Hinter Proxys können Clients das Anfragelimit einer gemeinsamen Quelladresse teilen.

### Wenn der interne Test klappt und der Client ausfällt

Unter **DNS testen** ab 0.4.6 die Browserprüfung einschalten. Bei öffentlichem DoH sollten GET und POST für eine erlaubte Domain HTTP 200 mit NOERROR liefern. HTTP 404 kann auf einen anderen Zielserver oder eine fehlende Weiterleitung hinweisen. Bei HTTP 403 den Zugriffsmodus und die Zuordnung der Domain im Hosting prüfen. Die DNS-Serveradresse im Client und vorhandene feste IPs mit den aktuellen A- und AAAA-Einträgen vergleichen. Für DNSecure HTTPS und die vollständige URL mit `/dns-query` verwenden. Das direkte Öffnen der URL ohne DNS-Abfrage ist kein Funktionstest.

Die feste Knotenadresse und die gemeinsame Clusteradresse auf derselben IP getrennt testen. Beide benötigen eine passende HTTPS-Zuordnung zum Dienst. Bei Fehlern vor der Node.js-Anwendung die Hosting-Konfiguration prüfen. Keine zweite Anwendung mit demselben Datenverzeichnis starten.

## 5. Optional dem Cluster beitreten

Auf dem Hauptserver die Replikat-Einladung für `dns-02` erstellen. Auf dem Managed Server **Cluster → Cluster beitreten** öffnen, den Knotennamen, die feste Hauptserveradresse und den Einmalcode eingeben. Die Übernahme bestätigen. Prüfen, ob die Einstellungen und die Dashboardberichte ankommen. Bei Pangolin am Hauptserver die Pfade `/cluster/v1/join`, `/cluster/v1/settings`, `/cluster/v1/stats` und `/cluster/v1/leave` für die authentifizierte Serverkommunikation erreichbar machen. Die Admin-API geschützt lassen.

Die gemeinsame DoH-Adresse kommt beim Beitritt vom Hauptserver. Einen neuen Host erst in die DNS-Verteilung aufnehmen, wenn der gemeinsame Name über genau diese IP mit gültigem TLS-Zertifikat und funktionierendem DoH bedient wird. Ein A- oder AAAA-Eintrag gilt auch für andere Dienste unter demselben Namen. Wenn Geräte diese Domain für Port 53 oder 853 nutzen, gehören dort nur Knoten hinein, die diese Dienste ebenfalls anbieten.

Im klassischen Cluster unter **Cluster → Cluster verlassen** kann sich der Knoten mit dem bisherigen lokalen Stand selbstständig machen. Den Knotennamen eingeben und bestätigen. Bei ausbleibender Bestätigung durch den Hauptserver den Zugang dort manuell widerrufen. Vor der Auflösung des gesamten Clusters alle Knoten auf mindestens 0.4.2 aktualisieren und die Verteilung sowie das Failover prüfen.

## Ports und Wartung

Der konsoleH-Modus stellt HTTP für den vorgeschalteten Webserver bereit. Klassisches DNS auf TCP/UDP 53, DoT auf TCP 853 und DoQ auf UDP 853 auf dem vServer belassen. Eingehende Firewalländerungen für Managed Server erfordern laut [Hetzner](https://docs.hetzner.com/de/managed/administration-on-konsoleh/managed-firewall/) eine autorisierte Supportanfrage. Eine Portfreigabe alleine startet keinen Listener. Externes HTTP/3 hängt vom HTTPS-Frontend ab. Für die optionalen QUIC-Upstreams sind zusätzlich das native npm-Modul und passende ausgehende UDP-Freigaben nötig.

**Ausgehendes DoT zu einem Upstream** wird direkt unter **Upstream-Server → DoT · TLS** eingerichtet. Dafür ist kein lokaler Listener erforderlich. `DOT_PORT` bei `KONSOLEH=1` weglassen, sonst verweigert Resolvia den Start. Für die Standardverbindung muss der Hosting-Nutzer den gewählten Upstream über TCP 853 erreichen. Bei Zeitüberschreitungen die Zieladresse und gegebenenfalls die ausgehende Firewallregel über eine autorisierte Supportanfrage in konsoleH prüfen lassen. [Hetzner-Portfreigaben unter 1024](https://docs.hetzner.com/de/managed/administration-on-konsoleh/openports/) erfordern einen Managed Server. Für DoT einen vom Anbieter unterstützten TLS-Hostnamen verwenden. Als Alternative steht DoH über HTTPS zur Verfügung.

**Eingehendes DoT von Endgeräten** erfordert einen eigenen TLS-Dienst. Der konsoleH-Webserver leitet HTTP an die App weiter. Für DoT einen separaten Namen verwenden, der ausschließlich auf DoT-fähige Knoten zeigt.

Vor Updates `.env`, `data/` und `.resolvia-updates/` sichern, soweit vorhanden. Das signierte Webupdate unter **Updates** prüfen und bestätigen. Beim Wechsel von 0.4.4 auf 0.4.5 noch einmal in konsoleH neu starten. Sobald 0.4.5 läuft, aktiviert Resolvia bestätigte Webupdates automatisch im selben Node.js-Prozess. Während des Neustarts kann der Dienst kurz nicht erreichbar sein. Anschließend wieder anmelden. Änderungen an der Basisinstallation und den Umgebungsvariablen benötigen weiterhin einen Neustart in konsoleH.


## Statistikdaten ab 0.4.3

Das Datenverzeichnis mit dem Unterordner `statistics` und dem darin enthaltenen Schlüssel sichern und beim Update beibehalten. Unter **Abfrageprotokoll → Aufbewahrung der Statistiken** auf dem Hauptserver die Fristen für Zähler und Upstreams, Clients und Domains getrennt einstellen. Standard sind 24 Stunden, möglich sind jeweils 1 bis 2160 Stunden. Kürzere Fristen entfernen ältere Daten. Beim ersten Umstieg von 0.4.2 gehen die bisherigen Statistikwerte im Arbeitsspeicher verloren. Ab 0.4.3 wird alle 30 Sekunden und beim regulären Stopp gespeichert.


## Einzelabfragen ab 0.4.4

Unter **Aufbewahrung** die Frist der Einzelabfragen und die Anzeigegröße einstellen. Die kürzeste Frist für Abfragen, Clients und Domains gilt für die Einträge. Standard sind 24 Stunden und 250 Zeilen pro Seite. Das lokale Datenverzeichnis mit dem SQLite-Protokoll und allen Schlüsseln beim Update beibehalten. Das Abfragevolumen bestimmt den Platzbedarf. Für den GitHub-Versionscheck ausgehendes HTTPS zu `raw.githubusercontent.com` erlauben.

Die Anwendung lädt neue signierte Pakete im Hintergrund. Unter **Updates** installieren.


## Cluster ab 0.4.5

Vor dem Upgrade die öffentlichen Freigaben auf dem Hauptserver prüfen. Erst die Replikate, dann den Hauptserver aktualisieren. Die Zugriffsmodi gelten nach dem Abgleich für alle Knoten mit passenden Anschlüssen. Unter **Aufbewahrung** die Fristen und die Seitengröße einstellen. Unter **Blocklisten** pro Liste 1 bis 720 Stunden wählen, standardmäßig 24 Stunden. 0 deaktiviert die Automatik. Replikate erhalten die Einstellungen und Listen vom Hauptserver. Sie zeigen dessen Failover-Konfiguration an. Für die Masterwahl ab 0.5.0 gelten die Hinweise unten.

## Automatische Masterwahl ab 0.5.0

Das integrierte DNS-Failover braucht einen über die Weboberfläche eingerichteten Cluster mit 3 bis 9 festen Mitgliedern. Die bisherige Automatik in der Webanwendung pausiert mit dem Update, bis die Wahl aktiviert und das Failover neu freigegeben ist. Ein separater Beobachter ist dann überflüssig.

1. Alle Datenverzeichnisse samt Schlüsseln und Umgebungsvariablen sichern. Erst die Replikate, dann den bisherigen Hauptserver aktualisieren. Alle Knoten brauchen bei der Einrichtung dieselbe Version, eine synchronisierte Uhr und je eine eigene feste HTTPS-Adresse in `PUBLIC_ORIGIN`. Die gemeinsame DoH-Domain muss auf allen Ziel-IP-Adressen mit gültigem TLS funktionieren.
2. Hinter Pangolin auf **jedem** festen Knotennamen die Pfade `POST /cluster/v1/quorum` und `POST /cluster/v1/stats` untereinander freigeben. Den Authorization-Header, Query-Parameter und den Body unverändert durchreichen. Keinen Browser-Login, Redirect oder Cache auf diesen Pfaden einsetzen. Wenn möglich auf die Quell-IP-Adressen der Knoten beschränken. Die Admin-API geschützt lassen. Bei großen Blocklisten das Body-Limit des Proxys und den freien Arbeitsspeicher prüfen. Für interne Verwaltungsadressen ist auf den beteiligten Knoten `CLUSTER_PRIVATE=1` nötig.
3. Externe Beobachter für die Domain stoppen. Offene Einladungen widerrufen. Auf dem bisherigen Hauptserver unter **Cluster → Automatische Masterwahl** die festen Adressen der Mitglieder prüfen und bestätigen. Zur Ersteinrichtung müssen alle erreichbar sein. Bei einer Unterbrechung die Verbindungen wiederherstellen und die automatische Wiederholung abwarten.
4. Unter **Cluster** auf jedem Knoten Master, Amtszeit, bestätigte Stimmen, Erreichbarkeit, Version und Konfigurationsstand prüfen. Am gewählten Master unter **DNS-Failover** die Vorschau einrichten, Ergebnisse prüfen und erst dann **Automatik** bestätigen. Ein bisher lokal gespeichertes Failover des Hauptservers wird pausiert übernommen.
5. Die Mitgliedschaft bleibt nach Aktivierung fest. Einladungen, Austritt, Widerruf und Auflösung sind in diesem Modus gesperrt. Pro Datenverzeichnis nur eine Instanz starten. Einen ausgefallenen Knoten mit seinem aktuellen persistenten Speicher und derselben Adresse zurückbringen. Bei dauerhaftem Verlust den restlichen Verbund vor einem Neuaufbau vollständig stoppen und isolieren. Keine ältere Sicherung eines einzelnen Wahlknotens in einen laufenden Verbund einspielen. Der Rückweg zum gesicherten klassischen Cluster setzt einen koordinierten Stopp aller Wahlknoten voraus und verliert spätere Änderungen.

Jedes Mitglied ist vertrauenswürdig zu betreiben. Der DoH-Hauptschlüssel des ursprünglichen Hauptservers, der Prüfschlüssel und die Hetzner-Zugangsdaten werden für die Übernahme verschlüsselt an alle Mitglieder übertragen. Passkeys, Admin-Passwörter, Listener, Zertifikate, DNS_CLIENTS, Cache-Inhalte und Protokolldaten bleiben lokal. Die Wahl speichert Amtszeit, Stimme und gemeinsame Stände in `DATA_DIR/quorum*.enc` mit `CLUSTER_STORAGE_SECRET` oder dem lokalen `quorum.key`. Die Listeninhalte liegen ab 0.8.0 in `blocklists.sqlite`. Sichere dazu auch `blocklists.key`. Wer Schlüssel und Daten besitzt, kann sie lesen. Alte lokale Dateien des klassischen Betriebs bleiben erhalten. Bei einem Sicherheitsvorfall Zugangsdaten rotieren.


## Clientnetze für DoH

Ab 0.5.2 gelten bestehende und neue Umschreibungen standardmäßig für private Netze. Für öffentliche Regeln ausdrücklich **Alle Clients** wählen. DNS-Regeln und LAN-Anzeigenamen werden im Cluster verteilt. Aktualisiere erst alle Knoten, bevor du dich auf die Einschränkungen verlässt.

Ohne `DOH_CLIENT_IP` bleiben netzbeschränkte Umschreibungen für DoH gesperrt. Auf einem direkt erreichbaren Node ohne Proxy und mit unveränderter Quelladresse kannst du `DOH_CLIENT_IP=direct` setzen. Hinter konsoleH, Pangolin oder anderen Proxys diesen Wert vermeiden. Wenn du der Quelle von X-Forwarded-For nicht sicher vertrauen kannst, lasse die Variable leer.

### Öffentliche Client-IP ab 0.8.2

Öffne die eigene Adresse des Knotens und wähle **Clients & Geräte → Geräte verbinden → Client-IP prüfen**. Vergleiche die erkannte IP mit der öffentlichen IP deines Geräts. Prüfe danach eine neue DoH-Abfrage im Abfrageprotokoll des Knotens. Browser und DNS-App können unterschiedliche Internetzugänge verwenden.

Bei `KONSOLEH=1` und einer Verbindung über einen Unix-Socket kannst du `DOH_CLIENT_IP=konsoleh` setzen. Eine bereits eingetragene einzelne Loopback-Adresse wie `127.0.0.1/32` aktiviert dieselbe Prüfung am Unix-Socket. Bei TCP gilt weiterhin die konfigurierte Liste vertrauenswürdiger Proxys. Nach Änderungen an Umgebungsvariablen starte die Node.js-Anwendung in konsoleH neu. Mit einer leeren Variable bleibt die Erkennung ausgeschaltet.

Der Node.js-Wrapper übergibt die Anfrage an Resolvia. Bei Passenger verwendet Resolvia das geschützte Adressfeld, sofern vorhanden. Andernfalls prüft es mit zwei eigenen Anfragen an `PUBLIC_ORIGIN/dns-query`, ob der Proxy den letzten Eintrag in `X-Forwarded-For` oder `X-Real-IP` selbst setzt. Verwende als `PUBLIC_ORIGIN` die individuelle Adresse dieses Knotens. Die Prüfung speichert das Ergebnis für 15 Minuten. Bis eine Quelle bestätigt ist, können Abfragen ohne IP erscheinen. Bei fehlender oder ungültiger Adresse bleibt die öffentliche IP unbekannt.

Die über den Unix-Socket erkannte IP dient ausschließlich der Statistik. Für interne DNS-Umschreibungen kannst du weiter Geräteschlüssel verwenden.

### Zweite Domain mit eigenem DoH-Wrapper

Wenn die gemeinsame Domain eine eigene Node.js-Anwendung startet, sieht der Zielknoten bei einer einfachen HTTPS-Weiterleitung die Adresse dieser Anwendung. Ab 0.8.4 kann der Wrapper die ursprüngliche Client-IP mit einem signierten Nachweis für jede Anfrage übermitteln.

1. Aktualisiere den Zielknoten auf mindestens 0.8.4. Verwende seine eigene HTTPS-Adresse als `PUBLIC_ORIGIN` und aktiviere die oben beschriebene IP-Erkennung am Unix-Socket.
2. Beide Anwendungen müssen unter demselben Hosting-Benutzer mit demselben privaten Home-Verzeichnis laufen. Der Wrapper legt dort einmalig eine Datei `.resolvia-relay-*.key` mit Modus `0600` an. Sie gehört weder ins Webverzeichnis noch in Git. Der Schlüssel ist unabhängig vom Cluster und von den Geräteschlüsseln.
3. Erstelle aus dem Projektverzeichnis die separate Startdatei mit `npx --yes esbuild@0.27.2 deploy/konsoleh/wrapper.mjs --bundle --platform=node --format=esm --packages=external --outfile=wrapper-084.mjs`.
4. Sichere die bisherige Startdatei. Lade die neue Datei in das Arbeitsverzeichnis der **gemeinsamen Domain**. Setze dort `PUBLIC_ORIGIN` auf die gemeinsame HTTPS-Adresse und `EDGE_NODES` auf die individuelle HTTPS-Adresse des lokalen Knotens. Die Beispielwerte in der Datei kannst du alternativ vor dem Hochladen ersetzen. Wähle die neue Datei als Skript und starte diese Anwendung neu.
5. Prüfe den direkten Zugang und die gemeinsame Domain mit demselben Gerät. Bis die Proxyprüfung abgeschlossen ist, kann „Wrapper konnte die Client-IP nicht bestätigen“ erscheinen. Siehst du danach die Server-IP, prüfe die beiden Startdateien, das gemeinsame Home-Verzeichnis und den Zielnamen. Zur Rückkehr wählst du die bisherige Startdatei.

Der Wrapper öffnet nur DoH. Er prüft die Adresse am ersten Zugang und ersetzt vom Client mitgeschickte Weiterleitungsangaben. Der Nachweis gilt für eine Anfrage und höchstens 15 Sekunden ab Ausstellung. Er ändert weder IP-Regeln noch die Zuordnung zu Clientnetzen.

## Optionale DNS-Zonen ab 0.5.3

Für PTR-Abfragen an eigene LAN-Server unter **DNS-Zonen** die Netzadresse oder ARPA-Zone und den zuständigen privaten DNS-Server eintragen. Jeder beteiligte Knoten benötigt eine Route zum Ziel und `ALLOW_PRIVATE_UPSTREAMS=1` in seiner Umgebung. Diese Freigabe erlaubt auch normale private Upstreams. Ein Managed Server ohne Route zum privaten DNS-Server kann dessen PTR-Einträge nicht abrufen. Erst alle Knoten aktualisieren. Einstellungen sind nach einmaliger Anmeldung ohne weitere Passwort- oder Passkey-Abfrage änderbar.
