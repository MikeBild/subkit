---
slug: run-the-engine
summary: Run SubKit yourself with Docker Compose on your own server.
section: start
path_choice: hosting
order: 3
audience: operator
---
## Run the engine

Afterwards SubKit runs on your own server: the engine with the Cockpit, a PostgreSQL database and an object store, started with Docker Compose.
Database, files and keys stay on your server.

### In short

1. Install Docker with Compose on your server.
2. Download [`docker-compose.yml`](https://github.com/MikeBild/subkit/releases/latest/download/docker-compose.yml) of the newest release into an empty directory.
3. Start everything with `docker compose pull && docker compose up -d --wait`.
4. Run `docker compose logs engine` and open the link printed after `Open`.
5. Create the workspace and your admin account, then connect your AI provider as described in “First-run setup”.

The details follow.

You need Docker with Compose and a POSIX shell for the commands below.
Download `docker-compose.yml` into a dedicated directory. It always comes from the newest release and starts the engine image of that release:

```bash
mkdir subkit && cd subkit
curl -fsSLO https://github.com/MikeBild/subkit/releases/latest/download/docker-compose.yml
```

Every setting and its default is in [`subkit.config.example.json`](https://github.com/MikeBild/subkit/releases/latest/download/subkit.config.example.json). You need it only when you change a setting by file, as described in “Settings”.
Use only published release images. If pulling the image fails, the installation is not finished, even if other services start.
Do not combine an older image with a newer Compose file.

On first start, Compose generates the vault master key in `subkit_keys` and the PostgreSQL password in `subkit_db_credentials`. For a new object store, Compose generates a random S3 password. It lives in the `subkit_object_data` volume at `.subkit/s3.json` and is included in the full object archive. A fresh installation can start without a `.env` file. If you already supply `MASTER_KEY` or `SUBKIT_DB_PASSWORD`, keep those values when upgrading.

```bash
docker compose pull && docker compose up -d --wait
curl -fsS http://localhost:3000/health
```

Then set up the admin account and AI provider as described in “First-run setup”.

For a fresh Compose installation, you can also put one provider key in `.env`: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or `GEMINI_API_KEY`.
The engine imports the key into encrypted settings when it creates its first configuration revision.
When one provider is fully configured and no route is selected, the engine uses that provider.
If several providers are configured, choose one under **Settings → AI access**.
For an existing installation, change the saved settings.
The `llm` field on `/ready` describes AI access. The engine remains ready for setup when AI access is missing.

If an existing installation uses AI test mode, **Settings → AI access** shows which providers already have a stored key. Select **Switch** on the provider you want and save the change.

In production, the engine blocks AI calls in AI test mode. An operator can enable test responses for a demonstration with `llm.allow_mock`. While AI test mode is selected, every Cockpit page shows whether test responses are active or AI calls are blocked.

To find a model server that already runs on the engine’s machine, run `subkit settings discover-local-models` as the engine operator. Add `--json` for scripts. The search checks the default ports on loopback and on Docker’s host address. It lists each server address and its available models. In JSON, `models` contains the list and `model` contains the first entry. Discovery leaves the current selection in place.

### Protect keys and passwords

`MASTER_KEY` encrypts all stored secrets. If it is lost, those secrets can no longer be read.
Keep an encrypted backup of the vault master key and any `.env` you use outside the installation directory.
Never regenerate `MASTER_KEY` for an existing database.

When running the engine directly, a supplied `MASTER_KEY` takes precedence. For a new database without a supplied key, the engine creates `/var/lib/subkit/keys/master.key` with mode `0600`. When `STATE_DIRECTORY` is set, it uses the `keys` subdirectory of the first directory listed there. Keep an encrypted backup of the file. An existing installation requires the original key. The `engine --preflight` command also reads this file.

Also keep the database password unchanged when you reuse the database volume.
Changing `.env` does not change the password inside an already initialized PostgreSQL database.
Never commit `.env`. Do not share the output of `docker compose config` either, because it contains the secrets.

If you need to change `MASTER_KEY`, the offline command `--rewrap-master-key` re-encrypts the stored settings secrets with the new key.
It covers only these settings secrets. If other encrypted data exists, such as retained credentials, encrypted workflow or chat content, or approval proofs, it refuses.
In that case, keep the original `MASTER_KEY`.

The command runs only when all writing services have stopped.
You confirm this explicitly with `--all-producers-stopped` and back it with a separate file through `--stop-evidence-file`. Missing signs of life are not enough as proof.
If you run the database with a dedicated maintenance login, select it through the existing database configuration and pass `--maintenance`. That login receives only the designated maintenance functions.
The engine creates no database users.

### Start, stop and expose

For later starts, run `docker compose up -d --wait` from the same directory.
`docker compose stop` stops the services without deleting data.
The database and object store live in named volumes; `docker compose down -v` deletes them.
Keep the same Compose project name when you continue an installation.

At first, the API and database are reachable only over loopback, that is, only from the server itself.
Complete the first-run setup locally before you expose the API.
Access from outside needs HTTPS and access control. Never expose the database or object store publicly.

A recovery needs the database, object-store data, the vault master key, any `.env` file, the matching Compose file and the image identity together.
Test recovery in a separate installation before you rely on a backup or upgrade. The steps are under “Backup and recovery”.

### Keep workspaces apart in the database

The engine uses PostgreSQL row level security as an extra wall between workspaces. Every query of the engine filters by workspace. For tables with especially sensitive data, the database can additionally return only rows of the workspace that is currently working. This covers stored secrets, tool approvals, inbound webhooks, subscriptions, chat workspaces, push subscriptions, the run state of workflows and the settings of sign-in providers.

You do not need to set anything up. The engine’s migrations switch row level security on. Who it restricts depends on the database login of the engine:

- Every access to these tables runs either for one workspace or, for sweeps and maintenance, in an explicit system scope. Both are set per transaction.
- A login that is a superuser, such as the bundled one, switches to a restricted role while it works for one workspace. The database then returns only rows of that workspace.
- A login that owns the tables but is not a superuser is not restricted by row level security. This is common on managed databases. There, the filters in the engine alone keep workspaces apart.
- Row level security is not forced on the owner, so a plain `pg_dump` by the owner and the backups of managed databases contain all rows.

Good to know:

- PostgreSQL superusers and logins with `BYPASSRLS` ignore row level security. The bundled PostgreSQL of `docker-compose.yml` signs in as such a superuser. For these logins the engine creates the role `subkit_tenant` itself at startup and switches to it while it works for one workspace. `subkit_tenant` cannot sign in.
- A login with `BYPASSRLS` that is not a superuser cannot create that role. The log then says “role subkit_tenant is not usable” and names the statements. Prefer to remove `BYPASSRLS` from the engine login.
- If the log says the role `subkit_tenant` is a superuser or has `BYPASSRLS`, row level security does not restrict it. Fix this with `ALTER ROLE subkit_tenant NOSUPERUSER NOBYPASSRLS;`.
- If the log says row security is not enabled, start the engine once more. Its migrations apply the policies again; they need no role.

### Browser crawling for connector discovery

The supplied image contains no browser and no Node.js.
Connector discovery therefore looks for a service's documentation over HTTP: OpenAPI, GraphQL, Swagger UI, `llms.txt` and HTML pages.
When none of them finds the documentation, the result names the missing piece: “browser discovery is not available”.
If the documentation needs JavaScript to display, provide a reachable OpenAPI specification or enter the connector endpoints yourself.

Browser crawling runs only when both conditions hold:

- `SUBKIT_PLAYWRIGHT_ENTRY` names an installed Playwright module with its Chromium build,
  readable by the container user (uid 1001), for example in your own image derived
  from the SubKit image.
- The outbound network guard is not strict. The container starts with `NODE_ENV=production`
  and therefore strict; it refuses browser discovery. The setting `egress.mode: permissive`
  also allows private and loopback addresses for every connector. Choose it only behind
  a network boundary you have reviewed. Local services on `localhost` or
  `host.docker.internal` do not need it: they are allowed by default, see
  “Local services from the container” below.

A derived image is yours to maintain: keep Playwright and the browser updated, scan it
and ship the browser licenses. This path is not part of the release checks.

### Local services from the container

Inside the container, `localhost` is the engine itself. To reach a service on your server,
such as a local MCP server, replace only `localhost` in its address with
`host.docker.internal`; keep its scheme, port, path and query. `docker-compose.yml`
maps `host.docker.internal` to your server through `extra_hosts`. On Linux, the service
must listen on `0.0.0.0` or on the Docker bridge, not only on `127.0.0.1`.

These local addresses are allowed by default through `connectors.local_servers`; you do not
need `egress.mode: permissive` for them. MCP servers started by command (stdio) do not run
in the container. Use SubKit Desktop or an engine on the host for them.
Everything else is in “Connect local services”.

### Backup and recovery

A backup copies the whole installation and restores it with the same image.
To move only a workspace's own workflows, connectors, skills and knowledge to another engine, export a package instead, as described in “Use the subkit CLI on your machine”.

Plan a maintenance window for a consistent backup.
These steps apply to the bundled PostgreSQL and object store; external services need their own procedure.
Run the commands from the installation directory with its original Compose project name.
Create a new backup directory outside the installation directory, readable only by its owner, set `umask 077` and keep it encrypted.
The dump, object archive and `.env` contain sensitive data.

1. Record the running engine image identity with `docker inspect --format '{{.Image}}' "$(docker compose ps -q engine)"`.
   Preserve that image in a reachable registry or with `docker image save`, together
   with `docker-compose.yml` and any `.env` you use. Do not rely on a mutable tag for recovery.
2. Stop writing services with `docker compose stop engine`. Back up PostgreSQL with
   `docker compose exec -T postgres pg_dump -U subkit -d subkit -Fc > /path/to/backup/postgres.dump`.
   Check the exit status before you continue. Keep the engine stopped until both data stores are backed up.
   With your own PostgreSQL database, back up with the login that owns the tables or with a superuser. Any other login stops with
   “query would be affected by row-level security policy”.
   If Compose generated the key, copy it from the stopped engine into the encrypted backup with `docker compose cp engine:/var/lib/subkit/keys/master.key /path/to/backup/master.key`. For a supplied key, preserve the original.
3. Stop the object store with `docker compose stop object-store`. Find its exact volume
   using `docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$(docker compose ps -aq object-store)"`.
   Archive it read-only with `docker run --rm --network none -v <object-volume>:/data:ro --entrypoint tar oven/bun:@@BUN_VERSION@@-debian -C /data -cf - . > /path/to/backup/objects.tar`.
   Replace `<object-volume>` with that inspected name, not a guessed one.
4. Check that each command succeeded. Set all backup files to mode `0600` and record
   their SHA-256 checksums. Restart the original installation with `docker compose up -d --wait`.
   If a backup command fails, keep the original volumes and find the cause. An incomplete backup is not a recovery point.

Test recovery in a separate directory. Use `docker compose -p subkit-recovery` there for **every** Compose command below.
First check that this project name has no containers or volumes yet; otherwise choose another unused name.

Copy the saved Compose file and any `.env` into it. When importing the dump into a fresh database, Compose can generate a new database password. When reusing an existing PostgreSQL volume, also restore its `subkit_db_credentials` volume or supply its original password.
Select the saved engine image with `SUBKIT_IMAGE` and set free loopback ports through `SUBKIT_HOST_PORT` and `SUBKIT_DB_PORT`.
Do not connect the test installation to external services that write data.

Starting the engine also starts its scheduler. Before the start, add a `docker-compose.override.yml` with this network isolation to the recovery directory.
Keep it in effect until you have reviewed restored schedules, triggers and connector permissions. Do not trigger real external effects through this project.

```yaml
networks:
  default:
    internal: true
```

If your backup contains `master.key`, restore it to the new key volume before the first start.

```bash
docker compose -p subkit-recovery run --rm --no-deps -T --entrypoint sh secrets-init \
  -ec 'umask 077; set -C; cat > /var/lib/subkit/keys/master.key; chown 1001:1001 /var/lib/subkit/keys/master.key' \
  < /path/to/backup/master.key
```

1. Create fresh storage with `docker compose -p subkit-recovery create postgres object-store`.
   Inspect the new object-store container's `/data` volume as above, using the recovery
   project. Restore only into that new volume:
   `docker run --rm -i --network none -v <new-object-volume>:/data --entrypoint tar oven/bun:@@BUN_VERSION@@-debian -C /data -xf - < /path/to/backup/objects.tar`.
2. Start the new database with `docker compose -p subkit-recovery up -d --wait postgres`.
   Restore the database with `docker compose -p subkit-recovery exec -T postgres pg_restore --exit-on-error --clean --if-exists --no-owner --no-privileges -U subkit -d subkit < /path/to/backup/postgres.dump`.
   You do not need to create a database role first. The row level security policies are part of the dump and name no role, so stored secrets stay readable. If the engine needs the role `subkit_tenant`, it creates it at startup.
   This command replaces database contents. Use it only against the new recovery project.
3. Start the recovered services with `docker compose -p subkit-recovery up -d --wait`.
   Docker does not publish `SUBKIT_HOST_PORT` while the network is `internal`, so check inside the engine container:
   `docker compose -p subkit-recovery exec engine curl -fsS http://127.0.0.1:3000/health` and
   `docker compose -p subkit-recovery exec engine curl -fsS http://127.0.0.1:3000/ready`.
   Read records back with the CLI in the same container: issue a key with
   `docker compose -p subkit-recovery exec engine engine --issue-admin-key --tenant <tenant>`, then run
   `docker compose -p subkit-recovery exec engine subkit login --engine-url http://127.0.0.1:3000 --api-key <key>` and
   `docker compose -p subkit-recovery exec engine subkit workflows list`.
   Do not remove `internal: true` just to verify. Sign in to Cockpit only after you have reviewed schedules, triggers and connector permissions and lifted the isolation.
   Compare workflow records and downloaded file checksums, and verify an encrypted credential through a controlled test.
   A successful health check alone does not prove that the database, object files and key match.

This restores the same image and a consistent backup. It does not test an upgrade or a schema downgrade.
Data written after the backup is missing.
Keep the original installation until the recovery has been accepted.

### Upgrade PostgreSQL 18 to 19

PostgreSQL major versions cannot open each other's data directory. Do not start PostgreSQL 19 against the existing `subkit_pgdata` volume and do not use `docker compose down -v`.
The release provides a logical upgrade helper. It stops the engine, creates private PostgreSQL 18 database and cluster-role dumps, restores them into a newly named PostgreSQL 19 volume, and leaves the PostgreSQL 18 volume untouched. It never deletes either volume.

Download the helper beside the standalone Compose file while the existing PostgreSQL 18 container is still running. It does not require a repository checkout. Give it a new, absolute backup path outside the installation directory. The directory must not exist already. The helper refuses to overwrite an existing `docker-compose.override.yml` or run with `COMPOSE_FILE` set.

```bash
umask 077
curl -fsSLo upgrade-postgres-18-to-19.sh https://github.com/MikeBild/subkit/releases/download/v14.2.2/upgrade-postgres-18-to-19.sh
chmod 700 upgrade-postgres-18-to-19.sh
./upgrade-postgres-18-to-19.sh /absolute/path/to/private-subkit-pg18-backup
```

On failure it removes only files it created, keeps both volumes and the private dumps, and leaves the engine stopped. Review the error before restarting the original installation. A successful run also leaves the engine stopped: first inspect `SHA256SUMS` in the private backup and the old/new volume names printed by the helper. The private backup also contains the PostgreSQL 18 Compose file for rollback.

The successful helper temporarily pins both the PostgreSQL 19 image and the new volume in `docker-compose.override.yml`. Do not keep that image pin. Download the new Compose file, replace the temporary override with the generated volume-only file, and then start the engine normally:

```bash
curl -fsSLo docker-compose.yml.14.2.2 https://github.com/MikeBild/subkit/releases/download/v14.2.2/docker-compose.yml
mv docker-compose.yml.14.2.2 docker-compose.yml
mv docker-compose.pg19-volume.yml docker-compose.override.yml
```

Only after that review and replacement, start the application and check its health:

```bash
docker compose up -d --wait
docker compose exec engine curl -fsS http://127.0.0.1:3000/ready
```

Keep the PostgreSQL 18 volume and the protected dumps until the upgraded installation has been accepted; encrypt the backup at rest when your backup location does not already do so. There is no safe schema downgrade; reverting means restoring the saved PostgreSQL 18 Compose configuration and using the untouched PostgreSQL 18 volume.
