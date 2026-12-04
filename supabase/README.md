# UPSA Supabase Setup

The SQL migrations in this folder are review drafts and do not run automatically. The member account and public profile pages connect to Supabase only after you configure `supabase/config.js` and apply the reviewed migrations to your project.

## Scope

The prepared architecture covers:

- Supabase Auth identities and application roles
- Member sign-up/sign-in, self-managed public profiles, and embedded public Instagram links
- Athlete profiles and identity-review records
- 2022-2026 ranking seasons, divisions, entries, leg points, and source records
- Future individual competition results
- Events and news
- A source-grounded public AI assistant with an optional own-membership-status lookup
- Athlete achievements and profile claims
- Admin activity logs
- Row Level Security
- Supabase Storage layout

The existing ranking data and ranking-derived athlete profiles remain unchanged. Member account controls are in the Athlete Dashboard; account email remains managed by Supabase Auth.

## Proposed structure

```text
supabase/
  migrations/
    20261119_001_initial_schema.sql
    20261119_002_rls_policies.sql
    20261121_003_member_profiles_and_instagram_reels.sql
    20261121_004_verified_athlete_profile_sync.sql
    20261121_005_member_profile_images_and_nationality.sql
    20261121_006_admin_membership_management.sql
    20261125_007_admin_dashboard_data_sync.sql
    20261203_008_events_notifications_account_security.sql
    20261205_009_membership_event_stats_content.sql
    20261205_010_athlete_identity_onboarding.sql
    20261205_011_numeric_athlete_ids.sql
    20261205_012_ai_assistant_support.sql
  functions/
    google-membership-sync/
      index.ts
    upsa-ai-chat/
      index.ts
  google-apps-script/
    Code.gs
  SQL_EDITOR_BASE_001_002.sql
  config.js
  client.js
  seed/
    historical-ranking-audit.json
  scripts/
    import-historical-rankings.example.mjs
  README.md
```

`SQL_EDITOR_BASE_001_002.sql` is a convenience copy of migrations 001 and 002 only. It is not the full 001–006 schema; review and test it before using it, and do not run it if either base migration has already been applied.

## Create a Supabase project

1. Create a new Supabase project.
2. Select a region near the intended website users.
3. Configure the project URL and public anon/publishable key in `supabase/config.js`. The anon key is intended for browser use; never use a service-role key or database password there.
4. Never place database passwords or service-role keys in this repository.
5. Enable email/password authentication.
6. Configure a supported local/deployed site URL and email redirect URLs, including `/dashboards/athlete.html` for dashboard password recovery.
7. Review the migration drafts with the database administrator.
8. Review and apply the SQL migration files to a staging project in filename order, including migrations 003 through 012.
9. Insert or verify the initial admin account and role through a controlled admin process.
10. Import the historical ranking source records through the repeatable script or a reviewed SQL/ETL process.
11. Compare imported counts and source hashes with the original JavaScript data.
12. Approve the data before production deployment.
13. Test public, signed-in, private-profile, and other-user requests in staging before production.

## Member accounts and public profiles

The Athlete Dashboard provides profile editing, account security, notification preferences, and Instagram Reel/post links. Members can upload or replace profile and cover images; public profiles embed Instagram links through Instagram's embed script. Standalone community profiles use the athlete-profile layout and display the member's saved photos, bio, home break, surf club, social links, theme, and Reels. Official rankings and results appear only for a verified athlete link. Videos are not downloaded, copied, or uploaded to this website.

The third migration creates separate `member_profiles` and `member_instagram_reels` tables. New profiles are private by default. Row Level Security allows each signed-in member to edit only their own profile and links. Public visitors can read only profiles marked public and the links attached to those profiles. By itself, this migration does not connect accounts to ranking-derived athlete profiles.

The fourth migration adds profile photo URL fields and verified account-to-athlete links. Members can submit an Athlete ID claim; only an UPSA-reviewed link appears on the public athlete page. The athlete directory and profile pages combine the account's approved public bio, display name, photos, social links, and Instagram embeds with the existing ranking data. The fifth migration adds ISO 3166-1 alpha-2 country/territory codes (plus `XK` for Kosovo) and the public `member-profile-images` Storage bucket. Members can upload JPG, PNG, or WebP profile and cover images up to 5 MB; authenticated writes are restricted to each member's own storage folder. Uploaded image URLs are publicly readable even when the member profile is private, so members should upload only images they are comfortable making public. Rankings, results, and achievements remain sourced from UPSA records and cannot be changed through member accounts. Conflicting or name-only ranking identities must not be linked as `id:<source-id>`.

