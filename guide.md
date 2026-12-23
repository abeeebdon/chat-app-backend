# stormMe — Frontend Integration Guide (API Contract)

Everything the **stormMe Next.js frontend** needs to talk to the real NestJS + Supabase backend. All endpoints, JSON shapes, validation copy, status codes and cookie behaviour below match the implementation.

> The original backend specification is preserved in [`guide.spec.md`](./guide.spec.md). Endpoint-permission listing is also in [`endpoint.md`](./endpoint.md).

---

## 1. How to connect

- **Base URL:** every endpoint below is relative to **`/api`** (same-origin).
- **Integration:** the API runs on its own port (default `http://localhost:3000`, `PORT` env). The Next.js app must proxy `/api/*` to it with a rewrite, so the `httpOnly` session cookie stays same-origin and no CORS is needed:

```ts
// next.config.ts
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

export default nextConfig;
```

- **Content type:** all request and response bodies are JSON (`Content-Type: application/json`).
- **Cookies:** the session is an `httpOnly` cookie named `stormme_session`, set/cleared by the API. The browser sends it automatically on same-origin requests. **JavaScript cannot read it** — know whether you are signed in from `GET /api/session`, not from `document.cookie`.
- **Shared secret:** the frontend's `proxy.ts` verifies the same cookie signature using `AUTH_SECRET` (fallback `stormme-dev-session-secret`). **Set the same `AUTH_SECRET` for both frontend and backend in every deployed environment.**

### Fetch wrapper

Errors always come back as `{ "error": "message" }`. Use one helper everywhere:

```ts
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');

  const res = await fetch(`/api${path}`, {
    ...init,
    headers,
    credentials: 'same-origin', // cookie is sent automatically same-origin
  });

  if (res.status === 204) return undefined as T;

  const data = (await res.json().catch(() => null)) as
    { error?: string } | T | null;

  if (!res.ok) {
    const message =
      (data as { error?: string } | null)?.error ?? 'Something went wrong.';
    throw new ApiError(message, res.status);
  }

  return data as T;
}
```

- `401` → session missing/expired/invalid → clear local auth state (or call `/api/session`) and send the user to sign-in.
- `403` → signed in but not allowed (or unverified login); show `error`.
- `404` / `409` → show `error` (or refresh room data on conflicts).
- `422` → validation failed; show the returned `error` next to the form (it is the first Zod message, identical to the client copy below).
- `400` → malformed JSON/body or invalid OTP; show `error`.
- `500` / `503` → generic failure toast; retry later.

---

## 2. Core JSON types

```ts
export type Viewer = {
  email: string;
  role: 'member' | 'superadmin'; // structural account role
};

export type RoomIcon = 'rocket' | 'users' | 'sparkles';
export type ChannelIcon = 'hash' | 'palette' | 'code' | 'send' | 'sparkles';

export type Room = {
  id: string; // slug, e.g. "launch-lab"
  name: string;
  description: string;
  icon: RoomIcon;
  accent: string; // tailwind gradient classes (presentation only)
  memberCount: number;
  lastActive: string; // display string, e.g. "5 min ago" / "Just now"
  joined: boolean; // true when the signed-in viewer is a member
  adminEmails: string[]; // lowercased; functional room admins
  members: string[]; // lowercased member emails
  inviteCode?: string; // present ONLY for room admins of this room or superadmins
  channels: Channel[];
};

export type Channel = {
  id: string; // e.g. "launch-lab-questions"
  name: string; // lowercase single-dashed, e.g. "exam-prep"
  description: string;
  memberCount: number; // room member count
  favoriteCount: number; // always 0 for the MVP
  unread: number; // always 0 for the MVP
  icon: ChannelIcon;
  accent: string;
  messages: Message[]; // questions (with replies as answers)
};

export type Message = {
  id: string;
  authorId: string; // author email
  time: string; // "HH:MM" computed by the server
  text: string;
  replies?: ThreadReply[]; // answers
};

export type ThreadReply = {
  id: string;
  authorId: string; // author email
  time: string; // "HH:MM"
  text: string;
};

export type RoomMember = {
  email: string;
  name: string;
  initials: string;
  isRoomAdmin: boolean;
};

export type AdminAccount = {
  email: string;
  role: 'member' | 'superadmin';
  roomCount: number; // rooms the account is a member of
  roomAdminCount: number; // rooms where the account is a room admin
};
```

Server-formatted fields (do **not** reformat in the UI):

