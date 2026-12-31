# Lockstep Supabase deployment

The repository root is the linked CLI project. Deploy the single `api` Edge Function here. Canonical Express sources and SQL schema/migrations/tests live under `apps/api`; do not run database migrations from this directory until the existing SQL Editor migration history is reconciled.

From the repository root, run `npm --workspace apps/api test` and `npm --workspace apps/api run test:edge`. The latter regenerates the function bundle from canonical sources and verifies the Deno gateway. To deploy after review: `npm run deploy:edge`.

Do not commit `.temp/`, generated sources, local CLI credentials, or environment files containing secrets. See [release instructions](../docs/RELEASE.md) for the complete deployment and validation workflow.
