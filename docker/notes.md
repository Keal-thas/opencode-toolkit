# Docker dev/test sandbox — working notes

`Dockerfile` + `docker-compose.yml` + the shared database fixtures (`docker-compose.<name>.yml`), all in `docker/`, give a local, isolated container for exercising this repo's prompt/plugins against a real `opencode` install, without touching the host's own opencode config or trusting an all-permission agent with anything outside the container.

## Launching it

The database fixtures are machine-wide external resources, started separately from the sandbox (see "Database test instances" below). The sandbox joins all four of their networks, so bring them up once before launching it:

```sh
docker compose -f docker/docker-compose.oracle.yml up -d --wait
docker compose -f docker/docker-compose.loki.yml up -d
docker compose -f docker/docker-compose.mysql.yml up -d --wait
docker compose -f docker/docker-compose.redis.yml up -d --wait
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
- **`oracle`'s data persists in its own volume**, in its own compose project — see "Database test instances" below.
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

## Database test instances, for exercising cli/

Each database is a shared fixture in its own compose file and fixed project name (`opencode-toolkit-<name>`), apart from the per-worktree `docker-compose.yml`: it is read-mostly, and a copy per worktree would exhaust memory (`oracle` alone uses about 2 GiB). Start the ones you need; they stay up across worktrees and `run --rm` sessions, so stop them once the tests are done: `docker stop opencode-toolkit-<name>-test` frees the memory and keeps the data volume. `oracle` is the heavy one, pinned near its 1 GiB limit.

```sh
docker compose -f docker/docker-compose.<name>.yml up -d --wait
```

Drop `--wait` for `loki`: its image is distroless, so it has no healthcheck, and it is ready within a second. Stop one with the same command and `down`. Image versions are pinned in `docker/.env` so a rebuild reproduces the same fixture, and data persists in a volume per project.

`opencode-dev` joins each fixture's network (declared `external: true`; DNS works per network, not per project). All credentials are throwaway sandbox values.

| Name | Reachable as | Setup in `opencode-dev` | Notes |
|---|---|---|---|
| `oracle` | `oracle:1521/FREEPDB1` | `entrypoint.sh` writes the command's `config.json` from `ORACLE_*` | `gvenzl/oracle-free`; first init about 10 s |
| `loki` | `loki:3100` | `config.json` from `LOKI_BASE_URL` | `grafana/loki` with its stock config, no auth |
| `mysql` | `mysql:3306` | `config.json` with `MYSQL_CONNECT_STRING` assembled from `MYSQL_*` | the image's own variables create `testdb` and `testuser`, which has full rights on it |
| `redis` | `redis:6379` | none: `redis.test.ts` writes its own config; `REDIS_HOST` is set for `redis-cli` | users come from `docker/redis.conf`, since in-memory ACLs do not survive a restart; `readonlyuser` (`+@read -@write`) is also refused `EVAL` and `SORT ... STORE` |

With a config in place, a command can be tried directly:

```sh
cd cli/oracle && npm install && npm run build && echo 'SELECT 1 FROM dual' | node dist/cli.js
```

## Verifying the system-prompt override actually works

`entrypoint.sh` (re)generates `~/.config/opencode/opencode.jsonc` on every container start: `agents.build`/`plan`/`general.system` wired to `/home/dev/project/deploy/system-prompt.txt` (the bind-mounted, live file) and no plugins.

`../tests/integration/docker-prompt-override.test.sh` (run via `../tests/run-all.sh`) checks it end to end: it launches its own disposable container (plain `docker run`, not `docker/dev.sh`, since it tests the container's own startup path) and asserts `opencode debug agents` reports `system-prompt.txt`'s exact content as each of those agents' `system`.

To reproduce by hand inside an interactive `docker/dev.sh run --rm opencode-dev` session, just run `opencode debug agents` directly — the config is already there, generated by the entrypoint before your shell even started.
