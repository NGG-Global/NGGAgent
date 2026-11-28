# Connecting Supabase from a tablet

The browser-only version of [SUPABASE_INTEGRATION.md](SUPABASE_INTEGRATION.md), section 9. Every step happens in the Supabase dashboard, the Cloudflare dashboard or GitHub. Read sections 2 and 7 of that document first: they list everything this changes in the shared project and the risks.

Rules throughout:

- Never paste the database password or any secret into chat, issues or documents. Screenshots of check results are fine; they contain no secrets.
- Do not use the SQL Editor's AI assistant for these scripts.
- If any step shows an error or a `STOP`/`CHECK` value, stop and send a screenshot.

**Copying a file from GitHub:** open the link, then use the **Copy raw file** button in the file's header (two overlapping squares), or tap **Raw**, select all and copy. All links point to branch `ccr-3f21c6aa-wbu182`.

**Running SQL:** Supabase dashboard → your project → **SQL Editor** → **New query** → paste → **Run**.

---

## Part 1. Supabase (shared project)

**0. Sign-in method (look only).** Authentication → Sign In / Providers: **Email** should be enabled. Do not change anything there.

**1. Pre-flight check (read-only).** Copy and run [supabase/checks/preflight.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/checks/preflight.sql). Every `blocking` row must say `ok`. Rows marked `REVIEW` are other applications' storage policies that would also apply to NGG's files. Send a screenshot.

**2. Fingerprint before (read-only).** Copy and run [supabase/checks/catalog_fingerprint.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/checks/catalog_fingerprint.sql). Keep a screenshot of the whole result (about 15 rows) and send it.

**3. Two private buckets.** Storage → **New bucket**:

| Name                       | Public | File size limit | Allowed MIME types                                                                                                    |
| -------------------------- | ------ | --------------- | --------------------------------------------------------------------------------------------------------------------- |
| `ngg-simulation-knowledge` | Off    | 10 MB           | `application/pdf, text/plain, text/markdown, application/vnd.openxmlformats-officedocument.wordprocessingml.document` |
| `ngg-simulation-assets`    | Off    | 5 MB            | `image/png, image/jpeg, image/webp, application/pdf`                                                                  |