- `time`: `HH:MM` (`en-US`, 24-hour).
- `lastActive`: `Just now`, `N min ago`, `N hr ago`, `1 day ago`, `N days ago`.
- `memberCount`, `lastActive` and `channels` are always included on every `Room`. Nested channels include their `messages` (questions with `replies`).
- `favoriteCount`, `unread` are currently always `0`; `reactions` and `attachments` are not returned.
- Queries return data scoped to the viewer: `GET /api/rooms` only includes rooms the viewer is in; `GET /api/rooms/discoverable` excludes them.
- `inviteCode` is **omitted** (undefined) on rooms where the viewer is neither room admin nor superadmin — guard your "copy invite" UI on its presence.

---

## 3. Authentication & session

### Cookie

- Name: **`stormme_session`**
- Flags: `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=604800` (7 days), `Secure` only when `NODE_ENV=production`.
- Value format (identical to the old frontend `features/auth/session.ts`, so `proxy.ts` and `app/api/session/route.ts` keep working):
  ```
  base64url(JSON.stringify({ email, role, expiresAt })) + "." + base64url(HMAC_SHA256(base64urlPayload, AUTH_SECRET))
  ```
  `role` is `"member" | "superadmin"`, `expiresAt` is epoch **milliseconds** (`now + 7 days`).
- Sign-in/register flows go through the API; do **not** create the cookie from Next server actions anymore.

### Auth flows (Supabase Auth, email + password)

Authentication is backed by **Supabase Auth** (`auth.users`); the backend also keeps an app `accounts` row (name + structural role) synced by email.

**How protected routes are authenticated:** send `Authorization: Bearer <accessToken>` (the Supabase access token returned by login) on every request, **or** use the `stormme_session` cookie set by OTP verification. `GET /api/session` and every protected endpoint accept either.

1. **Register** → `POST /api/auth/register { name, email, password, ... }` calls Supabase `signUp`; Supabase creates the user and **emails a 6-digit confirmation code** (templates include `{{ .Token }}`). Response is `201 { message: 'Registered successfully', data: { email } }`.
2. **Verify OTP** → `POST /api/auth/otp/verify { email, code }` verifies the code with Supabase (`verifyOtp({ type: 'signup' })`), creates/marks the local account verified and sets the `stormme_session` cookie. Response `200 { viewer }`.
3. **Resend OTP** → `POST /api/auth/otp/resend { email }` asks Supabase to re-send the signup confirmation email → `202 { ok: true }`.
4. **Login** → `POST /api/auth/login { email, password }` verifies credentials with Supabase (`signInWithPassword`). Unverified accounts get `403 "Please verify your email before signing in."`; wrong email/password gets `401 "Invalid email or password."`. Response: `200 { message: 'Login succesfully', data: account, accessToken, refreshToken }`. Store `accessToken` and send it as `Authorization: Bearer <accessToken>` on protected calls (no cookie is set by login).
5. **Forgot password** → `POST /api/auth/forgot-password { email }` calls Supabase `resetPasswordForEmail`; Supabase **emails a 6-digit recovery code** → `202 { ok: true }`.
6. **Reset password** → `POST /api/auth/reset-password { email, code, password, confirmPassword? }` verifies the recovery code with Supabase and updates the Supabase Auth password → `200 { ok: true }`, then log in.
7. **Session check** → `GET /api/session` returns `{ viewer: Viewer | null }`; send the Bearer token (or cookie). It verifies the token with Supabase / HMAC, reloads the account from Postgres, so role changes are reflected immediately.
8. **Logout** → `POST /api/auth/logout` (requires credentials) → `204` + clears the cookie.

Registration never accepts or honours a `role` field; every new account is a `member`. The only way to become a `superadmin` is via an existing superadmin (`POST /api/admin/super-admins`) or a seed.

Local development: Supabase local emails are captured by Inbucket at `http://127.0.0.1:54324` (restart `supabase start` after config/template changes). Hosted projects must enable **Confirm email** in Supabase Authentication settings, configure SMTP, and update the **Confirm signup** and **Reset password** email templates to include `{{ .Token }}` so the 6-digit code is shown.

### Auth endpoints table