Migration 010 adds the Athlete Dashboard choice for an existing or new athlete. Existing athletes submit their current Athlete ID for UPSA review; approval is limited to IDs present in synced ranking data, rejects IDs with conflicting names in the same year, and prevents an ID or account from being linked twice. Migration 011 aligns automatically issued IDs with the numeric format used by the rankings, selecting the next available five-digit number above existing IDs. It also converts unused `UPSA-N...` IDs already issued by migration 010 and keeps the account link and event-registration references intact. Administrators can see generated IDs in the **Athlete ID requests** view. To include a new athlete in future rankings, UPSA staff must put that exact ID in the workbook's Athlete ID column before syncing official results. New IDs do not create or alter ranking history by themselves.

## UPSA AI Assistant

The shared public-page loader and Athlete Dashboard can show the UPSA Assistant. It answers from published public rankings, events, CMS news, and reviewed website information. Public database reads use the caller's anon/authenticated Supabase client and remain subject to Row Level Security. The optional membership-status lookup is available only to a signed-in, email-confirmed member and returns only that member's latest application plan, review/payment status, and submission date. It does not expose application contact details, evidence, or payment credentials.

The assistant does not calculate rankings or infer unverified athlete links. Rankings, events, and CMS news must already be synced/published in Supabase; the older static news archive is linked but is not searched by the assistant. Check data freshness in the Admin dashboard before presenting the assistant as a live source of current records.

Chat history is kept in browser memory only and is not written to UPSA's database. Messages are sent to the configured AI provider for processing, so the interface warns visitors not to enter passwords, payment credentials, or sensitive documents. The Edge Function requests `store: false`; provider-side data handling remains subject to the provider's current terms and your account configuration. The service limits requests to 25 per 10 minutes per signed-in user or anonymous client address. Its rate-limit table contains keyed hashes, not chat transcripts or raw client addresses.

### Configure and deploy the UPSA Assistant

1. Review and apply `20261205_012_ai_assistant_support.sql` after migrations 001–011 in staging. Test both membership-status RPC access (confirmed user only) and the service-role-only rate-limit RPC before production.
2. Set `OPENAI_API_KEY` and `OPENAI_MODEL` as Supabase Function secrets. Use a model enabled for your OpenAI account that supports the Responses API and function calling. Never put the key in `supabase/config.js`, website code, Git, or chat:

   ```sh
   supabase secrets set OPENAI_API_KEY=YOUR_OPENAI_API_KEY OPENAI_MODEL=YOUR_SUPPORTED_MODEL
   ```

3. Confirm `supabase/config.toml` has `verify_jwt = false` for `upsa-ai-chat`. This lets anonymous visitors use public help; the function independently validates any supplied Supabase access token before enabling the private own-status tool.
4. Deploy the function:

   ```sh
   supabase functions deploy upsa-ai-chat --no-verify-jwt
   ```

5. Test from the website after confirming the function is configured: ask a general membership question, search an athlete and a published event, request an official ranking, and test the private status lookup with both a confirmed signed-in account and a signed-out browser. Confirm there is no private status in a signed-out response and that missing/unavailable source data is reported rather than guessed.
6. Monitor Supabase Edge Function logs and OpenAI usage/limits. Never log access tokens or chat content. Do not deploy until the reviewed migration is applied and the required secrets are set.

The sixth migration adds the private membership application inbox and administrator-only review functions. The `admin.html` screen requires a signed-in account whose existing `user_profiles.role` is `admin`. It lists the latest applications and Athlete ID claims, lets admins update application/payment statuses, and approves or rejects Athlete ID claims transactionally. Admin actions are recorded in `admin_activity_logs`. Application payment status is an administrative verification only; the website does not process payments.

Membership registration and renewal remain Google Forms. To sync their responses, deploy the `google-membership-sync` Edge Function and install the provided `Code.gs` in each form's response spreadsheet. The script can backfill existing rows and sync new submissions through the same authenticated endpoint. It uses a shared secret stored only in Supabase Function secrets and Google Apps Script Properties; never place the service-role key in the script or browser. Application responses are private to admins. The sync omits form fields whose names indicate card or bank account numbers, security codes, passwords, PINs, or bank login credentials. Do not collect those details in Google Forms.

### Configure the Google Forms sync

1. Apply migration 006 after migrations 003–005.
2. Install and authenticate the Supabase CLI, then link it to this project:

   ```sh
   supabase link --project-ref ydwxkabaxzpkqawrjppf
   ```