**4. Apply the migrations (one transaction).** Copy and run [supabase/bundle/ngg_simulation_apply.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/bundle/ngg_simulation_apply.sql) (about 2,300 lines). Expected: success with no rows returned. If anything fails, nothing is applied. If the editor cannot take the whole file, run the five files in [supabase/migrations](https://github.com/NGG-Global/NGGAgent/tree/ccr-3f21c6aa-wbu182/supabase/migrations) one at a time, in name order, and stop at the first error.

**5. Verify.** Run [supabase/checks/verify_applied.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/checks/verify_applied.sql): five rows, all `ok`. Then run the fingerprint (step 2) again and send the screenshot: every row must be identical to step 2.

**6. Enable the API role.** Copy and run [supabase/manual/enable_api_role.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/manual/enable_api_role.sql). The result is a new random password, generated inside the database and shown once. Copy it into your password manager. Do not send it to anyone.

## Part 2. Cloudflare Hyperdrive (the Worker's database connection)

Why Hyperdrive: Cloudflare's Workers runtime trusts only public certificate authorities, and Supabase signs its database certificates with its own authority ("Supabase Root 2021 CA"), so a direct encrypted connection from the Worker is refused during the handshake. Hyperdrive connects to Supabase itself, verifies Supabase's certificate in full, and pools connections.

**7. Supabase's certificate.** Supabase → **Project Settings** → **Database** → **SSL Configuration** → download the certificate (`prod-ca-2021.crt`, public, not a secret). Claude Code checks it and uploads it to Cloudflare (`wrangler cert upload certificate-authority`). The Cloudflare token needs the account permissions **Hyperdrive Edit** and **SSL and Certificates Edit** in addition to the Workers template.

**8. Create the Hyperdrive configuration.** Cloudflare dashboard → **Hyperdrive** → **Create configuration** → **Connect to public database**. Name `ngg-simulation-db`. Connection: Supabase **Connect** → **Session pooler** string, with the user changed to `ngg_simulation_api.<project-ref>` (the pooler identifies the project from that suffix) and the password from step 6. **Server certificates:** **Verify full** with `supabase-root-2021-ca`. Cloudflare tests the login before saving.

**9. Turn off query caching (required).** The dashboard has no switch for it; Claude Code runs `wrangler hyperdrive update <ID> --caching-disabled` with your approval. Caching must be off: cached reads could be served to a different user. Then the Hyperdrive ID goes into `env.preview.hyperdrive` in `apps/api/wrangler.jsonc` (not a secret), and a push deploys it. Check https://ngg-simulation-studio-preview.dor-va.workers.dev/api/health/database: expected `"status":"ok"`. Other results:

| Result                                 | Meaning                                                                                         |
| -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `authentication_failed` (code `28P01`) | Wrong password or user; recreate the Hyperdrive configuration with a fresh password from step 6 |
| `user_or_tenant_not_found`             | The `.<project-ref>` suffix on the user name is missing or misspelt                             |
| `tls_failed`                           | Certificate problem: check the Hyperdrive configuration uses Verify full with the Supabase CA   |
| `schema_missing`                       | The migrations were not applied to this project                                                 |
| `not_configured`                       | No Hyperdrive binding in the deployed configuration                                             |

The result is kept for 30 seconds; wait before checking again. A Worker secret `NGG_DATABASE_URL` is not needed with Hyperdrive; if one was added, delete it.

## Part 3. Switch on sign-in (Claude Code, with your approval)

**10. Send Claude Code two values that are not secret:** the project URL (`https://<project-ref>.supabase.co`) and the **publishable** key (Supabase → **Settings** → **API Keys**; it starts with `sb_publishable_`; Supabase describes it as safe to expose). Never send the secret key. I add them and `AUTH_MODE=supabase` to the preview's configuration; your push approval deploys it. Creator screens then require sign-in; the participant demo stays open.

## Part 4. People

**11. Accounts.** Each administrator needs an account in this Supabase project with an email and a password. If the address already has one (for example from another application on this project), use it as it is: its password is shared by every application on the project, so do not change it for NGG. Otherwise: Authentication → **Users** → **Add user** → **Create new user**, enter the address and a strong password from a password manager, and leave **Auto Confirm User** on. Give a password to its owner in person or by phone, never by email, chat or in a file. Do not use "Send invitation": the link would lead to the project's main site address, not to NGG.

**First administrators.** Copy [supabase/manual/first_admin.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/manual/first_admin.sql). Replace `<FIRST-ADMIN-EMAIL>` and `<SECOND-ADMIN-EMAIL>` on the two lines marked `EDIT` with the addresses (keep the quotes; use `''` for no second administrator), run. Both become administrators of the platform and of the NGG organisation. If an address has no account, the script stops and applies nothing. The last result lists who has access.

**12. Sign in.** Open https://ngg-simulation-studio-preview.dor-va.workers.dev and sign in with that account's email and password. Accounts that only use social login cannot sign in this way. An account without an NGG profile sees "אין גישה למערכת" (No access), which is the intended behaviour.

## Part 5. Phase 4: the builder's drafts table

Do this before approving the push of Phase 4 (a push deploys the preview).

**13. Fingerprint before (read-only).** Run [supabase/checks/catalog_fingerprint.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/checks/catalog_fingerprint.sql) and keep a screenshot.

**14. Apply migration 6 (one transaction).** Copy and run [supabase/bundle/upgrade_20261127120000_builder.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/bundle/upgrade_20261127120000_builder.sql). Expected: success with no rows. It adds one table inside `ngg_simulation` and refuses to run a second time.

**15. Verify.** Run [supabase/checks/verify_applied.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/checks/verify_applied.sql): five rows, all `ok` (the first now counts six migrations). Run the fingerprint again: every row identical to step 13.

## Part 6. Phase 6: knowledge bases

The migration file reaches GitHub with the Phase 6 database commit, which does not deploy. Do these steps after that push and before approving the Phase 6 application commit (its push deploys the preview, and the knowledge pages need these tables).

No Storage setting changes: the knowledge bucket already accepts the four file types Phase 6 uses.

**16. Fingerprint before (read-only).** Run [supabase/checks/catalog_fingerprint.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/checks/catalog_fingerprint.sql) and keep a screenshot.

**17. Apply migration 7 (one transaction).** Copy and run [supabase/bundle/upgrade_20261128120000_knowledge.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/bundle/upgrade_20261128120000_knowledge.sql). Expected: success with no rows. It adds three tables, the Hebrew search functions and their triggers inside `ngg_simulation`, adds columns to NGG's own `app_limits` and `knowledge_bases` tables, and adds a unique key to NGG's `knowledge_documents` table. It refuses to run a second time.

**18. Verify.** Run [supabase/checks/verify_applied.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/checks/verify_applied.sql): five rows, all `ok` (the first now counts seven migrations). Run the fingerprint again: every row identical to step 16.

## Part 7. Phase 7: role-play engine and participant sessions

Do this after Part 6 and before approving the Phase 7 application commit. The migration file reaches GitHub with the Phase 7 database commit, which does not deploy.

**19. Fingerprint before (read-only).** Run [supabase/checks/catalog_fingerprint.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/checks/catalog_fingerprint.sql) and keep a screenshot.

**20. Apply migration 8 (one transaction).** Copy and run [supabase/bundle/upgrade_20261129120000_roleplay.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/bundle/upgrade_20261129120000_roleplay.sql). Expected: success with no rows. It adds one table (published version snapshots) and eight functions for participant sessions inside `ngg_simulation`, adds columns to NGG's own `app_limits`, `simulation_sessions`, `conversation_messages` and `evaluation_results` tables, and allows a report without a score. It refuses to run a second time.

**21. Verify.** Run [supabase/checks/verify_applied.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/checks/verify_applied.sql): five rows, all `ok` (the first now counts eight migrations). Run the fingerprint again: every row identical to step 19.

## Part 8. Phase 8: evaluation reviews and retention of quotations

Do this after Part 7 and before approving the Phase 8 application commit. The migration file reaches GitHub with the Phase 8 database commit, which does not deploy.

**22. Fingerprint before (read-only).** Run [supabase/checks/catalog_fingerprint.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/checks/catalog_fingerprint.sql) and keep a screenshot.

**23. Apply migration 9 (one transaction).** Copy and run [supabase/bundle/upgrade_20261130120000_evaluation.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/bundle/upgrade_20261130120000_evaluation.sql). Expected: success with no rows. It adds one table (the append-only review history) and five functions inside `ngg_simulation`, and adds columns and a unique constraint to NGG's own `evaluation_results` table. It changes no data and refuses to run a second time.

**24. Verify.** Run [supabase/checks/verify_applied.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/checks/verify_applied.sql): five rows, all `ok` (the first now reads "all nine migrations recorded"). Run the fingerprint again: every row identical to step 22.

## Part 9. Phase 9: Workshop Mode

Do this after Part 8 and before approving the Phase 9 application commit. The migration file reaches GitHub with the Phase 9 database commit, which does not deploy.

**25. Fingerprint before (read-only).** Run [supabase/checks/catalog_fingerprint.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/checks/catalog_fingerprint.sql) and keep a screenshot.

**26. Apply migration 10 (one transaction).** Copy and run [supabase/bundle/upgrade_20261201120000_workshops.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/bundle/upgrade_20261201120000_workshops.sql). Expected: success with no rows. It adds one table (the workshop waiting room) and ten functions inside `ngg_simulation`, and adds columns to NGG's own `workshops` and `simulation_sessions` tables. It changes no data and refuses to run a second time.

**27. Verify.** Run [supabase/checks/verify_applied.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/checks/verify_applied.sql): five rows, all `ok` (the first now reads "all ten migrations recorded"). Run the fingerprint again: every row identical to step 25.

## Part 10. Phase 10: publishing, secure participant access and branding

Do this after Part 9 (migration 10 must be applied first) and before approving the Phase 10 application commit. The migration file reaches GitHub with the Phase 10 database commit, which does not deploy.

**28. Fingerprint before (read-only).** Run [supabase/checks/catalog_fingerprint.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/checks/catalog_fingerprint.sql) and keep a screenshot.

**29. Apply migration 11 (one transaction).** Copy and run [supabase/bundle/upgrade_20261202120000_access.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/bundle/upgrade_20261202120000_access.sql). Expected: success with no rows. It adds one table (organisation branding) and ten functions inside `ngg_simulation`, and adds columns to NGG's own `participant_links` and `simulation_sessions` tables. It changes no data and refuses to run a second time or before migration 10.

**30. Verify.** Run [supabase/checks/verify_applied.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/checks/verify_applied.sql): five rows, all `ok` (the first now reads "all eleven migrations recorded"). Run the fingerprint again: every row identical to step 28.

## If you need to undo it

Follow [SUPABASE_INTEGRATION.md](SUPABASE_INTEGRATION.md), section 10. From a tablet: ask Claude Code to set `AUTH_MODE` back to `demo` and remove the Hyperdrive binding from `apps/api/wrangler.jsonc` (a push deploys it); then delete the Hyperdrive configuration `ngg-simulation-db` in Cloudflare; delete the two buckets in Storage; run [supabase/rollback/ngg_simulation_rollback.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/rollback/ngg_simulation_rollback.sql) in the SQL Editor (it also removes the Phase 4, 6, 7, 8, 9 and 10 tables); run the fingerprint and compare with step 2.