| Method | Endpoint                | Access        | Body                                                          | Success                                                     | Common errors                                                       |
| ------ | ----------------------- | ------------- | ------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------- |
| GET    | `/session`              | Public        | —                                                             | `200 { viewer: Viewer \| null }` (Bearer or cookie)         | —                                                                   |
| POST   | `/auth/register`        | Public        | `{ name, email, password, confirmPassword?, acceptedTerms? }` | `201 { message, data: { email } }`                          | `422` validation                                                    |
| POST   | `/auth/otp/verify`      | Public        | `{ email, code }`                                             | `200 { viewer }` + cookie                                   | `422` bad code shape, `400` wrong/expired code                      |
| POST   | `/auth/otp/resend`      | Public        | `{ email }`                                                   | `202 { ok: true }`                                          | `422` invalid email                                                 |
| POST   | `/auth/forgot-password` | Public        | `{ email }`                                                   | `202 { ok: true }`                                          | `422` invalid email                                                 |
| POST   | `/auth/reset-password`  | Public        | `{ email, code, password, confirmPassword? }`                 | `200 { ok: true }`                                          | `422` validation, `400` wrong/expired code                          |
| POST   | `/auth/login`           | Public        | `{ email, password }`                                         | `200 { message, data: account, accessToken, refreshToken }` | `401` bad credentials, `403` unverified email, `422` missing fields |
| POST   | `/auth/logout`          | Authenticated | —                                                             | `204` (clears cookie)                                       | `401`                                                               |

Frontend notes:

- Always send `credentials: 'same-origin'` (the default for same-origin `fetch`, but be explicit).
- After login/verify, invalidate cached queries (e.g. `queryClient.clear()` or `invalidateQueries()`), because room data depends on the viewer.
- On `401` from any endpoint, treat the session as gone (clear React Query cache, redirect to `/login`).
- On `403` from `/auth/login` with "verify your email", redirect to the OTP verification screen for that email.

---

## 4. Roles & permissions

There are two layers of roles:

1. **Structural (`Viewer.role`)** — stored on the account: `"member"` (default) or `"superadmin"`.
2. **Room admin** — per-room, functional: an email in `room.adminEmails` (`is_admin`). You become room admin by creating a room or by being promoted by another room admin. It is not a global role.

| Operation                                                                                                                                                 | Public | Member | Room admin of that room  | Super admin             |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------ | ------------------------ | ----------------------- |
| `/session`, register, OTP, login, password reset                                                                                                          | ✅     | ✅     | ✅                       | ✅                      |
| Browse own rooms, discover/search rooms, join by id/invite, view joined rooms/channels/questions, answer questions, edit/delete own questions and answers | —      | ✅     | ✅                       | ✅ (as member)          |
| Create a room (becomes member + room admin)                                                                                                               | —      | ✅     | ✅                       | ✅                      |
| View a room without being a member                                                                                                                        | —      | ❌ 403 | ❌ (unless member/admin) | ✅ read-only            |
| Add/remove members, promote/demote room admins, create/update/delete channels, post/edit/delete questions, copy invite code                               | —      | ❌ 403 | ✅                       | only if also room admin |
| Delete any room, `/api/admin/*` (overview, all rooms, all questions, accounts, add super admin, change roles)                                             | —      | ❌ 403 | ❌ 403                   | ✅                      |

Frontend guidance:

- Use `viewer` from `/api/session` (or the login/verify response) to gate UI.
- Compute room permissions from the returned room:
  ```ts
  const isRoomAdmin = room.adminEmails.includes(viewer.email);
  const isMember = room.members.includes(viewer.email);
  const canSeeInvite = isRoomAdmin || viewer.role === 'superadmin';
  const canPostQuestion = isRoomAdmin;
  const canAnswer = isMember;
  ```
- **The backend always re-checks** the session, current structural role and room membership; never rely on UI gating alone.
- A superadmin who is not a room member/admin can read a room (including members/channels/questions), but cannot post questions, answer, manage members or see room-admin-only write actions unless they are actually a room admin/member.

---

## 5. Endpoint reference

All paths below are relative to `/api`. **Access** matches the legend from `endpoint.md`:

- **Public** — no cookie needed.
- **Authenticated** — any signed-in verified account (`member` or `superadmin`).
- **Room viewer** — room member or superadmin.
- **Room member** — authenticated and listed in `room.members` (`401`/`403` otherwise).
- **Room admin** — authenticated and `room.adminEmails` contains the viewer email.
- **Super admin** — `viewer.role === "superadmin"`.

### 5.1 Workspace

