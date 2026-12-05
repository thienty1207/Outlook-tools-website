#!/bin/sh
set -eu

read_secret() {
  variable_name="$1"
  secret_path="$2"
  if [ ! -r "$secret_path" ]; then
    printf '%s\n' "Required runtime secret is unavailable." >&2
    exit 1
  fi
  secret_value="$(cat "$secret_path")"
  if [ -z "$secret_value" ]; then
    printf '%s\n' "Required runtime secret is empty." >&2
    exit 1
  fi
  export "$variable_name=$secret_value"
  unset secret_value
}

case "${1:-serve}" in
  serve)
    read_secret DATABASE_URL /run/secrets/brt_database_url
    read_secret AUTH_SECRET /run/secrets/brt_auth_secret
    exec bun run start
    ;;
  migrate)
    read_secret DATABASE_URL /run/secrets/brt_database_url
    read_secret MIGRATION_DATABASE_URL /run/secrets/brt_migration_database_url
    exec bun run --filter @brt/db migrate
    ;;
  provision-admin)
    read_secret DATABASE_URL /run/secrets/brt_database_url
    read_secret AUTH_SECRET /run/secrets/brt_auth_secret
    exec bun run --filter @brt/api auth:provision-initial-admin
    ;;
  *)
    exec "$@"
    ;;
esac
