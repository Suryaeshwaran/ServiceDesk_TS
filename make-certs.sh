#!/usr/bin/env bash
# Creates the HTTPS certificate for the ServiceDesk server (IP address access).
#   ./make-certs.sh <server-ip> [more-ips]
# First run also creates a private "ServiceDesk Local CA". Install certs/ca.crt once
# on every PC that uses the app; after that, new server certificates (for example
# after an IP change) are trusted automatically. Keep certs/ca.key private.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"
[ "$#" -ge 1 ] || { echo "Usage: $0 <server-ip> [more-ips]"; exit 1; }

umask 077
mkdir -p certs
cd certs

if [ ! -f ca.key ]; then
  echo "Creating the local CA (20 years)..."
  openssl genrsa -out ca.key 4096
  openssl req -x509 -new -key ca.key -sha256 -days 7300 \
    -subj "/CN=ServiceDesk Local CA" -out ca.crt
fi

SAN="IP:127.0.0.1"
for ip in "$@"; do SAN="$SAN,IP:$ip"; done

CERT_DAYS="${CERT_DAYS:-3650}"   # server certificate: 10 years (must stay shorter than the CA)
echo "Creating the server certificate ($CERT_DAYS days) for: $SAN"
openssl genrsa -out server.key 2048
openssl req -new -key server.key -subj "/CN=ServiceDesk" -out server.csr
printf 'subjectAltName=%s\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n' "$SAN" > server.ext
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
  -out server.crt -days "$CERT_DAYS" -sha256 -extfile server.ext
rm -f server.csr server.ext

chmod 644 ca.crt server.crt
chmod 600 ca.key server.key
echo
echo "Done. Files in $(pwd):"
ls -l ca.crt server.crt server.key
echo "Server certificate expires: $(openssl x509 -in server.crt -noout -enddate | cut -d= -f2)"