| Method | Endpoint     | Access        | Body / Query | Success response                                                                               | Errors |
| ------ | ------------ | ------------- | ------------ | ---------------------------------------------------------------------------------------------- | ------ |
| GET    | `/workspace` | Authenticated | —            | `200 { viewer, rooms: Room[], discoverableRooms: Room[], stats: { rooms, channels, unread } }` | `401`  |

`stats.rooms` = viewer's room count, `stats.channels` = total channels across those rooms, `stats.unread` = `0`.

### 5.2 Rooms, members, admins, invites

| Method | Endpoint                        | Access        | Body / Query                                              | Success response                                            | Errors                                                                       |
| ------ | ------------------------------- | ------------- | --------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------- |
| GET    | `/rooms`                        | Authenticated | —                                                         | `200 Room[]` (rooms the viewer is a member of)              | `401`                                                                        |
| GET    | `/rooms/discoverable`           | Authenticated | `?q=` (name/description/channel search, case-insensitive) | `200 Room[]` (rooms the viewer is not a member of)          | `401`                                                                        |
| POST   | `/rooms`                        | Authenticated | `{ name, description }`                                   | `201 { room }`                                              | `422` validation                                                             |
| GET    | `/rooms/:roomId`                | Room viewer   | —                                                         | `200 { room }`                                              | `401`, `403` not allowed, `404`                                              |
| DELETE | `/rooms/:roomId`                | Super admin   | —                                                         | `204` (cascades channels/questions/answers/members)         | `401`, `403`, `404`                                                          |
| GET    | `/rooms/:roomId/members`        | Room viewer   | —                                                         | `200 { members: { email, name, initials, isRoomAdmin }[] }` | `401`, `403`, `404`                                                          |
| POST   | `/rooms/:roomId/members`        | Room admin    | `{ email }`                                               | `201 { member }` (account placeholder created if needed)    | `401`, `403`, `404`, `409` already member, `422` invalid email               |
| DELETE | `/rooms/:roomId/members/:email` | Room admin    | —                                                         | `204`                                                       | `401`, `403`, `404`, `409` last room admin                                   |
| POST   | `/rooms/:roomId/admins`         | Room admin    | `{ email }`                                               | `200 { adminEmails: string[] }`                             | `401`, `403`, `404`, `409` not a member / already admin, `422` invalid email |
| DELETE | `/rooms/:roomId/admins/:email`  | Room admin    | —                                                         | `204`                                                       | `401`, `403`, `404`, `409` last room admin                                   |
| POST   | `/rooms/join`                   | Authenticated | `{ roomId }`                                              | `200 { room }` (idempotent)                                 | `401`, `404`, `422`                                                          |
| POST   | `/rooms/join-invite`            | Authenticated | `{ roomId, inviteCode }`                                  | `200 { room }`                                              | `401`, `403` wrong code, `404` room, `409` already member, `422`             |
| GET    | `/invites/:inviteCode`          | Authenticated | —                                                         | `200 { room, inviteCode }`                                  | `401`, `404`                                                                 |

Room creation rules:

- `id` is a slug of the name (`Room name` lowercased, non-alphanumerics → `-`, fallback `"room"`), with `-1`, `-2`, … appended on collisions.
- The creator is inserted as member **and** room admin.
- A default channel is created: id `${roomId}-questions`, name `questions`, description `Questions from the room admin — answer in the thread`, icon `hash`.
- Room `icon` defaults to `sparkles`; `accent` is a tailwind gradient string.
- `inviteCode` is random 8 chars, unique.

### 5.3 Channels

All paths under `/rooms/:roomId/channels`.

| Method | Endpoint           | Access      | Body                     | Success response                             | Errors                                                   |
| ------ | ------------------ | ----------- | ------------------------ | -------------------------------------------- | -------------------------------------------------------- |
| GET    | `/`                | Room viewer | —                        | `200 Channel[]`                              | `401`, `403`, `404`                                      |
| POST   | `/`                | Room admin  | `{ name, description? }` | `201 { channel }`                            | `401`, `403`, `404`, `409` duplicate name in room, `422` |
| GET    | `/:channelId`      | Room viewer | —                        | `200 { channel }` (with questions & answers) | `401`, `403`, `404`                                      |
| PATCH  | `/:channelId`      | Room admin  | `{ description? }`       | `200 { channel }`                            | `401`, `403`, `404`, `422`                               |
| DELETE | `/:channelId`      | Room admin  | —                        | `204` (cascades questions/answers)           | `401`, `403`, `404`                                      |
| POST   | `/:channelId/read` | Room member | —                        | `204` (`unread` stays 0 for MVP)             | `401`, `403`, `404`                                      |

