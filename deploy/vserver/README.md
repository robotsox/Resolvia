# Resolvia 0.8.10 auf einem vServer

**Vor dem Update auf 0.8.0** solltest du jeden Knoten einzeln stoppen und sein vollständiges Datenverzeichnis samt Schlüsseln sowie die `.env` sichern. Bewahre die Sicherung außerhalb von `DATA_DIR` auf. Plane freien Platz für die neuen Datenbanken und den Domainindex ein. Beim ersten Start übernimmt Resolvia die Daten und entfernt alte Dateien automatisch. Für eine Rückkehr zu 0.7.9 brauchst du die passende Sicherung.

Für Linux auf x86-64 (AMD64), Docker Engine, Docker Compose ab 2.24.4 und OpenSSL. Das Paket verwendet das öffentliche Image `robotsox/resolvia:0.8.10`. Das Image wird direkt geladen. Auf dem Server werden weder Node.js noch ein GitHub-Zugang benötigt.

Für das vorhandene Docker-Netzwerk pangolin siehe [Pangolin](PANGOLIN.md). Bei einem Update von 0.2.0, 0.3.0, 0.4.0, 0.4.1, 0.4.2 oder 0.4.3 die vorhandene .env und das Volume behalten. Die neuen Compose-Dateien übernehmen, dann docker compose pull und docker compose up -d --wait ausführen.

## Temporäre Dateien für HTTP/3 und DoQ

Das Dateisystem bleibt mit `read_only: true` geschützt. Die Vorlage stellt `/tmp` als flüchtiges Dateisystem mit maximal 32 MiB bereit. Bestehende Compose-Dateien ohne diesen Eintrag funktionieren ab 0.5.15 ebenfalls. Wenn der temporäre Pfad nicht beschreibbar ist, verwendet Resolvia ein privates Verzeichnis im vorhandenen Datenvolume. Bei `EROFS` den Speicher des unter „Geprüft von“ genannten Knotens prüfen.

## Update mit vorhandenen Daten

Bei einem Cluster zuerst alle Replikate aktualisieren, dann den Hauptserver. Vor dem Import großer Listen die Versionen prüfen. Ab 0.4.1 sind bis zu 64 MiB pro Blockliste und insgesamt 2.000.000 Einträge möglich. Für die HaGeZi-Pro-Liste `https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/wildcard/pro-onlydomains.txt` verwenden.

Die bestehende .env, alle Schlüssel und das bisherige Volume sichern und beibehalten. Im bisherigen Compose-Verzeichnis den Image-Tag in compose.yaml auf `robotsox/resolvia:0.8.10` ändern. Kein neues Setup ausführen. Den Volume-Namen im Ergebnis von `docker compose config --volumes` und die Zuordnung in compose.yaml prüfen. Nie `down -v` verwenden.

```sh
docker compose config --quiet
docker compose pull resolvia
docker compose up -d --wait resolvia
docker compose ps
```

Unter **Passkeys** am festen Admin-Host einen Passkey registrieren. Die Protokollfreigaben unter **Geräte verbinden** gelten ab 0.4.5 im gesamten Cluster. Standardmäßig bleibt der öffentliche Zugriff aus. Bei Pangolin die zusätzliche Statistikregel für den Hauptserver aus [PANGOLIN.md](PANGOLIN.md) übernehmen.

## Erster Start

Das ZIP auf dem vServer in einen eigenen Ordner entpacken. Im Ordner mit `compose.yaml` ausführen.

```sh
sh setup.sh
docker compose config --quiet
docker compose pull
docker compose up -d --wait
docker compose ps
grep '^ADMIN_PASSWORD=' .env
```

Der Dienst ist zunächst nur auf dem vServer unter `127.0.0.1:3300` erreichbar. Auf dem eigenen Rechner einen Tunnel öffnen. Anmeldenamen und Serveradresse ersetzen.

```sh
ssh -N -L 3300:127.0.0.1:3300 benutzer@SERVER-IP
```

