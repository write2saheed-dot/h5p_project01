# Supabase backend (H5P tracking)

Static H5P content stays on GitHub Pages. This folder is deployed to **Supabase** (database, auth, edge functions).

## One-time setup

1. Create a project at [supabase.com](https://supabase.com).
2. Install CLI: `npm i -g supabase` (or use `npx supabase`).
3. Link: `supabase link --project-ref YOUR_REF`
4. Apply migrations: `supabase db push`
5. Set secrets:
   ```bash
   supabase secrets set FINISH_TOKEN_SECRET="$(openssl rand -base64 32)"
   supabase secrets set REQUIRE_ASSIGNMENT=true
   ```
6. Deploy functions:
   ```bash
   supabase functions deploy finish-token
   supabase functions deploy h5p-finished
   supabase functions deploy check-access
   supabase functions deploy assignments
   supabase functions deploy course-report
   supabase functions deploy xapi-ingest
   ```
7. **Auth → URL configuration**: add your GitHub Pages origin and `.../login.html` to redirect allow list.
8. Copy **Project URL** and **anon key** into [`../assets/tracking/config.js`](../assets/tracking/config.js).
9. Sign up once via `login.html`, then promote your user:
   ```sql
   update public.profiles set role = 'admin' where email = 'you@school.example';
   ```

## Pilot test checklist

| Step | Action | Expected |
|------|--------|----------|
| 1 | Admin signs in at `login.html` | Session established |
| 2 | `assign.html` → assign learner email to `waves-and-light` | Row in `course_assignments` |
| 3 | Learner magic link sign-in → open `waves-and-light.html` | H5P loads |
| 4 | Unassigned user opens same lesson | “Not assigned” message |
| 5 | Learner completes Interactive Book | `course_attempts` + assignment `completed` |
| 6 | `dashboard.html?course=waves-and-light` | Reporter sees score and status |

## Local functions (optional)

```bash
supabase start
supabase functions serve --env-file supabase/.env.local
```

Create `supabase/.env.local` with `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `FINISH_TOKEN_SECRET`.