Channel creation:

- `name` is trimmed, lowercased and must match `^[a-z0-9]+(?:-[a-z0-9]+)*$`, 2–24 chars.
- `id` = `${roomId}-${name}`; a numeric suffix is appended if the id is already taken.
- Repeated names within a room return `409`.

### 5.4 Questions & answers

Base: `/rooms/:roomId/channels/:channelId/questions`.

| Method | Endpoint                                     | Access                        | Body       | Success response                                    | Errors                      |
| ------ | -------------------------------------------- | ----------------------------- | ---------- | --------------------------------------------------- | --------------------------- |
| GET    | `/…/questions`                               | Room viewer                   | —          | `200 Message[]`                                     | `401`, `403`, `404` channel |
| POST   | `/…/questions`                               | **Room admin**                | `{ text }` | `201 { question: Message }`                         | `401`, `403`, `404`, `422`  |
| GET    | `/…/questions/:questionId`                   | Room viewer                   | —          | `200 { question: Message, answers: ThreadReply[] }` | `401`, `403`, `404`         |
| POST   | `/…/questions/:questionId/answers`           | Room member                   | `{ text }` | `201 { answer: ThreadReply }`                       | `401`, `403`, `404`, `422`  |
| PATCH  | `/…/questions/:questionId`                   | Question author or room admin | `{ text }` | `200 { question: Message }`                         | `401`, `403`, `404`, `422`  |
| PATCH  | `/…/questions/:questionId/answers/:answerId` | Answer author                 | `{ text }` | `200 { answer: ThreadReply }`                       | `401`, `403`, `404`, `422`  |
| DELETE | `/…/questions/:questionId`                   | Question author or room admin | —          | `204` (cascades answers)                            | `401`, `403`, `404`         |
| DELETE | `/…/questions/:questionId/answers/:answerId` | Answer author or room admin   | —          | `204`                                               | `401`, `403`, `404`         |

- `authorId` is always the verified session email, never a client-supplied value.
- `Message.replies` contains the answers; `GET /questions/:questionId` returns both `question` (including `replies`) and a flat `answers` array.
- Questions are ordered oldest → newest; answers within a question likewise.

### 5.5 Super admin console

All require **Super admin** (`401` without a session, `403` for every other role).

| Method | Endpoint                      | Body / Query                         | Success response                                                                                              | Errors                                                       |
| ------ | ----------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| GET    | `/admin/overview`             | —                                    | `200 { rooms, channels, questions, answers, accounts, superAdmins, roomAdmins, members }`                     | `401`, `403`                                                 |
| GET    | `/admin/rooms`                | `?q=`                                | `200 { rooms: { room, channelCount, questionCount, answerCount }[] }`                                         | `401`, `403`                                                 |
| DELETE | `/admin/rooms/:roomId`        | —                                    | `204`                                                                                                         | `401`, `403`, `404`                                          |
| GET    | `/admin/questions`            | `?limit=6` (default 6, max 100)      | `200 { questions: { id, text, authorEmail, time, roomId, roomName, channelId, channelName, answerCount }[] }` | `401`, `403`                                                 |
| GET    | `/admin/accounts`             | `?q=` (filters email)                | `200 { accounts: { email, role, roomCount, roomAdminCount }[] }` sorted by email                              | `401`, `403`                                                 |
| POST   | `/admin/super-admins`         | `{ email }`                          | `201 { account }`                                                                                             | `401`, `403`, `409` already super admin, `422` invalid email |
| PATCH  | `/admin/accounts/:email/role` | `{ role: "member" \| "superadmin" }` | `200 { account }`                                                                                             | `401`, `403` self-demotion forbidden, `422` invalid role     |

Admin notes:

- `accounts` includes every account row plus any email found in room membership (placeholder accounts are created automatically), sorted by email.
- `overview.rooms` is the total number of rooms; `channels`, `questions`, `answers` are totals across the app; `accounts` is known accounts; `superAdmins`/`members` are structural role counts; `roomAdmins` = accounts that are admin of at least one room.
- Changing a role applies on the user's next request (session guard reloads the account). The UI should not allow a superadmin to demote themselves; the API also rejects it with `403`.
- `DELETE /api/admin/accounts/:email` and `/api/me/*` profile/settings endpoints are **not implemented** (optional in the original spec).

---

## 6. Validation rules & exact messages