[Adminoberfläche öffnen](http://127.0.0.1:3300/#failover) und mit dem Passwort aus der .env des Servers anmelden. Der Tunnel kann parallel zur lokalen Resolvia-Instanz auf Port 3000 laufen. Für einen reinen Failover-Beobachter reicht dieser Betrieb. Die öffentliche DNS-Adresse wird erst mit HTTPS eingerichtet.

## Direkter Betrieb mit eigenem Zertifikat

1. Einen DNS-Eintrag für den gewählten Namen auf die Server-IP setzen. Ein gültiges Zertifikat samt vollständiger Kette als `certs/fullchain.pem` und den privaten Schlüssel als `certs/privkey.pem` bereitstellen. Beide müssen innerhalb des Ordners liegen und für die Container-UID 1000 lesbar sein. Den Schlüssel vor anderen Nutzern schützen. Beispiel für eine vorhandene Zertifikatsausstellung auf dem Host, als root ausführen.

```sh
install -d -m 750 -o root -g 1000 certs
install -m 644 /pfad/zur/fullchain.pem certs/fullchain.pem
install -m 640 -o root -g 1000 /pfad/zur/privkey.pem certs/privkey.pem
```

2. In `.env` die Zeile COMPOSE_FILE ersetzen und die folgenden Werte setzen. Die Beispiel-IP durch die tatsächliche öffentliche **Quelladresse des Clients** ersetzen. Mehrere zugelassene Adressen oder Netze mit Kommas trennen.

```dotenv
COMPOSE_FILE=compose.yaml:compose.tls.yaml
ADMIN_DOMAIN=dns.tl-systems.eu
DNS_CLIENTS=192.0.2.40/32
```

3. TCP und UDP 443 für HTTPS, DoH und HTTP/3 freigeben. Die Admin-Anmeldung ist dabei ebenfalls öffentlich erreichbar. TCP und UDP 853 für DoT und DoQ an der vorgeschalteten Firewall auf die erlaubten Clients begrenzen. DNS_CLIENTS wirkt auf 53 und 853. DoH verwendet Geräteschlüssel. Alle benötigten Ports müssen frei sein.

4. Optional für klassisches DNS die Zeile auf `COMPOSE_FILE=compose.yaml:compose.tls.yaml:compose.dns.yaml` ändern und `DNS_BIND_IP` auf eine direkt am Server konfigurierte IPv4 setzen. TCP und UDP 53 nur für erlaubte Clients freigeben. Der Port bleibt sonst geschlossen. Bei NAT oder einem Proxy die sichtbare Quelladresse kontrollieren.

5. Nach Änderungen an .env ausführen.

```sh
docker compose config --quiet
docker compose up -d --wait
docker compose ps
```

Die Oberfläche ist jetzt unter der eingestellten HTTPS-Adresse erreichbar. Im Menü **Geräte verbinden** DoH-Adressen erzeugen. Das Paket beschafft oder erneuert keine Zertifikate. Nach jeder Erneuerung die PEM-Dateien aktualisieren und `docker compose restart resolvia` ausführen. Die Zustandsprüfung im TLS-Modus erwartet ein öffentlich vertrauenswürdiges Zertifikat für ADMIN_DOMAIN.

## Vorhandener Reverse-Proxy auf dem Host

Bei einem bereits belegten Port 443 die Basisvariante mit `COMPOSE_FILE=compose.yaml` behalten und `PUBLIC_ORIGIN=https://dns.tl-systems.eu` anpassen. Den Proxy über HTTPS auf `http://127.0.0.1:3300` weiterleiten und den Authorization-Header durchreichen. DoH-Pfade enthalten Schlüssel und sollten aus Zugriffsprotokollen ausgenommen werden. In diesem Betrieb übernimmt der Proxy HTTP/3. DoT und DoQ sind ausgeschaltet.

## Cluster und Hetzner

Pro Knoten eine eigene .env erzeugen und einen festen ADMIN_DOMAIN wie `dns-1.tl-systems.eu` wählen. Bei Pangolin stattdessen PUBLIC_ORIGIN auf die vollständige externe HTTPS-Adresse des Knotens setzen. In **Cluster** auf dem Hauptserver den Cluster mit der gemeinsamen DoH-Adresse anlegen und für jeden weiteren Knoten eine gesonderte Einladung erstellen. Das Zertifikat jedes Knotens muss beide Namen abdecken. Auf jedem Replikat **Cluster beitreten** wählen, die feste Adresse des Hauptservers, den eingeladenen Namen und den Einmalcode eintragen. Alte Installationen mit CLUSTER_TOKEN oder CLUSTER_PRIMARY bleiben umgebungsgesteuert.

## Klassischen Cluster löschen oder verlassen

Vor dem Löschen alle Knoten auf mindestens 0.4.2 aktualisieren. DNS-Verteilung und Failover separat prüfen, da eine laufende Automatik aktiv bleibt. Am Hauptserver unter **Cluster → Cluster löschen** den Knotennamen eingeben, den Hinweis bestätigen. Die lokalen Einstellungen bleiben gespeichert. Replikate laden beim nächsten erfolgreichen Abgleich ihre jeweiligen Einstellungen von vor dem Beitritt. Offline-Knoten bei Bedarf mit **Cluster verlassen** trennen. Falls die Meldung über den Austritt den Hauptserver nicht erreicht, dort den Zugang manuell widerrufen. Für per Umgebung eingerichtete Cluster CLUSTER_PRIMARY und CLUSTER_TOKEN aus der Umgebung entfernen und die Container neu erstellen.

## Daten und Wartung

Die .env und das Volume `resolvia_vserver_data` getrennt sichern. FAILOVER_SECRET wird zum Entschlüsseln des Hetzner-Tokens benötigt. Bei einer Migration vor dem ersten Start RESOLVIA_VOLUME auf den bisherigen Volume-Namen setzen und die bisherigen Schlüssel übernehmen. Pro Volume nur eine Instanz betreiben. Mit `docker compose logs --tail=80 resolvia` Fehler ansehen. Mit `docker compose down` stoppen. Der Zusatz `-v` löscht das Volume.


## Statistikdaten ab 0.4.3

Das Datenverzeichnis mit dem Unterordner `statistics` und dem darin enthaltenen Schlüssel sichern und beim Update beibehalten. Unter **Abfrageprotokoll → Aufbewahrung der Statistiken** auf dem Hauptserver die Fristen für Zähler und Upstreams, Clients und Domains getrennt einstellen. Standard sind 24 Stunden, möglich sind jeweils 1 bis 2160 Stunden. Kürzere Fristen entfernen ältere Daten. Beim ersten Umstieg von 0.4.2 gehen die bisherigen Statistikwerte im Arbeitsspeicher verloren. Ab 0.4.3 wird alle 30 Sekunden und beim regulären Stopp gespeichert.


## Einzelabfragen ab 0.4.4

Unter **Aufbewahrung** die Frist der Einzelabfragen und die Anzeigegröße einstellen. Die kürzeste Frist für Abfragen, Clients und Domains gilt für die Einträge. Standard sind 24 Stunden und 250 Zeilen pro Seite. Das lokale Datenverzeichnis mit dem SQLite-Protokoll und allen Schlüsseln beim Update beibehalten. Das Abfragevolumen bestimmt den Platzbedarf. Für den GitHub-Versionscheck ausgehendes HTTPS zu `raw.githubusercontent.com` erlauben.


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

Bei Pangolin nur die tatsächlichen, festen IPs der vertrauenswürdigen Hops in `.env` eintragen, beispielsweise `DOH_CLIENT_IP=172.20.0.5/32`. Der äußerste Proxy muss den X-Forwarded-For-Header aus der Verbindung neu setzen oder die überprüfte Quelladresse rechts anhängen. Weitere vertrauenswürdige Proxys mit Komma trennen. Resolvia prüft die direkte Gegenstelle und wertet die Kette von rechts bis zur ersten nicht vertrauten Adresse aus. Keine ganzen gemeinsam genutzten Docker-Netze freigeben. Fehlt die Adresse oder ist die Kette nicht überprüfbar, bleiben eingeschränkte Regeln gesperrt.

In einer vorhandenen Compose-Datei unter `services.resolvia.environment` zusätzlich `DOH_CLIENT_IP: "${DOH_CLIENT_IP:-}"` eintragen. Die mitgelieferte compose.yaml enthält diese Zeile bereits. Anschließend `docker compose up -d --wait` ausführen. Die Freigabe mit einem echten LAN-Client und von außerhalb über Mobilfunk prüfen. Der interne Test simuliert nur die gewählte Quelladresse.

## Optionale DNS-Zonen ab 0.5.3

Für PTR-Abfragen an eigene LAN-Server unter **DNS-Zonen** die Netzadresse oder ARPA-Zone und den zuständigen privaten DNS-Server eintragen. Jeder beteiligte Knoten benötigt eine Route zum Ziel und `ALLOW_PRIVATE_UPSTREAMS=1` in seiner Umgebung. Diese Freigabe erlaubt auch normale private Upstreams. Bei einer älteren Compose-Datei unter `services.resolvia.environment` die Zeile `ALLOW_PRIVATE_UPSTREAMS: "${ALLOW_PRIVATE_UPSTREAMS:-0}"` ergänzen, die .env anpassen und den Container neu erstellen. Erst alle Knoten aktualisieren. Einstellungen sind nach einmaliger Anmeldung ohne weitere Passwort- oder Passkey-Abfrage änderbar.