3. Generate a long random secret (at least 32 random bytes). On Windows PowerShell:

   ```powershell
   $bytes = New-Object byte[] 32
   $rng = New-Object System.Security.Cryptography.RNGCryptoServiceProvider
   $rng.GetBytes($bytes)
   $secret = [System.BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
   $secret
   ```

   Set that same value as the Edge Function secret and the `UPSA_WEBHOOK_SECRET` Script Property. Keep it private and do not commit it.
4. Deploy the function with JWT verification disabled because Google Apps Script does not have a Supabase user JWT. The function independently checks the shared secret on every request:

   ```sh
   supabase secrets set UPSA_FORMS_WEBHOOK_SECRET=YOUR_RANDOM_SECRET
   supabase functions deploy google-membership-sync --no-verify-jwt
   ```

5. In each Google Form, open its linked response spreadsheet. Add the contents of `supabase/google-apps-script/Code.gs` to that spreadsheet's Apps Script project. Restrict spreadsheet and script-editor access to trusted UPSA staff.
6. In Apps Script **Project Settings → Script Properties**, add:
   - `UPSA_SYNC_URL` = `https://ydwxkabaxzpkqawrjppf.supabase.co/functions/v1/google-membership-sync`
   - `UPSA_WEBHOOK_SECRET` = the same random secret set in Supabase
   - `UPSA_FORM_KEY` = a distinct label such as `new-members` or `renewals`
7. Add an installable trigger for `onMembershipFormSubmit`, selecting **From spreadsheet → On form submit**. Run `syncExistingMembershipResponses` once for the active response sheet to backfill existing entries. Retrying is safe; duplicate rows are ignored.
8. Submit a test response and confirm it appears in the Admin screen at `/admin.html`. Do not assume sync is active until this test succeeds for each form.

### Create the first administrator

Create the intended UPSA staff account through the normal account sign-up flow and confirm its email. Then, as the Supabase project owner, run this SQL once in the SQL Editor, replacing the email with that account's address:

```sql
select public.bootstrap_initial_admin('replace-with-admin-email@example.com');
```

Confirm the query returns one user UUID, then sign in at `/admin.html`. This bootstrap function is executable only by the database owner and refuses to run once an active administrator exists. Do not add a role selector to public registration and never put a service-role key or admin password in website code.

Review Athlete ID claims in `/admin.html` after migrations 007 and 010 are applied, rankings have been synced, and an admin account is configured. Verify the claimant and confirm the Athlete ID maps to one unique `id:<source-id>` profile in `athlete-data.js` before approving. Reject ambiguous IDs or ask for more evidence; do not approve based only on an exact name. The admin review functions update the claim, create the verified link, and write the audit log in one transaction.

Before deploying, review and apply the migrations in order in a staging Supabase project, enable email/password auth, configure the local/deployed site URL and email redirect URLs, and set the project URL and anon/publishable key in `supabase/config.js`. The Membership page explains when configuration is missing. Membership applications and payments remain handled by the existing UPSA registration forms. Serve the site over HTTPS in production.

## Database relationship diagram

```mermaid
erDiagram
  auth_users ||--o| user_profiles : "has"
  auth_users ||--o{ athlete_profile_claims : "submits"
  user_profiles ||--o{ athlete_profile_claims : "reviews"
  athletes ||--o{ athlete_name_variants : "has"
  athletes ||--o{ athlete_source_identities : "maps"
  athletes ||--o{ athlete_photos : "has"
  athletes ||--o{ athlete_profile_claims : "claimed"
  athletes ||--o{ athlete_achievements : "earns"
  athletes ||--o{ ranking_entries : "has"
  athletes ||--o{ competition_results : "has"
  seasons ||--o{ divisions : "contains"
  divisions ||--o{ ranking_entries : "contains"
  ranking_source_records ||--o{ ranking_entries : "produces"
  ranking_entries ||--o{ ranking_leg_points : "has"
  competitions ||--o{ competition_results : "contains"
  seasons ||--o{ competitions : "belongs"
  divisions ||--o{ competition_results : "uses"
  user_profiles ||--o{ news_articles : "authors"
  user_profiles ||--o{ admin_activity_logs : "performs"
  athletes ||--o{ athlete_identity_reviews : "reviewed"
```

`auth.users` remains separate from `public.athletes`. `user_profiles` is the application-level connection from an authenticated account to role and optional athlete identity.

## Core relationships

- One Supabase Auth user has zero or one application profile.
- An application profile may link to one athlete.
- An athlete may have many name variants and source identity mappings.
- A season has many divisions.
- A division belongs to one season.
- A ranking source record represents one original source row.
- One source record has one ranking entry.
- One ranking entry has many leg-point records.
- Competition results are separate from ranking entries and should not be inferred from leg points.
- One athlete may have many achievements and many competition results.
- Claims and identity reviews preserve unresolved or disputed mappings.