Validation failures return **`422`** with `{ "error": "<first message>" }`. Reproduce these rules client-side for instant feedback; keep the messages identical.

### Auth

| Field                    | Rule                             | Message                                        |
| ------------------------ | -------------------------------- | ---------------------------------------------- |
| email (everywhere)       | trimmed, lowercased, non-empty   | `Enter your email address.`                    |
| email (everywhere)       | valid email                      | `Enter a valid email address.`                 |
| login password           | non-empty                        | `Enter your password.`                         |
| register name            | non-empty (trimmed)              | `Enter your full name.`                        |
| register password        | min 8 chars                      | `Use at least 8 characters.`                   |
| register confirmPassword | if provided, must equal password | `Passwords do not match.`                      |
| register acceptedTerms   | if provided, must be `true`      | `Please accept the terms to continue.`         |
| otp code / reset code    | `/^\d{6}$/`                      | `Enter all 6 digits of the verification code.` |
| reset password           | min 8 chars                      | `Use at least 8 characters.`                   |
| reset confirmPassword    | if provided, must equal password | `Passwords do not match.`                      |

Request bodies:

- `POST /auth/login`: `{ email, password }`
- `POST /auth/register`: `{ name, email, password, confirmPassword?, acceptedTerms? }` — the client should send `confirmPassword` and `acceptedTerms`; the API only validates them when present.
- `POST /auth/otp/verify`: `{ email, code }`
- `POST /auth/otp/resend`: `{ email }`
- `POST /auth/forgot-password`: `{ email }`
- `POST /auth/reset-password`: `{ email, code, password, confirmPassword? }`

Wrong/expired OTP (verify/reset) returns **`400`** `{ "error": "That code is invalid or has expired." }`.

### Rooms

| Field                  | Rule                   | Message                                                                                       |
| ---------------------- | ---------------------- | --------------------------------------------------------------------------------------------- |
| createRoom name        | 3–40 chars (trimmed)   | `Room name must be at least 3 characters.` / `Keep the room name under 40 characters.`        |
| createRoom description | 10–160 chars (trimmed) | `Describe the room in at least 10 characters.` / `Keep the description under 160 characters.` |
| addMember email        | email rules above      | `Enter your email address.` / `Enter a valid email address.`                                  |

### Channels

| Field        | Rule                             | Message                                                                                      |
| ------------ | -------------------------------- | -------------------------------------------------------------------------------------------- |
| channel name | trimmed + lowercased, 2–24 chars | `Channel name must be at least 2 characters.` / `Keep the channel name under 24 characters.` |
| channel name | `/^[a-z0-9]+(?:-[a-z0-9]+)*$/`   | `Use lowercase letters, numbers and single dashes only.`                                     |
| description  | ≤ 120 chars                      | `Keep the description under 120 characters.`                                                 |

### Questions & answers

| Field         | Rule                  | Message                                                         |
| ------------- | --------------------- | --------------------------------------------------------------- |
| question text | 3–500 chars (trimmed) | `Write at least a few words.` / `Keep it under 500 characters.` |
| answer text   | 1–500 chars (trimmed) | `Write an answer first.` / `Keep it under 500 characters.`      |

### Admin

| Field               | Rule                       | Message                                                      |
| ------------------- | -------------------------- | ------------------------------------------------------------ |
| addSuperAdmin email | email rules                | `Enter your email address.` / `Enter a valid email address.` |
| role                | `"member" \| "superadmin"` | `Choose a valid role.`                                       |

---

## 7. Error & status conventions

| Status | Meaning                                                      | Typical `error`                                                                                                                                                                                                                                                                                                          |
| ------ | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `400`  | Malformed JSON/body, invalid or expired OTP                  | `That code is invalid or has expired.`                                                                                                                                                                                                                                                                                   |
| `401`  | No/invalid session cookie (or protected route without login) | `Please sign in to continue.` / `Your session is no longer valid.` / `Invalid email or password.`                                                                                                                                                                                                                        |
| `403`  | Signed in but not allowed                                    | `Only room admins can do that.` / `You do not have access to this room.` / `You need super admin access to do that.` / `Please verify your email before signing in.` / `You cannot remove your own super admin access.`                                                                                                  |
| `404`  | Missing room/channel/question/answer/member/invite           | `Room not found.` / `Channel not found.` / `Question not found.` / `Answer not found.` / `Invite not found.`                                                                                                                                                                                                             |
| `409`  | Conflict                                                     | `That email is already a member of this room.` / `That member is already a room admin.` / `That email is not a member of this room.` / `A room must have at least one admin.` / `That channel name is already taken in this room.` / `That account is already a super admin.` / `You are already a member of this room.` |
| `422`  | Validation failure (first issue message from Section 6)      | e.g. `Enter a valid email address.`                                                                                                                                                                                                                                                                                      |
| `500`  | Unexpected server error (logged)                             | `Something went wrong. Please try again.`                                                                                                                                                                                                                                                                                |
| `503`  | Database/Supabase unavailable                                | `Unable to load data right now. Please try again.` etc.                                                                                                                                                                                                                                                                  |

