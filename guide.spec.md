# stormMe — Backend Guide (NestJS + Supabase)

This document is the **contract** you must implement. It describes what the
existing **stormMe** Next.js frontend already expects from an HTTP API, so that
the current demo backend (a Redux store persisted to `localStorage`) can be
replaced with a real **NestJS + Supabase** backend.

Read this guide top to bottom before writing any code. The frontend is **not**
going to be rewritten for you — the backend must conform to the shapes,
endpoints, cookie and error conventions described here.

---

## 1. What stormMe is

A brainstorming chat app. Work is organised as:

```
Rooms → Channels → Questions → Answers
```

- A **room** is a workspace for a brainstorming topic. Anyone can create one.
- A room holds **channels** (e.g. `#questions`, `#design`, `#research`).
- A channel holds **questions** posted by room admins.
- Every question has a **thread of answers**, posted by any room member.

The product also has a **super admin console** (`/admin`) for app-wide stats and
user/role management.

The app's problem statement: make it easy to organise brainstorming sessions and
catch up on ones you missed. (Missed-session recaps/summaries are the product's
future direction; they are **not** required for this backend — only what is
listed below.)

---

## 2. Current state & goal

Today the frontend keeps all workspace data in a browser-persisted Redux store
(`store/`, localStorage key `stormme:state`) and mutates it through functions in
`features/rooms/repository.ts`. Auth is a signed session cookie set by Next.js
server actions (`features/auth/actions.ts`).

**Your job:** build a NestJS service backed by Supabase Postgres that exposes the
`/api` endpoints in this guide, so multiple users share real data. The frontend's
React Query hooks already call the repository functions — those will be swapped
to `fetch()` calls against your API, so **match the contract exactly**.

---

## 3. Tech constraints & integration

- **Frontend:** Next.js 16 (App Router), React 19, TypeScript, React Query,
  Redux (for the session viewer + UI preferences only).
- **Base URL:** the frontend calls same-origin `/api/*` with JSON bodies.
- **Integration options (pick one, state it in your README):**
  - **Recommended:** NestJS listens on a separate port (e.g. `http://localhost:3001`)
    and Next.js proxies `/api/*` to it via `rewrites()` in `next.config.ts`. This
    keeps the `httpOnly` cookie same-origin and avoids CORS.
  - Alternative: NestJS serves the full app/API and the Next.js frontend is
    replaced or reverse-proxied (e.g. nginx). If you choose cross-origin, you
    must set CORS with `credentials: true` and a matching `SameSite` policy.
- **Cookie:** the frontend's `proxy.ts` route protection and
  `app/api/session/route.ts` already read a signed cookie named
  `stormme_session`. **Keep this cookie compatible** (Section 9) so route
  protection and `/api/session` keep working without frontend changes.

---

## 4. Core types (JSON shapes the frontend expects)

```ts
type Viewer = { email: string; role: "superadmin" | "member" };

type Room = {
  id: string; // slug, e.g. "launch-lab"
  name: string;
  description: string;
  icon: "rocket" | "users" | "sparkles";
  accent: string; // tailwind gradient classes (presentation only)
  memberCount: number;
  lastActive: string; // display string, e.g. "5 min ago" or "Just now"
  joined: boolean; // true when the signed-in viewer is a member
  adminEmails: string[]; // functional room-admin title (lowercased emails)
  members: string[]; // member emails (lowercased)
  inviteCode: string; // only returned to room admins / super admins
  channels: Channel[];
};

type Channel = {
  id: string; // unique, e.g. "launch-lab-questions"
  name: string; // lowercase, single-dashes, e.g. "exam-prep"
  description: string;
  memberCount: number;
  favoriteCount: number;
  unread: number; // per-viewer unread count (0 is fine for MVP)
  icon: "hash" | "palette" | "code" | "send" | "sparkles";
  accent: string;
  messages: Message[]; // questions
};

type Message = {
  // a question, posted by a room admin
  id: string;
  authorId: string; // author email
  time: string; // "HH:MM"
  text: string;
  reactions?: { emoji: string; count: number }[];
  attachments?: {
    id: string;
    name: string;
    meta: string;
    label: string;
    previewTitle?: string;
  }[];
  replies?: ThreadReply[]; // answers
};

type ThreadReply = {
  // an answer in a question's thread
  id: string;
  authorId: string; // author email
  time: string; // "HH:MM"
  text: string;
  attachments?: Message["attachments"];
};
```

