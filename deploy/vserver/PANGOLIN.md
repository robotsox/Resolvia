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