Every error body is exactly `{ "error": "…" }`. Successful responses never contain an `error` field.

---

## 8. Wiring the frontend

The existing React Query hooks can stay; replace the bodies of `features/rooms/repository.ts` and `features/admin/*` functions with `api()` calls and keep `invalidateQueries(['workspace'])` after every mutation.

### Repository function mapping

| Frontend function / action          | Endpoint                                                                    |
| ----------------------------------- | --------------------------------------------------------------------------- |
| `fetchWorkspace`                    | `GET /workspace` (or `GET /rooms` + `GET /rooms/discoverable`)              |
| `createRoom`                        | `POST /rooms`                                                               |
| `addRoomMember`                     | `POST /rooms/:roomId/members`                                               |
| `removeRoomMember`                  | `DELETE /rooms/:roomId/members/:email`                                      |
| `promoteRoomAdmin`                  | `POST /rooms/:roomId/admins`                                                |
| `demoteRoomAdmin`                   | `DELETE /rooms/:roomId/admins/:email`                                       |
| `createChannel`                     | `POST /rooms/:roomId/channels`                                              |
| `joinRoom`                          | `POST /rooms/join`                                                          |
| `joinRoomByInvite`                  | `POST /rooms/join-invite`                                                   |
| `fetchInvite` (invite landing page) | `GET /invites/:inviteCode`                                                  |
| `postQuestion`                      | `POST /rooms/:roomId/channels/:channelId/questions`                         |
| `postAnswer`                        | `POST /rooms/:roomId/channels/:channelId/questions/:questionId/answers`     |
| `assignUserRole`                    | `PATCH /admin/accounts/:email/role` and `POST /admin/super-admins`          |
| `deleteRoom`                        | `DELETE /admin/rooms/:roomId` (or `DELETE /rooms/:roomId` for super admins) |
| `createSessionAction`               | `POST /auth/login` · `/auth/register` · `/auth/otp/verify`                  |
| `signOutAction`                     | `POST /auth/logout`                                                         |
| `getAdminOverview`                  | `GET /admin/overview`                                                       |
| `getAdminRooms`                     | `GET /admin/rooms`                                                          |
| `getAdminAccounts`                  | `GET /admin/accounts`                                                       |
| `getRecentQuestions`                | `GET /admin/questions?limit=6`                                              |

React Query keys can keep using `['workspace']` for the room data; invalidate it after create/join/member/channel/question/answer mutations. Invalidate `['admin', ...]` keys after admin mutations. Cache `['session']` with `GET /api/session` and clear it on login/logout/401.

### Page-by-page implementation notes