> **Timestamps note.** The types use display strings (`time: "HH:MM"`,
> `lastActive: "5 min ago"`). Easiest for zero frontend change: persist real
> timestamps in Supabase but **return the display strings** computed server-side
> (the repository already formats `time` as `HH:MM` via `Intl.DateTimeFormat`
> and uses `"Just now"` for freshly created rooms). For MVP, `unread` and
> `favoriteCount` may always be `0`; `reactions`/`attachments` may be omitted.

---

## 5. Roles & permissions (critical)

Roles are **functional, not structural**:

- **Structural role** — stored on the account, value `"superadmin" | "member"`.
  Every new account is a **member**. There is **no sign-up path** to become a
  super admin; super admins are created only by an existing super admin (or a
  seed).
- **Room admin** — a _title scoped to one room_, stored in `room.adminEmails[]`.
  You become a room admin by **creating** a room, or when another room admin
  **promotes** you (Make admin). It is not a global role.

### Permission matrix

| Operation                                                                                      | Who                                                 |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Sign in, browse own rooms, search/join discoverable rooms, open joined rooms, answer questions | any authenticated member                            |
| Create a room (becomes its member **and** room admin)                                          | any authenticated member                            |
| Create channels, add members, copy invite link, promote members to room admin, post questions  | **room admin** of that room                         |
| Open any room without membership                                                               | super admin (read-only unless also member/admin)    |
| Delete rooms, view all rooms/accounts/questions, change account roles, add super admins        | **super admin**                                     |
| Sign up as super admin                                                                         | **never** — only via `POST /api/admin/super-admins` |

Every protected endpoint must re-verify the session, the structural role **and**
room membership server-side (the Next proxy only does an optimistic cookie
check). Never trust request body values like `authorId` or `email` for identity
or authorisation — always use the verified session email.

---

## 6. Error & response conventions

- All bodies are JSON.
- Errors are always `{ "error": "Human readable message" }`.

| Status | When                                                                          |
| ------ | ----------------------------------------------------------------------------- |
| `400`  | Malformed JSON / missing field                                                |
| `401`  | No or invalid session cookie                                                  |
| `403`  | Signed in but not allowed (not room admin / not super admin / not a member)   |
| `404`  | Room / channel / question / invite not found                                  |
| `409`  | Conflict (channel name taken, email already a member / already admin)         |
| `422`  | Validation failure (messages must match the client Zod messages in Section 7) |

> Important: the frontend surfaces `error` directly to the user and treats a
> successful mutation as one that returns **no** `error` field (or a `success`
> field). Validation error messages should be human-friendly and match the
> client copy in Section 7.

---

## 7. Validation rules (mirror the client Zod schemas)

Source files: `features/auth/validation.ts`, `features/rooms/validation.ts`,
`features/channels/validation.ts`, `features/admin/validation.ts`. Reproduce
these exact rules and messages (use the same message text where shown).

### Auth

- **email** (everywhere): non-empty → `"Enter your email address."`, then valid
  email → `"Enter a valid email address."` Normalise with `.trim().toLowerCase()`.
- **login**: `{ email, password }`; password non-empty → `"Enter your password."`
- **register**: `{ name, email, password, confirmPassword, acceptedTerms }`
  - name non-empty → `"Enter your full name."`
  - password ≥ 8 chars → `"Use at least 8 characters."`
  - `acceptedTerms` must be true → `"Please accept the terms to continue."`
  - password === confirmPassword → `"Passwords do not match."`
- **forgot-password**: `{ email }` (email rule above).
- **reset-password**: `{ email, code, password }` — password ≥ 8, and a
  `confirmPassword`/matching check → `"Passwords do not match."` (the client
  schema also validates `code` as 6 digits).
- **otp**: `{ email, code }` — code matches `/^\d{6}$/` →
  `"Enter all 6 digits of the verification code."`

### Rooms

