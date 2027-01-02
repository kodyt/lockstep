# Lockstep Supabase deployment

The repository root is the linked Supabase CLI project. Its hosted production project is `bqsveejurodibwwutfaj`. For database changes, **`supabase/migrations/` is now the only deployable migration directory**. The historical `apps/api/supabase/schema.sql` and date-only migrations under `apps/api/supabase/migrations/` are retained for reference; do not copy or apply them again.

## One-time production migration baseline (required before enabling CI)

The initial database schema and December 30, 2026 group and account-deletion changes were previously applied using the SQL Editor. The new migration `20261230000000_lockstep_baseline.sql` is a snapshot of that complete schema. It creates the schema for a new empty database, but must **not** be re-executed against the existing production database.

1. In the existing Lockstep [SQL Editor](https://supabase.com/dashboard/project/bqsveejurodibwwutfaj/sql/new), run [verify-existing-baseline.sql](scripts/verify-existing-baseline.sql). Every check must be true. Run the two rollback-only SQL smoke tests under `apps/api/supabase/tests/` ([groups](../apps/api/supabase/tests/groups_smoke.sql) and [account deletion](../apps/api/supabase/tests/account_deletion_smoke.sql)). Review documented historical changes and any direct SQL Editor edits to confirm the baseline accurately represents the live schema. These checks are not a full schema diff. Stop if anything is missing or unexpected.
2. From the repository root, link and inspect migration history using the CLI. The workflow is pinned to CLI 3.8.0, which supports `config.jsonc` and explicit `--remote` targeting:

   ```sh
   npx supabase@3.8.0 login
   npx supabase@3.8.0 link --project-ref bqsveejurodibwwutfaj
   npx supabase@3.8.0 migration list --remote
   ```

   If the remote column contains unknown versions, stop and reconcile the history deliberately; do not delete them. If the baseline is already present, skip the repair. Only if the baseline's SQL is already applied and the remote history is empty, record it as applied:

   ```sh
   npx supabase@3.8.0 migration repair 20261230000000 --status applied --remote
   ```

   Check the target is the Lockstep production project before confirming **Yes**. This records the version in migration history; it does not execute the baseline SQL.

3. Verify the baseline appears in both columns and that there are no pending migrations on the first setup:

   ```sh
   npx supabase@3.8.0 migration list --remote
   npx supabase@3.8.0 db push --remote --dry-run --skip-vault
   ```

   If the preview lists the baseline or any unexpected SQL, stop. Do not perform a real push yet.
4. In GitHub [repository settings](https://github.com/kodyt/lockstep/settings/secrets/actions), add these **Actions repository secrets** (never commit or share their values):
   - `SUPABASE_ACCESS_TOKEN`: Supabase personal access token from [account access tokens](https://supabase.com/dashboard/account/tokens), with access to the existing project.
   - `SUPABASE_DB_PASSWORD`: the project's Postgres database password (not a Supabase API key, Gmail password, or GitHub password). If unknown, coordinate a database-password reset with any existing consumers rather than guessing.
5. Only after steps 1–3 pass and secrets are configured, go to Secrets and variables → Actions → **Variables**. Create the repository variable `SUPABASE_MIGRATIONS_READY` with value `true`. Leaving it unset or setting it to `false` prevents production migration deployment.
6. Push the workflow and baseline files to `main` (or use Actions → Deploy Supabase migrations → Run workflow on `main` once available). The workflow also checks the remote baseline before previewing and applying any pending migrations. Check the log; the initial run should have no migrations to apply.

## Future database changes

Create a new unique timestamped migration at the repo root. Do not edit the already-applied baseline or historical migrations.

```sh
npx supabase@3.8.0 migration new add_my_feature
# Edit the generated supabase/migrations/<timestamp>_add_my_feature.sql
```

Test SQL using a separate development database or local Supabase stack. Review schema changes, backups and data compatibility before merging to main. The GitHub workflow runs on each main push or manual main dispatch, serializes production migrations, and requires the [quality checks](../docs/TESTING.md) (including isolated SQL tests) to pass before it previews pending SQL and runs `supabase db push --remote --yes --skip-vault`. Already recorded versions are skipped. It does not deploy the Edge Function, push auth settings, reset production, include seed data or repair history automatically. It fails on migration history mismatches; do not bypass with `--include-all`.

For workflow/secret setup, see [Supabase migration docs](https://supabase.com/docs/guides/deployment/database-migrations) and the [CLI GitHub Action](https://github.com/supabase/setup-cli).

## Edge Function and authentication

Deploy the single `api` Edge Function separately. Canonical Express sources and SQL smoke tests live under `apps/api`.

From the repository root, run `npm --workspace apps/api test` and `npm --workspace apps/api run test:edge`. The latter regenerates the function bundle from canonical sources and verifies the Deno gateway. To deploy after review: `npm run deploy:edge`.

Auth SMTP and email templates are managed independently in the hosted dashboard; see [email template and SMTP setup](templates/README.md).

Do not commit `.temp/`, generated sources, local CLI credentials, or environment files containing secrets. See [release instructions](../docs/RELEASE.md) for the complete deployment and validation workflow.
