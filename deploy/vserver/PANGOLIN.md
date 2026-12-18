# Resolvia hinter Pangolin

Vorausgesetzt sind Docker Compose ab 2.24.4 und ein vorhandenes Docker-Netzwerk `pangolin`. Der Proxy oder der verwendete Newt-Connector muss dieses Netzwerk auf demselben Docker-Host erreichen können.

1. Bei bestehender Installation nur `compose.pangolin.yaml` neben die bisherige `compose.yaml` kopieren. Die .env und das Datenvolume behalten. Bei einer Neuinstallation im entpackten Ordner zuerst `sh setup.sh` ausführen.
2. In .env die vorhandene COMPOSE_FILE-Zeile ersetzen und PUBLIC_ORIGIN auf die von außen verwendete Admin-Adresse setzen. Pro Variable nur eine aktive Zeile verwenden.

```dotenv
COMPOSE_FILE=compose.yaml:compose.pangolin.yaml
PUBLIC_ORIGIN=https://dns.tl-systems.eu
```

3. Im selben Verzeichnis auf dem vServer ausführen.

```sh
docker network inspect pangolin --format '{{range .Containers}}{{println .Name}}{{end}}'
docker compose config --quiet
docker compose up -d --wait
docker compose ps
```

4. In Pangolin eine öffentliche HTTP-Ressource für `dns.tl-systems.eu` mit externem HTTPS einrichten. Als Site auf demselben Host die lokale Site oder den mit dem Docker-Netz verbundenen Connector wählen. Intern das Ziel `http://resolvia:3300` verwenden. Die Domain muss auf den Proxy zeigen. Den Pfad unverändert weiterleiten und den Authorization-Header erhalten. Bei einem Proxy auf einem anderen Host den dortigen Netzwerkzugriff über einen passenden Connector einrichten.
5. Die Pangolin-Anmeldung für das Dashboard beibehalten. Unter **Rules** nur für die Pfadmuster `dns-query` und `dns-query/*` **Bypass Auth** einrichten. Resolvia prüft weiterhin den DoH-Schlüssel. Keine Ausnahmen für `api/*` einrichten. Geräte-URLs enthalten Schlüssel, daher sensible Pfade aus den Proxy-Logs ausnehmen.

## Funktion prüfen

```sh
curl -i https://dns.tl-systems.eu/dns-query
```

Ohne Schlüssel ist HTTP 403 mit der JSON-Meldung „Kein Zugriff“ von Resolvia zu erwarten. Eine Weiterleitung zur Pangolin-Anmeldung bedeutet, dass die Ausnahme fehlt. Ein 502 deutet auf ein Problem mit dem Ziel oder Netzwerk hin.

## Cluster und Protokolle

Bei getrennten Namen PUBLIC_ORIGIN auf die feste Adminadresse des Knotens setzen, etwa `https://dns-1.tl-systems.eu`, und DOH_ORIGIN auf `https://dns.tl-systems.eu`. Beide Namen müssen zum passenden Ziel führen. Auf der festen Hauptserver-Ressource unter **Rules** für die beiden exakten Pfade `cluster/v1/join` (POST, einmaliger Beitritt) und `cluster/v1/settings` (GET, laufende Synchronisierung) den interaktiven Login ausnehmen. Diese Pfade möglichst auf die Quelladressen der Replikate beschränken. Den Authorization-Header unverändert durchreichen. Resolvia prüft für den Beitritt den Einmalcode und danach einen eigenen Schlüssel je Knoten. Die Verwaltungs-API unter `/api/` weiter schützen. Jede bei Hetzner überwachte IP muss die gemeinsame DoH-Domain per HTTPS für den jeweiligen einzelnen Knoten bedienen. Ein einzelner gemeinsamer Proxy bleibt ein möglicher Ausfallpunkt.

Diese Variante veröffentlicht keine Host-Ports für Resolvia. Der Proxy übernimmt TLS und gegebenenfalls HTTP/3. Klassisches DNS, DoT und DoQ brauchen separate TCP-/UDP-Listener und sind hier ausgeschaltet. Die Dateien compose.tls.yaml und compose.dns.yaml sind für den direkten Betrieb vorgesehen.

[Netzwerk in Docker Compose](https://docs.docker.com/compose/how-tos/networking/) · [Pangolin-Netzwerk](https://docs.pangolin.net/self-host/dns-and-networking) · [Pangolin-Regeln](https://docs.pangolin.net/manage/access-control/rules)