- **createRoomSchema** `{ name, description }`
  - name 3–40 chars → `"Room name must be at least 3 characters."` /
    `"Keep the room name under 40 characters."`
  - description 10–160 chars → `"Describe the room in at least 10 characters."` /
    `"Keep the description under 160 characters."`
- **addMemberSchema** `{ email }` — email rule above.
- **createChannelSchema** `{ name, description }`
  - name: trimmed, lowercased, 2–24 chars, regex `/^[a-z0-9]+(?:-[a-z0-9]+)*$/` →
    `"Channel name must be at least 2 characters."` /
    `"Keep the channel name under 24 characters."` /
    `"Use lowercase letters, numbers and single dashes only."`
  - description: ≤ 120 chars → `"Keep the description under 120 characters."`

### Channels (questions & answers)

- **questionSchema** `{ text }` — 3–500 chars →
  `"Write at least a few words."` / `"Keep it under 500 characters."`
- **answerSchema** `{ text }` — 1–500 chars →
  `"Write an answer first."` / `"Keep it under 500 characters."`

### Admin

- **addSuperAdminSchema** `{ email }` — email rule above.
- **assignRoleSchema** `{ email, role }` — `role` is `"member" | "superadmin"`.

---

## 8. API reference

Every route below is under `/api`. **Auth** = valid `stormme_session` cookie.

### 8.1 Auth & session

| Method | Endpoint                    | Access        | Body                        | Response                                     |
| ------ | --------------------------- | ------------- | --------------------------- | -------------------------------------------- |
| `GET`  | `/api/session`              | public        | —                           | `200 { viewer: Viewer \| null }`             |
| `POST` | `/api/auth/login`           | public        | `{ email, password }`       | `200 { viewer }` + set cookie                |
| `POST` | `/api/auth/register`        | public        | `{ name, email, password }` | `201 { otpRequired: true }` (no session yet) |
| `POST` | `/api/auth/otp/verify`      | public        | `{ email, code }`           | `200 { viewer }` + set cookie                |
| `POST` | `/api/auth/otp/resend`      | public        | `{ email }`                 | `202 { ok: true }`                           |
| `POST` | `/api/auth/forgot-password` | public        | `{ email }`                 | `202 { ok: true }`                           |
| `POST` | `/api/auth/reset-password`  | public        | `{ email, code, password }` | `200 { ok: true }`                           |
| `POST` | `/api/auth/logout`          | authenticated | —                           | `204` + clear cookie                         |

**Business rules:**

- **register** creates a **member** account (never accepts or honours a `role`
  field). It returns `201 { otpRequired: true }` and does **not** set a session.
  Generate a 6-digit OTP, store it (hashed, with a ~10 minute expiry) and
  deliver it (email provider / Supabase Auth / console log in dev). If the email
  already exists: re-send the OTP (do not leak whether the account existed).
- **otp/verify**: check the code, mark the account verified, set the session
  cookie for that member → `200 { viewer }`. Invalid/expired → `400` or `401`
  with a friendly message.
- **login**: verify email+password (bcrypt/argon2 compare). If the account is
  not yet verified, treat as `403`/`400` with a message telling the user to
  verify, or allow it — **pick one and document it** (the demo signs in any
  email; the real backend should verify credentials).
- **logout**: clear the cookie → `204`.
- Passwords must be hashed (argon2id or bcrypt). Never store plaintext.

### 8.2 Workspace & rooms

