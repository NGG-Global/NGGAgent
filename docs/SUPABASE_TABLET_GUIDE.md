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

## Part 2. Cloudflare (the Worker's database secret)

**7. Build the connection string.** In Supabase, select **Connect** at the top of the project page, then **Session pooler**, and copy the connection string. It looks like `postgresql://postgres.<project-ref>:[YOUR-PASSWORD]@aws-<n>-<region>.pooler.supabase.com:5432/postgres`. In a note:

- change the user `postgres.<project-ref>` to `ngg_simulation_api.<project-ref>`;
- replace `[YOUR-PASSWORD]` with the password from step 6.

**8. Store it as a Worker secret.** Cloudflare dashboard → **Workers & Pages** → `ngg-simulation-studio-preview` → **Settings** → **Variables and Secrets** → **Add** → type **Secret**, name `NGG_DATABASE_URL`, value: the connection string → **Deploy**. Then delete the note. Secrets added here are kept by later deployments.

**9. Check the connection.** The Worker always encrypts this connection (TLS) unless the connection string sets its own `sslmode`. Open https://ngg-simulation-studio-preview.dor-va.workers.dev/api/health/database. Expected: `"status":"ok"`. Other results:

| Result                                  | Meaning                                                                                                                                                                                             |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `authentication_failed` (code `28P01`)  | The password or the user part is wrong (check `ngg_simulation_api.<project-ref>` and the 64-character password), or the shared pooler refuses the custom role (known risk). Send me the result only |
| `authorization_rejected` (code `28000`) | The login was refused before the password was checked. Send me the result                                                                                                                           |
| `user_or_tenant_not_found`              | The pooler does not recognise the user: usually the `.<project-ref>` part is missing or misspelt                                                                                                    |
| `tls_failed`                            | The encrypted connection could not be established. Send me the result                                                                                                                               |
| `host_not_found`                        | A typo in the host                                                                                                                                                                                  |
| `schema_missing`                        | The migrations were not applied to this project                                                                                                                                                     |
| `not_configured`                        | The secret is missing or misnamed                                                                                                                                                                   |

The result is kept for 30 seconds; wait before checking again.

## Part 3. Switch on sign-in (Claude Code, with your approval)

**10. Send me two values that are not secret:** the project URL (`https://<project-ref>.supabase.co`) and the **publishable** key (Supabase → **Settings** → **API Keys**; it starts with `sb_publishable_`; Supabase describes it as safe to expose). Never send the secret key. I add them and `AUTH_MODE=supabase` to the preview's configuration; your push approval deploys it. Creator screens then require sign-in; the participant demo stays open.

## Part 4. People

**11. First administrator.** Authentication → **Users** → your user → copy its user ID. Copy [supabase/manual/first_admin.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/manual/first_admin.sql), replace `<ADMIN-USER-ID>` (three places) with it, run. The last result lists who has access.

**12. Sign in.** Open https://ngg-simulation-studio-preview.dor-va.workers.dev and sign in with that account's email and password. Accounts that only use social login cannot sign in this way. An account without an NGG profile sees "אין גישה למערכת" (No access), which is the intended behaviour.

## If you need to undo it

Follow [SUPABASE_INTEGRATION.md](SUPABASE_INTEGRATION.md), section 10. From a tablet: delete the `NGG_DATABASE_URL` secret in Cloudflare; delete the two buckets in Storage; run [supabase/rollback/ngg_simulation_rollback.sql](https://github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/supabase/rollback/ngg_simulation_rollback.sql) in the SQL Editor; run the fingerprint and compare with step 2.
