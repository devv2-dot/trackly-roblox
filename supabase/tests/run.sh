#!/usr/bin/env bash
# Lance tous les tests SQL sur une base PostgreSQL jetable.
# Usage : PGHOST=... PGPORT=... PGUSER=postgres ./supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/.."
psql -q -d postgres -c "drop database if exists trackly_test" -c "create database trackly_test"
psql -q -d trackly_test -v ON_ERROR_STOP=1 -f tests/00_supabase_stub.sql
for f in migrations/*.sql; do case "$f" in *scheduled_collect*) continue;; esac; psql -q -d trackly_test -v ON_ERROR_STOP=1 -f "$f"; done
psql -q -d trackly_test -v ON_ERROR_STOP=1 -f tests/01_security_tests.sql | tail -3
psql -q -d trackly_test -v ON_ERROR_STOP=1 -f tests/02_analytics_tests.sql
psql -q -d trackly_test -v ON_ERROR_STOP=1 -f tests/03_rpc_tests.sql