| Method   | Endpoint                            | Access                    | Body / Query                            | Response                                                                   |
| -------- | ----------------------------------- | ------------------------- | --------------------------------------- | -------------------------------------------------------------------------- |
| `GET`    | `/api/workspace`                    | authenticated             | —                                       | `{ viewer, rooms, discoverableRooms, stats: { rooms, channels, unread } }` |
| `GET`    | `/api/rooms`                        | authenticated             | —                                       | `200 Room[]` — rooms the viewer is a member of                             |
| `GET`    | `/api/rooms/discoverable`           | authenticated             | `?q=` (name/description/channel search) | `200 Room[]` — rooms the viewer is **not** a member of                     |
| `POST`   | `/api/rooms`                        | authenticated             | `{ name, description }`                 | `201 { room }`                                                             |
| `GET`    | `/api/rooms/:roomId`                | member **or** super admin | —                                       | `200 { room }` (details + stats)                                           |
| `DELETE` | `/api/rooms/:roomId`                | super admin               | —                                       | `204`                                                                      |
| `GET`    | `/api/rooms/:roomId/members`        | member **or** super admin | —                                       | `200 { members: { email, name, initials, isRoomAdmin }[] }`                |
| `POST`   | `/api/rooms/:roomId/members`        | room admin                | `{ email }`                             | `201 { member }`; `409` if already a member                                |
| `DELETE` | `/api/rooms/:roomId/members/:email` | room admin                | —                                       | `204`                                                                      |
| `POST`   | `/api/rooms/:roomId/admins`         | room admin                | `{ email }`                             | `200 { adminEmails }`; `409` if already admin                              |
| `DELETE` | `/api/rooms/:roomId/admins/:email`  | room admin                | —                                       | `204` (never remove the **last** room admin)                               |
| `POST`   | `/api/rooms/join`                   | authenticated             | `{ roomId }`                            | `200 { room }`                                                             |
| `POST`   | `/api/rooms/join-invite`            | authenticated             | `{ roomId, inviteCode }`                | `200 { room }`; `403/404` on bad code                                      |
| `GET`    | `/api/invites/:inviteCode`          | authenticated             | —                                       | `200 { room, inviteCode }`                                                 |

**Business rules:**

- **createRoom**: slug the name (`slugify`: lowercase, non-alphanumerics → `-`,
  trim leading/trailing dashes, fallback `"room"`). Ensure uniqueness by
  appending `-1`, `-2`, … The creator is added to **both** `members` and
  `adminEmails`. A default `#questions` channel (id `${roomId}-questions`,
  name `questions`, description `"Questions from the room admin — answer in the thread"`,
  icon `hash`) is created with the room. `icon: "sparkles"` by default.
- **GET /api/rooms/:roomId**: return the room **plus** its channels and stats;
  `inviteCode` is returned **only** when the viewer is a room admin of that room
  or a super admin. Super admins may open any room (`joined` may be false but
  they still get access).
- **join**: add the viewer's email to `room.members`. Idempotent (no error if
  already a member).
- **join-invite**: only succeed if `room.inviteCode === inviteCode` and the
  viewer is not already a member. Wrong code → `403` (or `404`).
- **members/add**: email must be a valid account (create a placeholder member
  account if it does not exist — matching the demo, which just appends the
  email). `409` if already a member.
- **admins/add** (promote): target must already be a member, `409` if already an
  admin.
- **admins/delete** (demote): never allow removing the last room admin.

> `GET /api/workspace` is optional — the frontend can also call
> `GET /api/rooms` + `GET /api/rooms/discoverable`. The React Query key
> `["workspace"]` is invalidated on every mutation, so either shape works.

### 8.3 Channels

| Method   | Endpoint                                      | Access                    | Body                    | Response                                        |
| -------- | --------------------------------------------- | ------------------------- | ----------------------- | ----------------------------------------------- |
| `GET`    | `/api/rooms/:roomId/channels`                 | member **or** super admin | —                       | `200 Channel[]`                                 |
| `POST`   | `/api/rooms/:roomId/channels`                 | room admin                | `{ name, description }` | `201 { channel }`; `409` if name exists in room |
| `GET`    | `/api/rooms/:roomId/channels/:channelId`      | member **or** super admin | —                       | `200 { channel }` (with questions & answers)    |
| `PATCH`  | `/api/rooms/:roomId/channels/:channelId`      | room admin                | `{ description? }`      | `200 { channel }` _(optional)_                  |
| `DELETE` | `/api/rooms/:roomId/channels/:channelId`      | room admin                | —                       | `204` _(optional)_                              |
| `POST`   | `/api/rooms/:roomId/channels/:channelId/read` | room member               | —                       | `204` _(optional; reset unread)_                |

**Business rules:**

- Channel `id` = `${roomId}-${name}` (e.g. `launch-lab-design`); if taken, append
  `-1`, `-2`, …. Channel `name` must be unique within the room → `409`.
- A channel's `memberCount` defaults to the room's member count.

