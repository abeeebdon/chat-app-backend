# stormMe Backend

NestJS 12 API for the **stormMe** brainstorming chat app, backed by **Supabase Postgres**. It implements the original contract in [`guide.spec.md`](./guide.spec.md): rooms → channels → questions → answers, cookie-based auth compatible with the existing Next.js frontend, room-admin permissions and a super admin console. [`guide.md`](./guide.md) is the frontend integration guide and [`endpoint.md`](./endpoint.md) lists every endpoint with permissions.

## Integration with the frontend

**Chosen integration option: separate port + Next.js rewrites.** Run this API on its own port (default `3000`, configurable with `PORT`) and have the Next.js app proxy same-origin `/api/*` requests to it, so the `httpOnly` session cookie stays same-origin and no CORS is needed:

```ts
// next.config.ts (frontend)
const nextConfig = {
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${process.env.API_URL ?? 'http://localhost:3000'}/api/:path*`,
      },
    ];
  },
};
```

If you call the API cross-origin directly instead, you must enable CORS with `credentials: true` and a matching cookie policy.

## Tech stack

- NestJS 12, TypeScript 6, ESM (`nodenext`, relative imports end in `.js`)
- `@supabase/supabase-js`: **Supabase Auth** (email/password, confirmation/recovery OTP emails, admin user management) + service-role Postgres access
- `zod` for validation, `cookie-parser` for the session cookie
- Vitest + Supertest for tests, oxlint + Prettier for lint/format

## Setup

```bash
npm install
```

### Environment variables (`.env`)

| Variable                          | Required    | Purpose                                                                                                                                          |
| --------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `SUPABASE_URL`                    | yes         | Supabase project URL (used by `SupabaseService`).                                                                                                |
| `SUPABASE_SECRET_KEY`             | yes         | Service-role key: table access and Supabase Auth admin API (`admin.*`). Never expose it to clients.                                              |
| `SUPABASE_PUBLISHABLE_KEY`        | yes         | Publishable/anon key: used for user-facing Supabase Auth calls (`signUp`, `signInWithPassword`, `verifyOtp`, `resend`, `resetPasswordForEmail`). |
| `PORT`                            | no          | API port, defaults to `3000`.                                                                                                                    |
| `AUTH_SECRET`                     | recommended | HMAC secret for the `stormme_session` cookie (must match the frontend). Falls back to the dev secret `stormme-dev-session-secret`.               |
| `NODE_ENV`                        | no          | `production` makes the `stormme_session` cookie `Secure`.                                                                                        |
| `SEED_PASSWORD`                   | no          | Password for seeded demo Supabase Auth users (default `StormMe123!`).                                                                            |
| `JWT_SECRET`, `SUPABASE_JWKS_URL` | no          | Not read by the current code.                                                                                                                    |

### Database schema

The SQL migration lives in [`supabase/migrations/20261222000000_stormme_schema.sql`](./supabase/migrations/20261222000000_stormme_schema.sql). It creates `accounts`, `otp_codes`, `rooms`, `room_members`, `channels`, `questions` and `answers` with cascading foreign keys and RLS enabled (the service-role key bypasses RLS, so authorization is enforced in the Nest guards/services).

With Supabase Auth, credentials live in Supabase's `auth.users`; the `accounts` table is the app profile/role table (linked by lowercased email) and `password_hash` + `otp_codes` are legacy/unused columns/table kept for schema compatibility.

Apply the migration with either:

- Supabase CLI: `supabase db push` (or `supabase start && supabase db reset` locally), or
- paste the SQL into the Supabase SQL editor.

### Supabase Auth setup

- **Email confirmations must be enabled** so Supabase sends the sign-up OTP the frontend verifies with `/api/auth/otp/verify`:
  - Local: `supabase/config.jsonc` already sets `auth.email.enable_confirmations: true` and custom `confirmation`/`recovery` templates (`supabase/templates/*.html`) that include `{{ .Token }}`. Restart the local stack after changing config (`supabase stop && supabase start`); emails are captured by Inbucket at `http://127.0.0.1:54324` (also printed by the CLI).
  - Hosted project: Authentication → Providers → Email → enable **Confirm email**, and edit the **Confirm signup** and **Reset password** email templates to include `{{ .Token }}` (the 6-digit code the frontend expects), then configure SMTP for production email delivery.
- The backend uses `SUPABASE_PUBLISHABLE_KEY` for user auth calls and `SUPABASE_SECRET_KEY` for admin calls (confirming/deleting users, updating passwords, table queries).

### Seed data

```bash
npm run seed
```

Creates the demo users in Supabase Auth (`superadmin@stormme.app`, `admin@stormme.app`, `member@stormme.app`, confirmed, password `SEED_PASSWORD` / `StormMe123!`), their app `accounts` rows, plus the demo rooms `launch-lab`, `core-team`, `side-sparks`, `research-guild`, `fresh-start` with `admin@stormme.app` as room admin and a `#questions` channel each. Run it after the migration.

## Scripts

```bash
npm run start:dev    # watch mode
npm run start        # run once
npm run build        # nest build
npm run start:prod   # node dist/main
npm run seed         # seed demo accounts/rooms
npm test             # unit tests
npm run test:e2e     # e2e tests (boots AppModule)
npm run lint         # oxlint --type-aware
npm run format       # prettier
```

## Project structure

```text
src/
  main.ts                     Bootstrap; listens on PORT ?? 3000
  app.setup.ts                Global prefix 'api', cookie-parser, HttpExceptionFilter (also used by e2e tests)
  app.module.ts               Wires Config, Supabase, Common, Auth, Workspace, Rooms, Channels, Questions, Admin modules
  common/
    data/                     Row types, DTOs, Snapshot loader (DataService), Room/Channel/Message mappers
    session/                  SessionService (signed cookie), SessionGuard, @CurrentViewer()
    roles/                    SuperAdminGuard
    filters/                  HttpExceptionFilter -> { error: message }
    validation/               ZodValidationPipe -> 422 with the first Zod issue message
    utils/                    formatTime/lastActive/initials/nameFromEmail, slugify, ids
  auth/                       auth.controller (session/login/register/otp/password), auth.service (Supabase Auth), auth.schemas
  workspace/                  GET /api/workspace
  rooms/                      RoomsController/Service, RoomAccessService (member/admin/view checks), schemas
  channels/                   ChannelsController/Service (channels + PATCH/DELETE/read), schemas
  questions/                  QuestionsController/Service (questions + answers CRUD), schemas
  admin/                      AdminController/Service (super admin console), schemas
  supabase/                   SupabaseService (service-role client + publishable auth client)
supabase/
  migrations/20261222000000_stormme_schema.sql
  templates/                  Supabase Auth confirmation/recovery email templates ({{ .Token }})
  config.jsonc                Local Supabase CLI config (email confirmations enabled)
scripts/seed.mjs              Demo data seeder
test/app.e2e-spec.ts          E2E smoke tests
```

## Authentication & session

- **Authorization header (preferred):** protected endpoints accept `Authorization: Bearer <token>`. The token can be:
  - a **Supabase Auth access token** (returned by `POST /api/auth/login` as `accessToken`), verified with `supabase.auth.getUser(token)`; or
  - the signed `stormme_session` token (below).
- **Cookie fallback:** `stormme_session` — `httpOnly`, `sameSite: "lax"`, `secure` only in production, `path: "/"`, `maxAge` 7 days; set by `POST /api/auth/otp/verify`.
- **Signed token format** (same as the frontend's `features/auth/session.ts`):
  `base64url(JSON.stringify({ email, role, expiresAt })) + "." + base64url(HMAC_SHA256(base64urlPayload, AUTH_SECRET))`,
  with `role` ∈ `{ "member", "superadmin" }` and `expiresAt` in epoch milliseconds.
- `ViewerService` resolves the request credentials (Bearer header first, then cookie), verifies them and reloads the `accounts` row from Postgres (so role changes apply immediately). `SessionGuard` uses it on every protected route; `GET /api/session` uses the same logic.
- **Supabase Auth is the identity provider** (`@supabase/supabase-js`), using email + password. Supabase stores the password hash and sends the signup confirmation OTP and password-reset OTP emails (see “Supabase Auth setup” above).
- **Register** (`POST /api/auth/register`) calls `supabase.auth.signUp({ email, password, options: { data: { name } } })` and returns `201 { message: 'Registered successfully', data: { email } }`. Supabase emails the 6-digit confirmation code.
- **OTP verify** (`POST /api/auth/otp/verify`) calls `supabase.auth.verifyOtp({ email, token, type: 'signup' })`, syncs/creates the local `accounts` row with `email_verified = true` and sets the `stormme_session` cookie, returning `200 { viewer }`. Invalid/expired code → `400`.
- **Login** (`POST /api/auth/login`) calls `supabase.auth.signInWithPassword`. `email_not_confirmed` → `403 "Please verify your email before signing in."`; bad credentials → `401 "Invalid email or password."`. On success it syncs the local account and returns `200 { message: 'Login succesfully', data: account, accessToken, refreshToken }` (Supabase tokens; no cookie is set — send `accessToken` as `Authorization: Bearer`).
- **Forgot/reset password** (`/auth/forgot-password`, `/auth/reset-password`): `resetPasswordForEmail` sends the recovery token; reset verifies it with `verifyOtp({ type: 'recovery' })` and updates the password through `supabase.auth.admin.updateUserById`.
- `accounts.email_verified` mirrors Supabase's confirmation state (synced on OTP verify, login and Bearer verification); `accounts.role` remains the source of `superadmin`/`member`.

## Roles & permissions

- **Structural role** on `accounts.role`: `member` (default for every account) or `superadmin`. Only a super admin can create another super admin (`POST /api/admin/super-admins`) or change roles (`PATCH /api/admin/accounts/:email/role`); a super admin cannot demote themselves (`403`).
- **Room admin** is per room (`room_members.is_admin`). Creating a room makes you both a member and room admin; room admins can add/remove members, promote/demote admins (never the last admin), create/update/delete channels, post/edit/delete questions, and see the room `inviteCode`.
- **Members** can browse/join rooms, read room/channel/question data, answer questions, and edit/delete their own questions/answers.
- **Super admins** can read any room without membership (read-only unless they are also a room admin) and use all `/api/admin/*` endpoints.

## API reference (all under `/api`)

### Auth & session

| Method | Endpoint                | Access           | Body                                                          | Response                                                    |
| ------ | ----------------------- | ---------------- | ------------------------------------------------------------- | ----------------------------------------------------------- |
| GET    | `/session`              | header or cookie | —                                                             | `{ viewer }` (checks `Authorization: Bearer` or cookie)     |
| POST   | `/auth/register`        | public           | `{ name, email, password, confirmPassword?, acceptedTerms? }` | `201 { message, data: { email } }`                          |
| POST   | `/auth/otp/verify`      | public           | `{ email, code }`                                             | `200 { viewer }` + cookie                                   |
| POST   | `/auth/otp/resend`      | public           | `{ email }`                                                   | `202 { ok: true }`                                          |
| POST   | `/auth/forgot-password` | public           | `{ email }`                                                   | `202 { ok: true }`                                          |
| POST   | `/auth/reset-password`  | public           | `{ email, code, password, confirmPassword? }`                 | `200 { ok: true }`                                          |
| POST   | `/auth/login`           | public           | `{ email, password }`                                         | `200 { message, data: account, accessToken, refreshToken }` |
| POST   | `/auth/logout`          | header or cookie | —                                                             | `204` + clears cookie                                       |

### Workspace & rooms

| Method | Endpoint                        | Access                     | Response                                                                       |
| ------ | ------------------------------- | -------------------------- | ------------------------------------------------------------------------------ |
| GET    | `/workspace`                    | member                     | `{ viewer, rooms, discoverableRooms, stats: { rooms, channels, unread } }`     |
| GET    | `/rooms`                        | member                     | `Room[]` (rooms the viewer is in)                                              |
| GET    | `/rooms/discoverable?q=`        | member                     | `Room[]` (rooms the viewer is not in; searches name/description/channel names) |
| POST   | `/rooms`                        | member                     | `201 { room }` (creator becomes member + room admin, `#questions` created)     |
| GET    | `/rooms/:roomId`                | room member or super admin | `{ room }`                                                                     |
| DELETE | `/rooms/:roomId`                | super admin                | `204` (cascades channels/questions/answers/members)                            |
| GET    | `/rooms/:roomId/members`        | room member or super admin | `{ members: { email, name, initials, isRoomAdmin }[] }`                        |
| POST   | `/rooms/:roomId/members`        | room admin                 | `201 { member }`; `409` if already a member                                    |
| DELETE | `/rooms/:roomId/members/:email` | room admin                 | `204`                                                                          |
| POST   | `/rooms/:roomId/admins`         | room admin                 | `200 { adminEmails }`                                                          |
| DELETE | `/rooms/:roomId/admins/:email`  | room admin                 | `204` (never removes the last admin)                                           |
| POST   | `/rooms/join`                   | member                     | `200 { room }` (idempotent)                                                    |
| POST   | `/rooms/join-invite`            | member                     | `200 { room }`; wrong code `403`, already a member `409`                       |
| GET    | `/invites/:inviteCode`          | member                     | `200 { room, inviteCode }`                                                     |

### Channels

| Method | Endpoint                                  | Access                     | Response                                |
| ------ | ----------------------------------------- | -------------------------- | --------------------------------------- |
| GET    | `/rooms/:roomId/channels`                 | room member or super admin | `Channel[]`                             |
| POST   | `/rooms/:roomId/channels`                 | room admin                 | `201 { channel }`; duplicate name `409` |
| GET    | `/rooms/:roomId/channels/:channelId`      | room member or super admin | `{ channel }`                           |
| PATCH  | `/rooms/:roomId/channels/:channelId`      | room admin                 | `200 { channel }` (`{ description? }`)  |
| DELETE | `/rooms/:roomId/channels/:channelId`      | room admin                 | `204`                                   |
| POST   | `/rooms/:roomId/channels/:channelId/read` | room member                | `204`                                   |

### Questions & answers

| Method | Endpoint                                                           | Access                        | Response                |
| ------ | ------------------------------------------------------------------ | ----------------------------- | ----------------------- |
| GET    | `/rooms/:roomId/channels/:channelId/questions`                     | room member or super admin    | `Message[]`             |
| GET    | `/rooms/:roomId/channels/:channelId/questions/:questionId`         | room member or super admin    | `{ question, answers }` |
| POST   | `/rooms/:roomId/channels/:channelId/questions`                     | **room admin**                | `201 { question }`      |
| POST   | `/rooms/:roomId/channels/:channelId/questions/:questionId/answers` | room member                   | `201 { answer }`        |
| PATCH  | `.../questions/:questionId`                                        | question author or room admin | `200 { question }`      |
| PATCH  | `.../questions/:questionId/answers/:answerId`                      | answer author                 | `200 { answer }`        |
| DELETE | `.../questions/:questionId`                                        | question author or room admin | `204`                   |
| DELETE | `.../questions/:questionId/answers/:answerId`                      | answer author or room admin   | `204`                   |

### Super admin console (`/admin`)

All require `viewer.role === "superadmin"` (`403` otherwise; `401` without a session).

| Method | Endpoint                      | Body / Query                         | Response                                                                                                  |
| ------ | ----------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| GET    | `/admin/overview`             | —                                    | `{ rooms, channels, questions, answers, accounts, superAdmins, roomAdmins, members }`                     |
| GET    | `/admin/rooms`                | `?q=`                                | `{ rooms: { room, channelCount, questionCount, answerCount }[] }`                                         |
| DELETE | `/admin/rooms/:roomId`        | —                                    | `204`                                                                                                     |
| GET    | `/admin/questions`            | `?limit=6`                           | `{ questions: { id, text, authorEmail, time, roomId, roomName, channelId, channelName, answerCount }[] }` |
| GET    | `/admin/accounts`             | `?q=`                                | `{ accounts: { email, role, roomCount, roomAdminCount }[] }`                                              |
| POST   | `/admin/super-admins`         | `{ email }`                          | `201 { account }` (`409` if already a super admin)                                                        |
| PATCH  | `/admin/accounts/:email/role` | `{ role: "member" \| "superadmin" }` | `200 { account }` (`403` when demoting self)                                                              |

### Errors & validation

- Every error body is `{ "error": "Human readable message" }`.
- Status codes: `400` malformed JSON/missing field or invalid OTP, `401` missing/invalid session, `403` not allowed, `404` unknown room/channel/question/invite/member, `409` conflicts, `422` validation failures with the exact client Zod messages from `guide.md` (see the Zod schemas in `auth/`, `rooms/`, `channels/`, `questions/`, `admin/`).
- Unknown server errors return `500 { "error": "Something went wrong. Please try again." }` and are logged.
- `authorId` is always the verified session email; request body identity fields are ignored.

## WebSocket/streaming note

This backend is REST-only; the frontend's `store/workspace-slice.ts` and `features/rooms/repository.ts` can be swapped for `fetch` calls against these endpoints (see guide Section 12).

## Decisions & gaps

- Implemented the optional endpoints for channel update/delete/read and question/answer edit/delete. The optional `/api/me/*` profile/settings endpoints and `DELETE /api/admin/accounts/:email` are not implemented.
- Transactions: `createRoom` inserts room + membership + default channel and deletes the room (cascade) if a follow-up insert fails; room deletion relies on FK cascades.
- OTP delivery uses Supabase Auth email: local dev uses Inbucket (`http://127.0.0.1:54324`); hosted projects need **Confirm email** enabled, SMTP configured, and templates updated to show `{{ .Token }}`.
- `otp_codes` table and `accounts.password_hash` column from the earlier local-auth version are no longer read/written (kept in the schema for compatibility).
- Each endpoint queries only the tables it needs (e.g. a single room/channel loads its own members, channels, questions and answers; `/api/admin/overview` uses count queries; workspace loads all rooms because it returns both joined and discoverable rooms). Add indexes/pagination as data grows.
- Next.js `rewrites()` is the intended frontend integration; no CORS is configured.

## Testing

```bash
npm test          # session token format/tampering/expiry + validation message contract
npm run test:e2e  # boots AppModule: public session route, 422 validation, 401 guard
```
# chat-app-backend