## Identity strategy

Source identity matching must preserve the existing frontend rules:

1. A verified source Athlete ID may create a source-identity mapping.
2. Mappings with one source name and no known conflict remain exact-ID candidates.
3. Exact-name matches may be provisional only when both source names normalize to the same name.
4. A source Athlete ID with multiple names in the same season/category remains conflicting and must not auto-merge.
5. Repeated source names within a division and season remain separate source rows or duplicate-name review cases.
6. Name-only rows from 2022-2024 must not be promoted to verified identities without independent review.
7. Manual identity review may create or update an athlete link, but must record reviewer, reason, evidence, and status.

## Storage layout

Use private-by-default objects and public read only for approved assets:

```text
athlete-photos/
  <athlete-uuid>/profile/
  <athlete-uuid>/cover/
events/
  <event-uuid>/
news/
  <article-uuid>/
site-content-images/
  <admin-user-uuid>/
```

Add file metadata in database tables rather than inferring ownership from filenames. Allow only verified administrator or permitted athlete profile operations to write. Do not copy random surfing stock photography into athlete folders.

Recommended buckets:

| Bucket | Public reads | Write access |
|---|---|---|
| `athlete-photos` | Verified public athlete photos | Admin; permitted linked player for their own profile |
| `member-profile-images` | Public member profile and cover images | Authenticated member in their own user-id folder |
| `event-images` | Published event images | Admin |
| `site-content-images` | Public CMS page and article images | Administrator in their own user-id folder |

## Events, registrations, notifications, and account deletion

Migration `20261203_008_events_notifications_account_security.sql` extends the existing `events` table rather than creating a parallel event system. It adds registration windows (stored as `timestamptz` and displayed in `Asia/Manila`), member account fields, event/ranking notification preferences, private member notifications, and event registrations. Apply it only after migrations 001–007 have been reviewed and tested in staging.

The migration marks existing and future static-list imports as `website_sync`. An event edited or created through the admin event editor is marked `admin`; the old website sync RPC will not overwrite admin-managed event fields. The existing public ranking workbooks and ranking source records are separate from member accounts and remain unchanged.

Event registration is available from `registration.html`. It collects participant details, region, one event and one division, proof of age, and a signed waiver for participants aged 18 and under. Files are stored in the private `event-registration-documents` bucket; only the owner and administrators can read them. Registrations are submitted only through `register_for_event(...)`: the database derives the user's single verified athlete link, snapshots the admin-set event fee, enforces paid Annual or event-specific One-Time Membership for National Tour events, and rejects ineligible age/division combinations. Annual Membership expires on December 31 of its application year. Junior surfers may choose Junior Boys/Girls or Open Longboard divisions, but not Open Shortboard; the single Masters division is for ages 40 and above. A unique constraint prevents more than one surfer registration for the same account and event. Event payment is recorded manually by an administrator as paid or unpaid; the website does not process payments. Member account deletion removes uploaded registration documents and registration records; official ranking and tour history remains in the source dataset.

Migration 009 adds the per-event entry fee, registration region and fee snapshot, manual registration payment status, and exact-email membership eligibility checks. The admin event view shows athlete and region totals and lets staff update payment status. The membership application review screen assigns One-Time Membership applications to an event; an application must be approved and its payment confirmed before the membership is active.

### Blog and page-content management

Migration 009 also creates `site_page_content` and the public `site-content-images` Storage bucket. From the admin dashboard's **Blogs & page content** view, administrators can publish or edit rich-text articles and editorial content blocks for the public page paths in the selector. Page content is appended without replacing interactive forms, event controls, or live ranking data. Images uploaded through this editor are public; use only images UPSA is authorized to publish. Public rendering sanitizes article and page HTML before inserting it into the site. Blog article content is stored in `news_articles` and published articles appear in the News archive.

Apply migrations 008 through 011 in order in staging before enabling registration, content publishing, or athlete onboarding in production. Sync the official ranking data before administrators approve existing Athlete ID requests.

Existing events have no entry fee until an administrator sets one, and their historical registrations are marked as unpaid with a zero fee snapshot; update historical payment data only after verifying it with UPSA records.

### Scheduled event notifications

The `scheduled-event-notifications` Edge Function checks a private shared secret and calls the service-role-only `generate_scheduled_event_notifications()` RPC. Notification inserts have unique idempotency keys, so an hourly retry does not duplicate the same event reminder. Deploy the function with the included `supabase/config.toml` setting, which disables gateway JWT verification only for this endpoint; the function itself verifies its 32-byte minimum secret.