### 8.4 Questions & answers

| Method   | Endpoint                                                               | Access                    | Body       | Response                                                 |
| -------- | ---------------------------------------------------------------------- | ------------------------- | ---------- | -------------------------------------------------------- |
| `GET`    | `/api/rooms/:roomId/channels/:channelId/questions`                     | member **or** super admin | —          | `200 Message[]`                                          |
| `GET`    | `/api/rooms/:roomId/channels/:channelId/questions/:questionId`         | member **or** super admin | —          | `200 { question: Message, answers: ThreadReply[] }`      |
| `POST`   | `/api/rooms/:roomId/channels/:channelId/questions`                     | **room admin**            | `{ text }` | `201 { question: Message }`; `403` otherwise             |
| `POST`   | `/api/rooms/:roomId/channels/:channelId/questions/:questionId/answers` | room member               | `{ text }` | `201 { answer: ThreadReply }`; `404` if question missing |
| `PATCH`  | `…/questions/:questionId`                                              | author / room admin       | `{ text }` | `200 { question }` _(optional)_                          |
| `PATCH`  | `…/questions/:questionId/answers/:answerId`                            | answer author             | `{ text }` | `200 { answer }` _(optional)_                            |
| `DELETE` | `…/questions/:questionId` or `…/answers/:answerId`                     | author / room admin       | —          | `204` _(optional)_                                       |

**Business rules:**

- Posting a question requires the viewer to be a **room admin** of the room that
  owns the channel (`403` otherwise).
- Answering requires the viewer to be a **room member**.
- `authorId` is always the **verified session email**, never the request body.

### 8.5 Super admin console (`/admin`)

All routes require `viewer.role === "superadmin"` → else `403`.

| Method   | Endpoint                          | Body / Query                         | Response                                                                                                      |
| -------- | --------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/admin/overview`             | —                                    | `200 { rooms, channels, questions, answers, accounts, superAdmins, roomAdmins, members }`                     |
| `GET`    | `/api/admin/rooms`                | `?q=` (optional)                     | `200 { rooms: { room, channelCount, questionCount, answerCount }[] }`                                         |
| `DELETE` | `/api/admin/rooms/:roomId`        | —                                    | `204`                                                                                                         |
| `GET`    | `/api/admin/questions`            | `?limit=6`                           | `200 { questions: { id, text, authorEmail, time, roomId, roomName, channelId, channelName, answerCount }[] }` |
| `GET`    | `/api/admin/accounts`             | `?q=` (optional)                     | `200 { accounts: { email, role, roomCount, roomAdminCount }[] }`                                              |
| `POST`   | `/api/admin/super-admins`         | `{ email }`                          | `201 { account }`                                                                                             |
| `PATCH`  | `/api/admin/accounts/:email/role` | `{ role: "member" \| "superadmin" }` | `200 { account }`; `403/409` if demoting self                                                                 |
| `DELETE` | `/api/admin/accounts/:email`      | —                                    | `204` _(optional)_                                                                                            |

**Business rules:**

- **overview** counts: `rooms` = number of rooms, `channels` = total channels,
  `questions` = total questions, `answers` = total answers, `accounts` = total
  known accounts, `superAdmins` = accounts with role `superadmin`, `roomAdmins` =
  accounts that are admin of at least one room, `members` = accounts with role
  `member`.
- **accounts**: a known account = any account row + any email appearing in room
  membership/admins (create a row for unknown emails). Sorted by email. Each
  entry: `{ email, role, roomCount, roomAdminCount }` where `roomCount` =
  rooms where they are a member, `roomAdminCount` = rooms where they are an
  admin. `role` = stored override if present, else `member`.
- **POST /api/admin/super-admins**: the **only** way to create a super admin —
  sets that email's role to `superadmin` (creating the account if needed).
  `409` if already a super admin.
- **PATCH role**: changing a structural role. `403`/`409` when a super admin
  tries to demote themselves (the client blocks it too, but enforce server-side).
- **DELETE /api/admin/rooms/:roomId**: deletes the room **and** its channels,
  questions and answers (cascade).

### 8.6 Profile & settings (optional demo pages)

`/profiles` and `/settings` are static demo pages today. If implemented:

| Method  | Endpoint              | Body                               | Response                                                     |
| ------- | --------------------- | ---------------------------------- | ------------------------------------------------------------ |
| `GET`   | `/api/me`             | —                                  | `200 { email, name, initials, role, roomAdminOf: string[] }` |
| `PATCH` | `/api/me`             | `{ name }`                         | `200 { profile }`                                            |
| `PATCH` | `/api/me/preferences` | `{ ... }`                          | `200 { preferences }`                                        |
| `POST`  | `/api/me/password`    | `{ currentPassword, newPassword }` | `200 { ok: true }`                                           |

`/chat` and `/chat/[id]` are local-only demo screens — no endpoints needed.

---

## 9. Session & auth implementation (cookie compatibility)

The frontend reads and writes a cookie named **`stormme_session`**.

**Cookie options:** `httpOnly: true`, `sameSite: "lax"`, `secure` only in
production, `path: "/"`, `maxAge` = 7 days (`604800` seconds).

**Token format** (the same scheme `features/auth/session.ts` uses, so the
existing Next `proxy.ts` and `app/api/session/route.ts` keep working):

```
value = base64url(JSON.stringify({ email, role, expiresAt }))
        + "." + base64url(HMAC_SHA256(base64urlPayload, SECRET))
