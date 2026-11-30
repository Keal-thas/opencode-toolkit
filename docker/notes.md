# Docker dev/test sandbox — working notes

`Dockerfile` + `docker-compose.yml` + the two shared-fixture files (`docker-compose.oracle.yml`, `docker-compose.loki.yml`), all in `docker/`, give a local, isolated container for exercising this repo's prompt/plugins against a real `opencode` install, without touching the host's own opencode config or trusting an all-permission agent with anything outside the container.

## Launching it

The `oracle`/`loki` fixtures are machine-wide external resources, started separately from the sandbox (see "Oracle test instance" and "Loki test instance" below). Bring them up once, then launch the sandbox:

```sh
docker compose -f docker/docker-compose.oracle.yml up -d --wait
docker compose -f docker/docker-compose.loki.yml up -d
```

The sandbox itself always goes through `docker/dev.sh`, not `docker compose` directly — it isolates each worktree's Compose project so two worktrees running the sandbox at the same time never collide (see "Per-worktree isolation" below). Run from the repo root:

```sh
docker/dev.sh run --rm opencode-dev
```

Drops you into an interactive bash shell as the container's `dev` user. Each invocation creates a fresh container and destroys it on exit (`--rm`) — fine, since nothing that matters lives in the container's writable layer (see below).

For one long-lived container to `exec` into repeatedly instead: `docker/dev.sh up -d`, then `docker/dev.sh exec opencode-dev bash`.

## Per-worktree isolation

`docker/dev.sh` hashes the calling worktree's absolute path into `COMPOSE_PROJECT_NAME` before invoking `docker compose -f docker/docker-compose.yml`, so Compose auto-derives distinct project/network/container names per worktree (`docker-compose.yml` has no top-level `name:`/`container_name:`, which is what makes the auto-derivation collision-free). Verified live — see [docs/lessons-learned.md](../docs/lessons-learned.md). No locking needed within a single worktree either: concurrent `docker/dev.sh run` calls from the *same* worktree are already safe.

The image tag (`opencode-toolkit-dev:latest`) stays fixed and global on purpose, unlike the container name — rebuilding the multi-GB toolchain per worktree would be wasteful, and it doesn't depend on worktree identity. Known residual risk from that: see TODO.md's build-race item.

## What actually persists, and where

- **Nothing in `~/.config/opencode`/`~/.local/share/opencode` persists across containers** — no named volumes for these. They live entirely in the container's own writable layer and reset with it on every `--rm`. `entrypoint.sh` (re)generates `opencode.jsonc` fresh on every start instead (see "Verifying the system-prompt override" below).
- **The project directory persists via a live bind mount** — `docker-compose.yml` bind-mounts the repo root to `/home/dev/project`: edits to `deploy/system-prompt.txt` on the Mac host show up immediately, no rebuild. Plugins under `plugins/` aren't part of that mount, though — they load as published npm packages by bare name (see "Plugin loading" below), so a newly published version needs no rebuild either.
- **`oracle`'s data persists in its own volume**, in its own compose project — see "Oracle test instance" below.
- **Does NOT persist** — anything else written inside the container (files elsewhere in `/home/dev/`, an ad-hoc `apt-get install`, other scratch state) — lives in the writable layer, wiped the moment `--rm` destroys it.

## Container user

Runs as `dev` (uid/gid 1000 by default, overridable via the `UID`/`GID` build args) — a plain Linux user created in the `Dockerfile`, unrelated to any Docker Hub/registry account.

## Dockerfile gotchas, if rewriting it from scratch

- `node:22-bookworm` already ships a `node` user/group at uid/gid 1000 — collides with creating `dev` at the same default IDs. Fixed by dropping the unused `node` user/group first.
- Everything the `dev` user needs to write to at runtime (`~/.config/opencode`, `~/.local/share/opencode`) is created and `chown`'d at build time now, not fixed up by the entrypoint at container start — there's no volume that would reset that ownership anymore.

## Plugin loading

Every plugin under `plugins/` is a published npm package (`@kealthas-dev/opencode-<name>`), listed in `opencode.jsonc`'s `plugins` as `<package>@latest`; opencode installs it itself and caches it. The sandbox's generated config loads none: `tests/integration/plugins.test.mjs` loads them from the repo as local directories, which resolve through each package's `exports`. `opencode plugin list` shows what loaded; right after the background service starts it can still be empty. Installing from npm needs outbound network access, and nothing persists across containers (see "What actually persists" above).

## opencode version

The image always installs the newest `@opencode/cli` (`@latest` in the `Dockerfile`), and `docker-compose.yml` builds it with `no_cache: true` so every `docker/dev.sh build` (which `tests/run-all.sh` runs first) fetches whatever is current, Chromium and the rest included. The price is a full rebuild each time; the gain is no version to look up or bump.

## Base image Node version

`FROM node:22-bookworm` — needed for native `.ts` support (runs type-annotated files directly, no flag, no transpile step) that `plugins/`'s TypeScript relies on. If a future plugin needs TS syntax that isn't purely type-erasable (enums, `namespace`, parameter-property shorthand), that still needs an actual transpile step — Node's type-stripping only erases annotations. History and an unrelated `node --test` regression the last version bump surfaced: [docs/lessons-learned.md](../docs/lessons-learned.md).

