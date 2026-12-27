# Resolvia hinter Pangolin

Vorausgesetzt sind Docker Compose ab 2.24.4 und ein vorhandenes Docker-Netzwerk `pangolin`. Der Proxy oder der verwendete Newt-Connector muss dieses Netzwerk auf demselben Docker-Host erreichen können.

1. Bei bestehender Installation nur `compose.pangolin.yaml` neben die bisherige `compose.yaml` kopieren. Die .env und das Datenvolume behalten. Bei einer Neuinstallation im entpackten Ordner zuerst `sh setup.sh` ausführen.
2. In .env die vorhandene COMPOSE_FILE-Zeile ersetzen und PUBLIC_ORIGIN auf die von außen verwendete Admin-Adresse setzen. Pro Variable nur eine aktive Zeile verwenden.

```dotenv
COMPOSE_FILE=compose.yaml:compose.pangolin.yaml
PUBLIC_ORIGIN=https://dns-01.tl-systems.eu
DOH_ORIGIN=https://dns.tl-systems.eu
```

3. Im selben Verzeichnis auf dem vServer ausführen.

```sh
docker network inspect pangolin --format '{{range .Containers}}{{println .Name}}{{end}}'
docker compose config --quiet
docker compose up -d --wait
docker compose ps
```

4. In Pangolin je eine HTTP-Ressource für `dns-01.tl-systems.eu` und `dns.tl-systems.eu` mit externem HTTPS einrichten. Als Site auf demselben Host die lokale Site oder den mit dem Docker-Netz verbundenen Connector wählen. Intern das Ziel `http://resolvia:3300` verwenden. Jede Domain muss auf den Proxy zeigen. Den Pfad unverändert weiterleiten und den Authorization-Header erhalten. Bei einem Proxy auf einem anderen Host den dortigen Netzwerkzugriff über einen passenden Connector einrichten.
5. Die Pangolin-Anmeldung für das Dashboard beibehalten. Unter **Rules** für die benötigten DoH-Pfade jeweils **Bypass Auth** einrichten. Die [Pangolin-Regeln](https://docs.pangolin.net/manage/access-control/rules) prüfen jedes Pfadsegment einzeln.

| Beispiel | Pfadmuster in Pangolin |
| --- | --- |
| `/dns-query` | `dns-query` |
| `/dns-query/test` | `dns-query/*` |
| `/dns-query/test/handy` | `dns-query/*/*` |
| `/dns-query/test/handy/buero` | `dns-query/*/*/*` |

Für jede weitere benötigte Tiefe eine eigene Regel mit einem zusätzlichen `/*` anlegen. Resolvia selbst akzeptiert im öffentlichen Modus auch tiefere Unterpfade. Keine Ausnahmen für das Dashboard oder die Verwaltungs-API einrichten. Geräte-URLs enthalten Schlüssel, daher sensible Pfade aus den Proxy-Logs ausnehmen.

## Zugriff ab 0.4.0

Am festen Host `https://dns-01.tl-systems.eu` anmelden. Unter **Passkeys** einmal pro Admin-Host einen Passkey einrichten. Pangolins eigene Anmeldung bleibt separat. Keine Ausnahme für `api/passkey` einrichten. Für DNS ohne Token unter **Geräte verbinden** den Eintrag **DoH · HTTPS** auf **Öffentlich** stellen und bestätigen. Auf jedem Knoten wiederholen. Als Geräteadresse `https://dns.tl-systems.eu/dns-query` oder einen Unterpfad wie `https://dns.tl-systems.eu/dns-query/test/handy` verwenden. Auch verschachtelte Pfade unverändert durchreichen. Ein normaler Browseraufruf ohne DNS-Paket ergibt HTTP 400. Der DoH-Schalter gilt für alle auf diesen Prozess geleiteten Namen. Das externe HTTP/3 steuert Pangolin.

## Funktion prüfen

```sh
curl -i https://dns.tl-systems.eu/dns-query
```

Im Standardmodus ist ohne Schlüssel HTTP 403 mit der JSON-Meldung „Kein Zugriff“ von Resolvia zu erwarten. Eine Weiterleitung zur Pangolin-Anmeldung bedeutet, dass die Ausnahme fehlt. Ein 502 deutet auf ein Problem mit dem Ziel oder Netzwerk hin. Bei öffentlichem DoH ergibt der Aufruf ohne DNS-Frage HTTP 400. Eine echte A-Abfrage sollte HTTP 200 und application/dns-message liefern.

```sh
for path in dns-query dns-query/test dns-query/test/handy; do
  curl -sS -o /dev/null -w "$path %{http_code} %{content_type}\n" \
    "https://dns.tl-systems.eu/$path?dns=AAABAAABAAAAAAAAB2V4YW1wbGUDb3JnAAABAAE"
done
```

## Cluster und Protokolle

Bei getrennten Namen PUBLIC_ORIGIN auf die feste Adminadresse des Knotens setzen, etwa `https://dns-01.tl-systems.eu`, und DOH_ORIGIN auf `https://dns.tl-systems.eu`. Beide Namen müssen zum passenden Ziel führen. Auf der festen Hauptserver-Ressource unter **Rules** für die vier exakten Pfade `cluster/v1/join` (POST, einmaliger Beitritt), `cluster/v1/settings` (GET, laufende Synchronisierung), `cluster/v1/stats` (POST, Dashboard) und `cluster/v1/leave` (POST, eigener Austritt) den interaktiven Login ausnehmen. Diese Pfade möglichst auf die Quelladressen der Replikate beschränken. Den Authorization-Header unverändert durchreichen. Resolvia prüft für den Beitritt den Einmalcode und danach einen eigenen Schlüssel je Knoten. Die Verwaltungs-API unter `/api/` weiter schützen. Jede bei Hetzner überwachte IP muss die gemeinsame DoH-Domain per HTTPS für den jeweiligen einzelnen Knoten bedienen. Ein einzelner gemeinsamer Proxy bleibt ein möglicher Ausfallpunkt.

Diese Variante veröffentlicht keine Host-Ports für Resolvia. Der Proxy übernimmt TLS und gegebenenfalls HTTP/3. Klassisches DNS, DoT und DoQ brauchen separate TCP-/UDP-Listener und sind hier ausgeschaltet. Die Dateien compose.tls.yaml und compose.dns.yaml sind für den direkten Betrieb vorgesehen.

Für direkte DNS-Ports neben Pangolin optional `compose.dot-doq.yaml` für TCP/UDP 853 und/oder `compose.dns.yaml` für TCP/UDP 53 anhängen. Vorher DNS_BIND_IP und DNS_CLIENTS wie in [der vServer-Anleitung](README.md) setzen. Für 853 zusätzlich Zertifikat und Schlüssel für den DNS-Namen wie dort beschrieben bereitstellen. Die Host-Firewall separat konfigurieren. Die folgenden Werte schalten beide Portpaare hinzu.

```dotenv
COMPOSE_FILE=compose.yaml:compose.pangolin.yaml:compose.dot-doq.yaml:compose.dns.yaml
```

[Netzwerk in Docker Compose](https://docs.docker.com/compose/how-tos/networking/) · [Pangolin-Netzwerk](https://docs.pangolin.net/self-host/dns-and-networking) · [Pangolin-Regeln](https://docs.pangolin.net/manage/access-control/rules)

## Automatische Masterwahl ab 0.5.0

Das integrierte DNS-Failover braucht einen über die Weboberfläche eingerichteten Cluster mit 3 bis 9 festen Mitgliedern. Die bisherige Automatik in der Webanwendung pausiert mit dem Update, bis die Wahl aktiviert und das Failover neu freigegeben ist. Ein separater Beobachter ist dann überflüssig.

1. Alle Datenverzeichnisse samt Schlüsseln und Umgebungsvariablen sichern. Erst die Replikate, dann den bisherigen Hauptserver aktualisieren. Alle Knoten brauchen bei der Einrichtung dieselbe Version, eine synchronisierte Uhr und je eine eigene feste HTTPS-Adresse in `PUBLIC_ORIGIN`. Die gemeinsame DoH-Domain muss auf allen Ziel-IP-Adressen mit gültigem TLS funktionieren.
2. Hinter Pangolin auf **jedem** festen Knotennamen die Pfade `POST /cluster/v1/quorum` und `POST /cluster/v1/stats` untereinander freigeben. Den Authorization-Header, Query-Parameter und den Body unverändert durchreichen. Keinen Browser-Login, Redirect oder Cache auf diesen Pfaden einsetzen. Wenn möglich auf die Quell-IP-Adressen der Knoten beschränken. Die Admin-API geschützt lassen. Bei großen Blocklisten das Body-Limit des Proxys und den freien Arbeitsspeicher prüfen. Für interne Verwaltungsadressen ist auf den beteiligten Knoten `CLUSTER_PRIVATE=1` nötig.
3. Externe Beobachter für die Domain stoppen. Offene Einladungen widerrufen. Auf dem bisherigen Hauptserver unter **Cluster → Automatische Masterwahl** die festen Adressen der Mitglieder prüfen und bestätigen. Zur Ersteinrichtung müssen alle erreichbar sein. Bei einer Unterbrechung die Verbindungen wiederherstellen und die automatische Wiederholung abwarten.
4. Unter **Cluster** auf jedem Knoten Master, Amtszeit, bestätigte Stimmen, Erreichbarkeit, Version und Konfigurationsstand prüfen. Am gewählten Master unter **DNS-Failover** die Vorschau einrichten, Ergebnisse prüfen und erst dann **Automatik** bestätigen. Ein bisher lokal gespeichertes Failover des Hauptservers wird pausiert übernommen.
5. Die Mitgliedschaft bleibt nach Aktivierung fest. Einladungen, Austritt, Widerruf und Auflösung sind in diesem Modus gesperrt. Pro Datenverzeichnis nur eine Instanz starten. Einen ausgefallenen Knoten mit seinem aktuellen persistenten Speicher und derselben Adresse zurückbringen. Bei dauerhaftem Verlust den restlichen Verbund vor einem Neuaufbau vollständig stoppen und isolieren. Keine ältere Sicherung eines einzelnen Wahlknotens in einen laufenden Verbund einspielen. Der Rückweg zum gesicherten klassischen Cluster setzt einen koordinierten Stopp aller Wahlknoten voraus und verliert spätere Änderungen.

Jedes Mitglied ist vertrauenswürdig zu betreiben. Der DoH-Hauptschlüssel des ursprünglichen Hauptservers, der Prüfschlüssel und die Hetzner-Zugangsdaten werden für die Übernahme verschlüsselt an alle Mitglieder übertragen. Passkeys, Admin-Passwörter, Listener, Zertifikate, DNS_CLIENTS, Cache-Inhalte und Protokolldaten bleiben lokal. Die Wahl speichert Amtszeit, Stimme und gemeinsame Stände in `DATA_DIR/quorum*.enc` mit `CLUSTER_STORAGE_SECRET` oder dem lokalen `quorum.key`. Wer Schlüssel und Daten besitzt, kann sie lesen. Alte lokale Dateien des klassischen Betriebs bleiben erhalten. Bei einem Sicherheitsvorfall Zugangsdaten rotieren.


## Clientnetze für DoH

Ab 0.5.2 gelten bestehende und neue Umschreibungen standardmäßig für private Netze. Für öffentliche Regeln ausdrücklich **Alle Clients** wählen. DNS-Regeln und LAN-Anzeigenamen werden im Cluster verteilt. Aktualisiere erst alle Knoten, bevor du dich auf die Einschränkungen verlässt.

Ab 0.7.2 kannst du unter **DNS-Umschreibungen → Freigabe → Einzelne Clients** ein Gerät mit eigenem DoH-Schlüssel auswählen. Dafür brauchst du keine Client-IP. Wenn mehrere Geräte dieselbe IP nutzen, wähle nur die gewünschten Schlüssel.

Ohne `DOH_CLIENT_IP` bleiben netzbeschränkte Umschreibungen für DoH gesperrt. Auf einem direkt erreichbaren Node ohne Proxy und mit unveränderter Quelladresse kannst du `DOH_CLIENT_IP=direct` setzen. Hinter konsoleH, Pangolin oder anderen Proxys diesen Wert vermeiden. Wenn du der Quelle von X-Forwarded-For nicht sicher vertrauen kannst, lasse die Variable leer.

Bei Pangolin nur die tatsächlichen, festen IPs der vertrauenswürdigen Hops in `.env` eintragen, beispielsweise `DOH_CLIENT_IP=172.20.0.5/32`. Der äußerste Proxy muss den X-Forwarded-For-Header aus der Verbindung neu setzen oder die überprüfte Quelladresse rechts anhängen. Weitere vertrauenswürdige Proxys mit Komma trennen. Resolvia prüft die direkte Gegenstelle und wertet die Kette von rechts bis zur ersten nicht vertrauten Adresse aus. Keine ganzen gemeinsam genutzten Docker-Netze freigeben. Fehlt die Adresse oder ist die Kette nicht überprüfbar, bleiben IP- und Netzfreigaben gesperrt.

In einer vorhandenen Compose-Datei unter `services.resolvia.environment` zusätzlich `DOH_CLIENT_IP: "${DOH_CLIENT_IP:-}"` eintragen. Die mitgelieferte compose.yaml enthält diese Zeile bereits. Anschließend `docker compose up -d --wait` ausführen. Die Freigabe mit einem echten LAN-Client und von außerhalb über Mobilfunk prüfen. Der interne Test simuliert nur die gewählte Quelladresse.

## Optionale DNS-Zonen ab 0.5.3

Für PTR-Abfragen an eigene LAN-Server unter **DNS-Zonen** die Netzadresse oder ARPA-Zone und den zuständigen privaten DNS-Server eintragen. Jeder beteiligte Knoten benötigt eine Route zum Ziel und `ALLOW_PRIVATE_UPSTREAMS=1` in seiner Umgebung. Diese Freigabe erlaubt auch normale private Upstreams. Bei einer älteren Compose-Datei unter `services.resolvia.environment` die Zeile `ALLOW_PRIVATE_UPSTREAMS: "${ALLOW_PRIVATE_UPSTREAMS:-0}"` ergänzen, die .env anpassen und den Container neu erstellen. Erst alle Knoten aktualisieren. Einstellungen sind nach einmaliger Anmeldung ohne weitere Passwort- oder Passkey-Abfrage änderbar.