```

- `role` ∈ `{ "superadmin", "member" }`
- `expiresAt` = `Date.now() + 604800_000` (epoch **milliseconds**)
- `SECRET` = `AUTH_SECRET` env var (fallback dev secret
  `stormme-dev-session-secret`)
- Verification: recompute HMAC over the payload, compare with `timingSafeEqual`,
  parse JSON, validate `role` and `expiresAt`.

Implement `getViewer()` / `requireViewer()` in NestJS using `@Req()` + `cookie`
parsing (e.g. `cookie-parser`). Reject invalid/expired cookies with `401` (or
clear the cookie).

> **Alternative:** you may use **Supabase Auth** (GoTrue JWT) instead. If you do,
> you **must** either (a) still issue the `stormme_session` cookie in the format
> above after Supabase sign-in (recommended), or (b) change the frontend
> `proxy.ts`, `app/api/session/route.ts` and the session helpers to verify
> Supabase JWTs. Option (a) keeps the frontend untouched.

For MVP the pragmatic path is: use Supabase Postgres for storage, hash passwords
with argon2/bcrypt in NestJS, issue the compatible signed cookie yourself. OTP
codes can be stored in a `otp_codes` table (hashed, expiring) and "sent" via
your email provider (or logged in dev).

---

## 10. Supabase data model (suggested)

Use Supabase Postgres. Access it from NestJS with the **service role** key via
`@supabase/supabase-js`, or via a query builder/ORM (Prisma/Kysely/Drizzle) on
the Postgres connection string. Enforce **authorisation in the application
layer** (guards), not solely in RLS, because membership/room-admin logic is
application logic. You may also add RLS for defence in depth; if you do, the
service-role client bypasses RLS, so app guards are still the real enforcement.

Suggested tables (all `id`s can be `uuid`; slugs/emails are the business keys):

```sql
accounts (
  email        text primary key,          -- lowercased
  name         text not null,
  password_hash text not null,             -- argon2id/bcrypt
  role         text not null default 'member' check (role in ('member','superadmin')),
  email_verified boolean not null default false,
  created_at   timestamptz not null default now()
);