## Oracle test instance, for exercising cli/oracle/

Lives in its own compose file/project, `docker/docker-compose.oracle.yml` (fixed project name `opencode-toolkit-oracle`), separate from `docker-compose.yml`'s per-worktree one — it's a genuinely shared, read-mostly test fixture, not per-worktree state, and would be forced into per-worktree isolation if it stayed in the same file (see "Per-worktree isolation" above) — and it has to stay a singleton because one `oracle` instance uses ~2 GiB RAM (measured), so a copy per worktree would exhaust memory. `oracle` (image `gvenzl/oracle-free`, version pinned via `ORACLE_FREE_VERSION` in `docker/.env` so a rebuild reproduces the same fixture) gives `cli/oracle/` a real Oracle instance to test against.

Start it manually — it's a machine-wide fixture independent of the per-worktree sandbox, so it stays up across worktrees and `run --rm` sessions:

```sh
docker compose -f docker/docker-compose.oracle.yml up -d --wait
```

`--wait` blocks until its healthcheck passes. First-time init takes ~10 seconds (measured against `23.26.3-slim`) and only happens once — the `oracle-data` volume persists it; once warm, later starts are `healthy` within seconds. Stop it explicitly with `docker compose -f docker/docker-compose.oracle.yml down`.

Reachable from `opencode-dev` as `oracle:1521/FREEPDB1` via Compose service-name DNS, even across the two separate compose projects — `docker-compose.yml` joins `docker-compose.oracle.yml`'s network as `external: true` (both declare the same fixed network name), and DNS resolution works per-network, not per-project. `opencode-dev`'s `environment` block pre-wires `ORACLE_CONNECT_STRING`/`ORACLE_USER`/`ORACLE_PASSWORD`; since the server itself is config-file-driven, not env-var-driven (see its README's Configuration section), `entrypoint.sh` turns these into `~/.config/kealthas-dev/opencode-oracle-query/config.json` at container start, so `cd cli/oracle && npm install && npm run build && npm start` just works with zero setup. Credentials (`ORACLE_APP_USER`/`ORACLE_APP_USER_PASSWORD` in `docker/.env`) are throwaway sandbox fixtures, never exposed outside this docker network.

## Loki test instance, for exercising cli/loki/

Same shared-fixture shape as the Oracle section above: its own compose file/project, `docker/docker-compose.loki.yml` (fixed project name `opencode-toolkit-loki`), separate from `docker-compose.yml`'s per-worktree one. `loki` (image `grafana/loki`, version pinned via `LOKI_VERSION` in `docker/.env`, same reasoning as `ORACLE_FREE_VERSION` — pins the *sandbox's test instance* only, not a requirement `cli/loki/src/server.ts` itself imposes, since the Loki HTTP query API it calls has been stable across 2.x/3.x) gives `cli/loki/` a real Loki instance to test against. Runs with its stock default config (`auth_enabled: false`, filesystem storage) — no mounted config file needed, confirmed by reading the image's real upstream `cmd/loki/loki-docker-config.yaml` rather than assumed.

Start it manually, same as `oracle`:

```sh
docker compose -f docker/docker-compose.loki.yml up -d
```

No `--wait` here: `loki`'s official image is built `FROM gcr.io/distroless/static:nonroot` (confirmed from its real upstream `cmd/loki/Dockerfile`) — no shell, `wget`, or `curl` inside the container, so it can't run a Docker `HEALTHCHECK` the way `gvenzl/oracle-free` does. Loki has no slow first-time DB init, so it's ready within a second of `up -d`.

First-time init is effectively instant (no schema/DB bootstrap) — the `loki-data` volume (in `docker-compose.loki.yml`'s own project) still persists ingested test data across container restarts, same pattern as `oracle-data`. `loki` keeps running after a `run --rm opencode-dev` session exits, and across every worktree — stop it explicitly with `docker compose -f docker/docker-compose.loki.yml down`.

Reachable from `opencode-dev` as `loki:3100`, same `external: true` shared-network join as the Oracle fixture above. `opencode-dev`'s `environment` block pre-wires `LOKI_BASE_URL=http://loki:3100`; since the server is config-file-driven (see its README's Configuration section), `entrypoint.sh` turns this into `~/.config/kealthas-dev/opencode-loki-query/config.json` at container start, so `cd cli/loki && npm install && npm run build && npm start` just works with zero setup. No credentials needed — the sandbox's `loki` runs unauthenticated, matching `cli/loki/README.md`'s "auth is optional" design.

## MySQL test instance, for exercising cli/mysql/

