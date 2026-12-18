#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
if [ -e .env ] || [ -L .env ]; then
  echo 'Die vorhandene .env bleibt unverändert.' >&2
  exit 1
fi
command -v openssl >/dev/null || { echo 'OpenSSL fehlt.' >&2; exit 1; }
password=$(openssl rand -hex 24)
doh=$(openssl rand -hex 32)
secret=$(openssl rand -hex 32)
cluster_secret=$(openssl rand -hex 32)
set -C
cat > .env <<CONFIG
COMPOSE_FILE=compose.yaml
ADMIN_PASSWORD=$password
DOH_TOKEN=$doh
FAILOVER_SECRET=$secret
CLUSTER_STORAGE_SECRET=$cluster_secret
NODE_NAME=dns-1
# Für einen bereits vorhandenen HTTPS-Reverse-Proxy auf dem Host
# PUBLIC_ORIGIN=https://dns.tl-systems.eu
# Für direktes TLS mit compose.tls.yaml
# ADMIN_DOMAIN=dns.tl-systems.eu
# DNS_CLIENTS=192.0.2.40/32
# Für optionales klassisches DNS mit compose.dns.yaml
# DNS_BIND_IP=192.0.2.10
# Optionale Vorgaben für die Cluster-Oberfläche
# DOH_ORIGIN=https://dns.tl-systems.eu
# Nur für den früheren Betrieb per Umgebungsvariablen
# CLUSTER_TOKEN=
# CLUSTER_PRIMARY=https://dns-1.tl-systems.eu
# Für ein bereits vorhandenes Volume
# RESOLVIA_VOLUME=resolvia_vserver_data
CONFIG
echo 'Zugangsdaten lokal in .env erzeugt. Admin-Passwort mit grep ^ADMIN_PASSWORD= .env anzeigen.'