otp_codes (
  id         uuid primary key default gen_random_uuid(),
  email      text not null references accounts(email) on delete cascade,
  purpose    text not null check (purpose in ('verify','reset')),
  code_hash  text not null,               -- store hash, not plaintext
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

rooms (
  id          text primary key,           -- slug, e.g. 'launch-lab'
  name        text not null,
  description text not null,
  icon        text not null default 'sparkles',
  accent      text,
  invite_code text not null unique,       -- random ~8 chars
  created_by  text references accounts(email),
  created_at  timestamptz not null default now()
);

room_members (
  room_id    text not null references rooms(id) on delete cascade,
  email      text not null references accounts(email) on delete cascade,
  is_admin   boolean not null default false,   -- true => room admin (adminEmails[])
  joined_at  timestamptz not null default now(),
  primary key (room_id, email)
);

channels (
  id           text primary key,          -- '{room_id}-{name}'
  room_id      text not null references rooms(id) on delete cascade,
  name         text not null,             -- unique within room
  description  text,
  icon         text not null default 'hash',
  accent       text,
  position     int not null default 0,    -- ordering
  created_at   timestamptz not null default now(),
  unique (room_id, name)
);

questions (
  id         text primary key,            -- or uuid; unique
  channel_id text not null references channels(id) on delete cascade,
  author_id  text not null references accounts(email) on delete cascade,
  text       text not null,
  created_at timestamptz not null default now()
);

answers (
  id          text primary key,           -- or uuid
  question_id text not null references questions(id) on delete cascade,
  author_id   text not null references accounts(email) on delete cascade,
  text        text not null,
  created_at  timestamptz not null default now()
);
```

- `room.members` = `room_members` rows for that room.
- `room.adminEmails` = `room_members` rows where `is_admin = true`.
- `memberCount` = `count(room_members)` (or a denormalised counter).
- `room.lastActive` = max question/answer `created_at` in the room (or
  `created_at`), formatted as a display string.
- `channel.memberCount` = room member count (MVP); `favoriteCount`/`unread` = 0.
- Question/answer `time` = `created_at` formatted as `HH:MM`.
- Deleting a room cascades channels → questions → answers and `room_members`.

**Seeding** (match the demo so the UI looks right on first run):

| Email                    | Structural role                         |
| ------------------------ | --------------------------------------- |
| `superadmin@stormme.app` | super admin                             |
| `admin@stormme.app`      | member (and room admin of seeded rooms) |
| `member@stormme.app`     | member                                  |

Seed a few rooms (`launch-lab`, `core-team`, `side-sparks`, `research-guild`,
`fresh-start` — see `features/rooms/data.tsx`) owned/membered by
`admin@stormme.app`, each with its `#questions` channel. Invite codes must be
random/unique. (The demo generates deterministic invite codes from the room id;
for a real backend just use random unique codes.)

---

## 11. NestJS architecture

Suggested structure (keep it close to this so it's easy to review):

```
src/
  main.ts                     # cookie-parser, global prefix 'api', CORS (if needed), global pipes + filters
  app.module.ts
  common/
    session/                  # SessionService (sign/verify stormme_session), SessionGuard, @CurrentViewer() decorator
    roles/                    # RolesGuard, @Roles('superadmin'), @SuperAdmin() decorator
    filters/                  # HttpExceptionFilter -> normalises to { error } and the 4xx table
    dto/                      # shared DTOs or zod schemas
    prisma|supabase/          # Supabase client provider / DB module
  auth/
    auth.module.ts, auth.controller.ts, auth.service.ts
    dto/login.dto.ts, register.dto.ts, otp.dto.ts, ...
  rooms/
    rooms.module.ts, rooms.controller.ts, rooms.service.ts, room-access.guard.ts
  channels/
  questions/
  admin/
  workspace/
```

**Key guidance:**

- **Global validation** with a pipe. NestJS's `class-validator` is fine, but the
  frontend's messages come from Zod — either reuse the message strings in your
  `@IsX({ message: ... })` decorators or validate with `zod` and map issues to
  `422 { error: <first issue message> }`. The contract is: `422` + the exact
  copy from Section 7.
- **Guards:**
  - `SessionGuard` — verifies the `stormme_session` cookie, attaches
    `Viewer` to the request; throws `401` when missing/invalid.
  - `RoomMemberGuard` / `RoomAdminGuard` — load the room, check membership /
    `adminEmails` against the session email; `403` when denied; `404` when the
    room/channel is missing.
  - `SuperAdminGuard` — `viewer.role === "superadmin"` else `403`.
- **Exception filter** normalises all thrown `HttpException`s to
  `{ error: message }` and maps domain errors (e.g. "already a member") to the
  right status (`409`, etc.). Never leak stack traces.
- **IDs:** generate ids consistently. Reuse the frontend scheme:
  - room id = slugified name (unique suffix `-N`)
  - channel id = `${roomId}-${name}`
  - question/answer ids = short unique ids (e.g. `${prefix}-${base36}` or uuid)
  - invite code = random 8-char alphanumeric, unique.
- **Transactions:** createRoom (room + membership + default channel),
  deleteRoom (cascade), and join (membership) should be atomic.
- **Search:** `GET /api/rooms/discoverable?q=` and `GET /api/admin/rooms?q=`
  search room name, description and channel names (case-insensitive `ilike`).

---

## 12. Mapping: current client code → your endpoints

| Current function / action                                                                                     | Endpoint                                                                    |
| ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `features/rooms/repository.ts` → `fetchWorkspace`                                                             | `GET /api/workspace` (or `GET /api/rooms*`)                                 |
| `createRoom`                                                                                                  | `POST /api/rooms`                                                           |
| `addRoomMember`                                                                                               | `POST /api/rooms/:roomId/members`                                           |
| `promoteRoomAdmin`                                                                                            | `POST /api/rooms/:roomId/admins`                                            |
| `createChannel`                                                                                               | `POST /api/rooms/:roomId/channels`                                          |
| `joinRoom`                                                                                                    | `POST /api/rooms/join`                                                      |
| `joinRoomByInvite`                                                                                            | `POST /api/rooms/join-invite`                                               |
| `postQuestion`                                                                                                | `POST /api/rooms/:roomId/channels/:channelId/questions`                     |
| `postAnswer`                                                                                                  | `POST /api/rooms/:roomId/channels/:channelId/questions/:questionId/answers` |
| `assignUserRole`                                                                                              | `PATCH /api/admin/accounts/:email/role` and `POST /api/admin/super-admins`  |
| `deleteRoom`                                                                                                  | `DELETE /api/admin/rooms/:roomId` (or `DELETE /api/rooms/:roomId`)          |
| `features/auth/actions.ts` → `createSessionAction`                                                            | `POST /api/auth/login` · `/register` · `/otp/verify`                        |
| `features/auth/actions.ts` → `signOutAction`                                                                  | `POST /api/auth/logout`                                                     |
| `features/admin/selectors.ts` (`getAdminOverview`, `getAdminRooms`, `getAdminAccounts`, `getRecentQuestions`) | `GET /api/admin/overview`, `/rooms`, `/accounts`, `/questions`              |
| `features/rooms/room-access.ts` selectors                                                                     | derived server-side; return only rooms the viewer may see                   |

**Frontend migration notes (for the team, not the backend):**

- The React Query hooks (`features/rooms/hooks.ts`, `features/admin/hooks.ts`)
  already wrap every read/write. Swap the `repository.ts` bodies for `fetch`
  calls, keep the hooks, loading states and `invalidateQueries(["workspace"])`.
- `store/workspace-slice.ts` and `store/persist.ts` can then be dropped;
  `auth.viewer` and `ui` prefs stay client-side.
- Keep `proxy.ts` route rules and the `stormme_session` cookie as-is.

---

## 13. Acceptance checklist

Backend is "done" when all of the following work end-to-end:

1. Register → receive/enter OTP → verified → session cookie set → `GET /api/session` returns the member viewer.
2. Login with an existing account sets the cookie; logout clears it.
3. Any member can `POST /api/rooms` and becomes its member + room admin; the new room has a `#questions` channel.
4. `GET /api/rooms` returns only the viewer's rooms; `GET /api/rooms/discoverable` returns the rest (searchable).
5. Room admin can create a channel (unique name), add a member, promote a member to room admin, and see the invite code; non-admins cannot and get `403`.
6. Room admin can post a question; members cannot (`403`).
7. Any room member can answer a question; the question + answers are retrievable.
8. A member can join by id and by invite code (wrong code → `403/404`).
9. Super admin can: open any room, view `/api/admin/overview`, `/rooms`, `/accounts`, `/questions`, add a super admin, change a role, and delete a room.
10. A super admin cannot demote themselves; a non-super-admin gets `403` on all `/api/admin/*`.
11. All validation failures return `422` with the exact copy from Section 7; conflicts return `409`; missing resources return `404`.
12. All responses match the JSON shapes in Section 4 (including `joined`, `adminEmails`, `members`, and `inviteCode` visibility rules).