Same shared-fixture shape as the Oracle/Loki sections above: its own compose file/project, `docker/docker-compose.mysql.yml` (fixed project name `opencode-toolkit-mysql`), separate from `docker-compose.yml`'s per-worktree one. `mysql` (official `mysql` image, version pinned via `MYSQL_VERSION` in `docker/.env`, same reasoning as `ORACLE_FREE_VERSION`) gives `cli/mysql/` a real MySQL instance to test against. Setting `MYSQL_ROOT_PASSWORD`/`MYSQL_DATABASE`/`MYSQL_USER`/`MYSQL_PASSWORD` together is the official image's own convention for auto-creating an app user with full privileges on that one database at first init — no custom init script needed, unlike a restricted read-only grant (that's `cli/mysql/README.md`'s "Recommended read-only account" section, a production deployment concern verified by hand against this same image, not something the test fixture itself needs).

Start it manually, same as `oracle`/`loki`:

```sh
docker compose -f docker/docker-compose.mysql.yml up -d --wait
```

`--wait` blocks until `mysqladmin ping` passes. First-time init (creating the `testdb` database and `testuser` account) takes a few seconds and only happens once — the `mysql-data` volume persists it; once warm, later starts are healthy within seconds. Stop it explicitly with `docker compose -f docker/docker-compose.mysql.yml down`.

Reachable from `opencode-dev` as `mysql:3306`, same `external: true` shared-network join as the Oracle/Loki fixtures. `opencode-dev`'s `environment` block pre-wires `MYSQL_HOST=mysql`/`MYSQL_USER`/`MYSQL_PASSWORD`/`MYSQL_DATABASE`; since the server itself reads a single `MYSQL_CONNECT_STRING` (see its README's Configuration section), `entrypoint.sh` assembles one from those four at container start, so `cd cli/mysql && npm install && npm run build && npm start` just works with zero setup. Credentials (`MYSQL_APP_USER`/`MYSQL_APP_USER_PASSWORD`/`MYSQL_ROOT_PASSWORD` in `docker/.env`) are throwaway sandbox fixtures, never exposed outside this docker network.

## Redis test instance, for exercising cli/redis/

Same shared-fixture shape as the sections above: its own compose file/project, `docker/docker-compose.redis.yml` (fixed project name `opencode-toolkit-redis`), separate from `docker-compose.yml`'s per-worktree one. `redis` (official `redis` image, version pinned via `REDIS_VERSION` in `docker/.env`) gives `cli/redis/`'s `opencode-redis-query` command a real Redis instance to test against.

Unlike Oracle/MySQL's app users, the ACL users here are baked into a mounted `docker/redis.conf` rather than created via env vars or a runtime `ACL SETUSER` call - Redis's in-memory ACL state doesn't survive a container restart on its own, and a config file loaded at startup sidesteps that entirely. Two users: `default` (no password, full access - ad-hoc `redis-cli` debugging inside this docker network only) and `readonlyuser` (`>readonlypass`, `+@read -@write` - the account `cli/redis/`'s tests run the command as, mirroring its README's ACL recommendation). Confirmed against a real Redis 7 instance, not assumed: `readonlyuser` can `GET`/`KEYS` but gets `NOPERM` on `SET`/`DEL`/`FLUSHALL`, and on `EVAL` (Lua scripting) and `SORT ... STORE` too - Redis categorizes any command with a possible write side effect as `@write` entirely, unlike MySQL's DDL-vs-DML split (see `cli/mysql/README.md`'s documented gap) - there's no equivalent gap here.

Start it manually, same as the others:

```sh
docker compose -f docker/docker-compose.redis.yml up -d --wait
```

`--wait` blocks until `redis-cli --user readonlyuser --pass readonlypass PING` passes. No slow first-time init - ready within a couple of seconds. Stop it explicitly with `docker compose -f docker/docker-compose.redis.yml down`.

Reachable from `opencode-dev` as `redis:6379`, same `external: true` shared-network join as the other fixtures. `opencode-dev`'s `environment` block pre-wires `REDIS_HOST=redis` for convenience (e.g. ad-hoc `redis-cli -h $REDIS_HOST`) - unlike Oracle/Loki/MySQL, there's no config file for an entrypoint script to generate, since `redis-mcp-server` (the official package) reads plain `REDIS_HOST`/`REDIS_USERNAME`/`REDIS_PWD` env vars itself (see its own README, linked from `cli/redis/README.md`). `tests/integration/mcp-redis/redis.test.mjs` spawns it via `uvx` (see the next section) with those env vars pointed at the fixed `readonlyuser`/`readonlypass` credentials `docker/redis.conf` defines.

## Verifying the system-prompt override actually works

`entrypoint.sh` (re)generates `~/.config/opencode/opencode.jsonc` on every container start: `agents.build`/`plan`/`general.system` wired to `/home/dev/project/deploy/system-prompt.txt` (the bind-mounted, live file) and no plugins.

`../tests/integration/docker-prompt-override.test.sh` (run via `../tests/run-all.sh`) checks it end to end: it launches its own disposable container (plain `docker run`, not `docker/dev.sh`, since it tests the container's own startup path) and asserts `opencode debug agents` reports `system-prompt.txt`'s exact content as each of those agents' `system`.

To reproduce by hand inside an interactive `docker/dev.sh run --rm opencode-dev` session, just run `opencode debug agents` directly — the config is already there, generated by the entrypoint before your shell even started.