- **`/login`, `/register`, OTP, forgot/reset password pages** — call the `/api/auth/*` endpoints with `api()`. Register → OTP screen (`otpRequired: true`); OTP verify/login set the cookie and return `{ viewer }`. Show validation messages from Section 6; on `403` from login go to OTP verification.
- **Route protection (`proxy.ts`)** — keep it as-is; it only does an optimistic signature/expiry check of `stormme_session`. The API still re-verifies every request. Since the cookie is `httpOnly`, never try to read it in client components; use `/api/session` for the viewer.
- **Workspace/rooms pages** — fetch `GET /api/workspace` (or `/rooms` + `/rooms/discoverable`). Show discoverable rooms with a search input calling `GET /api/rooms/discoverable?q=`; join buttons call `/rooms/join` or `/rooms/join-invite`. After any mutation refresh workspace data.
- **Room page** — `GET /api/rooms/:roomId`; header shows `memberCount`, `lastActive`, channels, members. If `room.inviteCode` exists, show/copy the invite link; otherwise hide it. Members panel uses `GET /api/rooms/:roomId/members`; add member (`POST members`), remove, promote/demote (admin emails) — all only visible to room admins (`room.adminEmails.includes(viewer.email)`).
- **Channel page** — `GET /api/rooms/:roomId/channels/:channelId`; render questions (`message.text`, `message.authorId`, `message.time`, `message.replies`). "Ask a question" is room-admin only; "Answer" is for room members; edit/delete visibility follows author or room-admin rules. Create channel form: 2–24 lowercase/dashes name (normalize on client) and ≤120 description.
- **Super admin console (`/admin`)** — `GET /api/admin/overview` for counters; `/admin/rooms` for room table + delete; `/admin/questions?limit=6` for recent questions; `/admin/accounts` for account table with role select (call `PATCH /admin/accounts/:email/role`) and add super admin form (`POST /admin/super-admins`); block self-demotion in UI (API also returns `403`). All admin pages should redirect if `viewer?.role !== 'superadmin'`.
- **`/profiles`, `/settings`** — optional/static pages; there is no `/api/me` in this backend. You can render `viewer.email` / `viewer.role` from `/api/session` and leave `PATCH /api/me*` unimplemented.
- **`/chat`, `/chat/[id]`** — local-only demo screens; no endpoints required.
- **Data display** — use server-provided `time`/`lastActive`; treat `favoriteCount`/`unread` as 0; no `reactions`/`attachments` are returned; room/channel `icon` and `accent` are presentation strings you can map to styles.

### Suggested query invalidation

| Mutation                                                  | Invalidate                                                    |
| --------------------------------------------------------- | ------------------------------------------------------------- |
| login / otp verify / logout                               | `['session']`, clear cache                                    |
| register/otp resend                                       | —                                                             |
| create/join room, add/remove member, promote/demote admin | `['workspace']`, `['room', roomId]`                           |
| create/update/delete channel                              | `['workspace']`, `['room', roomId]`, `['channel', channelId]` |
| post/update/delete question or answer                     | `['workspace']`, `['room', roomId]`, `['channel', channelId]` |
| any admin mutation                                        | relevant `['admin', …]` queries                               |

---

## 9. Local development, seeding & demo accounts

1. Apply the migration (`supabase/migrations/20261222000000_stormme_schema.sql`) — `supabase db push` or paste into the Supabase SQL editor.
2. Enable email confirmations in Supabase Auth:
   - Local: `supabase/config.jsonc` already sets `auth.email.enable_confirmations: true` and uses `supabase/templates/*.html` (containing `{{ .Token }}`). Run `supabase stop && supabase start` and open Inbucket at `http://127.0.0.1:54324` to read verification/recovery emails.
   - Hosted: Authentication → Providers → Email → enable **Confirm email**, update the **Confirm signup** and **Reset password** templates to include `{{ .Token }}`, and configure SMTP.
3. Run `npm run seed` in the backend to create Supabase Auth users (confirmed) and app data:
   - `superadmin@stormme.app` — structural role `superadmin`
   - `admin@stormme.app` — `member`, room admin of the seeded rooms
   - `member@stormme.app` — `member` (member of `launch-lab` and `core-team`)
   - password for all: `StormMe123!` (override with `SEED_PASSWORD`)
   - rooms: `launch-lab`, `core-team`, `side-sparks`, `research-guild`, `fresh-start`, each with a `#questions` channel.
4. Backend env: `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (tables + Auth admin), `SUPABASE_PUBLISHABLE_KEY` (Supabase Auth sign-up/sign-in/OTP calls), `AUTH_SECRET` (must match the frontend's `AUTH_SECRET`; dev fallback `stormme-dev-session-secret`).

### Not implemented / caveats

- Optional `/api/me`, `/api/me/preferences`, `/api/me/password` and `DELETE /api/admin/accounts/:email` are not implemented.
- OTP emails are sent by Supabase Auth (not by this backend); hosted projects need **Confirm email** enabled, SMTP configured and templates showing `{{ .Token }}`.
- `favoriteCount`/`unread` are fixed at `0`; reactions/attachments are not modelled.
- Verify flow for sign-up: `/auth/register` normally never creates a session; the cookie is set only by `/auth/otp/verify` or `/auth/login` (unless Supabase email confirmations are disabled, in which case register returns `{ otpRequired: false, viewer }` + cookie).
- The legacy `otp_codes` table and `accounts.password_hash` column exist in the migration but are no longer read/written.
- The original contract document is kept in `guide.spec.md`; endpoint permissions are also listed in `endpoint.md`.