1. Apply migration 008 in staging and confirm event publication, notification and document-storage RLS, and registration behavior.
2. Create a random secret of at least 32 bytes. Store it as an Edge Function secret and as a Supabase Vault secret. Do not commit it or put it in browser code.
3. Set the function secret and deploy:

   ```sh
   supabase secrets set UPSA_SCHEDULED_NOTIFICATIONS_SECRET=YOUR_RANDOM_SECRET
   supabase functions deploy scheduled-event-notifications
   supabase functions deploy delete-member-account
   ```

4. As the Supabase project owner, enable `pg_cron`, `pg_net`, and Vault if they are not already enabled. Store the function URL and the *same* shared secret in Vault:

   ```sql
   select vault.create_secret(
     'https://PROJECT_REF.supabase.co/functions/v1/scheduled-event-notifications',
     'upsa-event-notification-url',
     'UPSA scheduled event notification endpoint'
   );
   select vault.create_secret(
     'YOUR_RANDOM_SECRET',
     'upsa-event-notification-secret',
     'Shared secret for UPSA scheduled notification requests'
   );
   ```

5. Schedule the hourly job. Do not create a second job with the same name; inspect `cron.job` first and replace the old schedule deliberately if needed:

   ```sql
   select cron.schedule(
     'upsa-event-notifications-hourly',
     '0 * * * *',
     $job$
       select net.http_post(
         url := (
           select decrypted_secret
           from vault.decrypted_secrets
           where name = 'upsa-event-notification-url'
         ),
         headers := jsonb_build_object(
           'Content-Type', 'application/json',
           'x-upsa-schedule-secret', (
             select decrypted_secret
             from vault.decrypted_secrets
             where name = 'upsa-event-notification-secret'
           )
         ),
         body := '{}'::jsonb
       );
     $job$
   );
   ```

6. Confirm the job is running by checking `cron.job_run_details` and the Edge Function logs. The function returns the number of newly created notifications. Scheduled reminders are in-app notifications; email/push delivery is not configured.

### Member account deletion

The dashboard calls the `delete-member-account` Edge Function only after an explicit two-step confirmation. The function verifies the caller's Auth token, removes that user's own uploaded member-profile images, then asks Supabase Auth to delete that same user. The existing foreign keys cascade the member profile, claims, verified account link, notifications, and registrations. Official ranking source records and athlete tour history are not deleted. The service-role key is read only from the Edge Function environment and is never shipped to the browser.
| `news-images` | Published news images | Admin |

Every upload should have a database record. Use size limits and MIME allowlists, such as JPEG, PNG, and WebP, before enabling public buckets. Add malware and moderation review for player uploads. Store original and optimized image versions only when the CDN/storage workflow requires them.

## Administrator assignment

Do not add public registration fields for role selection.

The initial administrator must be assigned through the Supabase SQL Editor or another service-role-only administrative process after confirming the Auth identity belongs to UPSA. The profile trigger creates every new Auth identity with `role = 'player'`.

An existing verified administrator may later assign another admin through a secure server-only function or SQL process. Never create an admin from a browser RPC that accepts a public user-selected role.

Recommended bootstrap:

1. Create the UPSA account through Supabase Auth.
2. Confirm the email and promote only that account using `bootstrap_initial_admin` in the SQL Editor.
3. Test public, player, and admin requests in staging.
4. Keep project-owner access limited to trusted administrators.

## Current frontend integration

- Public rankings continue to use the 2022–2026 Excel workbooks. Ranking categories display vertically, and the season pages provide a cross-year search for athlete name, Athlete ID, and verified public homebreak. Public homebreak lookup follows the existing row-level security policies; private member profiles are not searched or exposed.
- Event listings load published events from Supabase and preserve the existing static cards as a fallback. Event detail and listing registration buttons open the participant registration form. The `register_for_event(...)` RPC enforces the verified-athlete link, registration window, division eligibility, and one-surfer-per-account/event limit in the database.
- The Athlete Dashboard displays attending/upcoming events, the latest official rankings, notifications, profile details, password recovery/update controls, and account deletion. Account deletion is handled by the `delete-member-account` Edge Function; official tour ranking history is retained.
- The Admin Dashboard can create, edit, publish, and delete events, inspect registrations, and export registration records. Static website event sync does not overwrite admin-managed events.
- The admin dashboard can sync ranking data to Supabase, but public rankings remain sourced from the workbook files. Do not remove or rewrite the workbooks as part of the database sync.
- News pages remain on their existing static data source; no news migration is included here.

The browser uses only the Supabase URL and public anon key configured in `supabase/config.js`. Never put a service-role key in website code. Preserve the existing identity safeguards and public profile URL format in future changes.
