#!/usr/bin/env bash
# Roda a suíte de contrato do storage contra Postgres 17 e MySQL 8.4 reais (Docker),
# em portas aleatórias. Os contêineres são removidos ao final, mesmo em caso de erro.
set -euo pipefail
cd "$(dirname "$0")/.."

PG_IMAGE="postgres:17-alpine"
MYSQL_IMAGE="mysql:8.4"
SUFFIX="$$-$RANDOM"
PG_NAME="radar-test-pg-$SUFFIX"
MYSQL_NAME="radar-test-mysql-$SUFFIX"
PASS="radar-test"

cleanup() { docker rm -f "$PG_NAME" "$MYSQL_NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker run -d --name "$PG_NAME" -p 127.0.0.1::5432 -e POSTGRES_PASSWORD="$PASS" "$PG_IMAGE" >/dev/null
docker run -d --name "$MYSQL_NAME" -p 127.0.0.1::3306 -e MYSQL_ROOT_PASSWORD="$PASS" "$MYSQL_IMAGE" >/dev/null

port() { docker port "$1" "$2/tcp" | head -n1 | sed 's/.*://'; }
PG_PORT=$(port "$PG_NAME" 5432)
MYSQL_PORT=$(port "$MYSQL_NAME" 3306)

echo "Aguardando Postgres (:$PG_PORT)..."
for _ in $(seq 1 60); do
  docker exec "$PG_NAME" pg_isready -U postgres -h 127.0.0.1 >/dev/null 2>&1 && break
  sleep 1
done
echo "Aguardando MySQL (:$MYSQL_PORT)..."
for _ in $(seq 1 120); do
  docker exec "$MYSQL_NAME" mysqladmin ping -h 127.0.0.1 -uroot -p"$PASS" --silent >/dev/null 2>&1 && break
  sleep 1
done
# O MySQL reinicia uma vez depois da inicialização: confirma que respondeu de fato.
sleep 3
docker exec "$MYSQL_NAME" mysqladmin ping -h 127.0.0.1 -uroot -p"$PASS" --silent >/dev/null

export RADAR_TEST_PG_URL="postgres://postgres:$PASS@127.0.0.1:$PG_PORT/postgres"
export RADAR_TEST_MYSQL_URL="mysql://root:$PASS@127.0.0.1:$MYSQL_PORT/mysql"

pnpm vitest run packages/storage-sql "$@"
