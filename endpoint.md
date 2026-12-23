# stormMe API — Endpoints, behaviour and permissions

All routes are prefixed with **`/api`** and accept/return JSON.
Every error body is `{ "error": "Human readable message" }` (400, 401, 403, 404, 409, 422, 500).

## Permission legend

| Permission         | Meaning                                                                                                                |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| **Public**         | No session cookie required.                                                                                            |
| **Authenticated**  | Any signed-in account (`member` or `superadmin`) with a valid, verified `stormme_session` cookie.                      |
| **Room member**    | Authenticated **and** a member of that room (`room_members` row). A super admin who is not a member does **not** pass. |
| **Room viewer**    | Room member **or** super admin (super admin may read any room without membership, read-only unless also member/admin). |
| **Room admin**     | Authenticated and `is_admin = true` for that room (a super admin must also be a room admin to pass).                   |
| **Super admin**    | Authenticated account with structural role `superadmin`.                                                               |
| **Resource owner** | The author of the question/answer (or a room admin where noted).                                                       |

Auth checks are always done server-side against the verified session; `authorId` and identity fields in request bodies are ignored.

**Credentials:** every protected endpoint accepts either `Authorization: Bearer <token>` — where `<token>` is a Supabase Auth access token returned by `/auth/login`, or the signed `stormme_session` token — or the `stormme_session` cookie set by `/auth/otp/verify`. The Bearer header takes precedence when both are sent.

---

## 1. Auth & session

| Method | Endpoint                | Permission    | Description                                                                                                                                                                                                                                                                                             | Body / Query                                                  | Success response                                            |
| ------ | ----------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------- |
| GET    | `/session`              | Public        | Verifies `Authorization: Bearer <token>` (Supabase access token or signed session token) or the `stormme_session` cookie and returns the viewer.                                                                                                                                                        | —                                                             | `200 { viewer: { email, role } \| null }`                   |
| POST   | `/auth/register`        | Public        | Creates a Supabase Auth user via `signUp` (Supabase emails a 6-digit confirmation code). Existing emails get the same flow. Does **not** set a session.                                                                                                                                                 | `{ name, email, password, confirmPassword?, acceptedTerms? }` | `201 { message, data: { email } }`                          |
| POST   | `/auth/otp/verify`      | Public        | Verifies the signup code with Supabase (`verifyOtp`), syncs the local account verified, sets the `stormme_session` cookie.                                                                                                                                                                              | `{ email, code }`                                             | `200 { viewer }` + `Set-Cookie`                             |
| POST   | `/auth/otp/resend`      | Public        | Asks Supabase Auth to re-send the signup confirmation email. Always succeeds (no account enumeration).                                                                                                                                                                                                  | `{ email }`                                                   | `202 { ok: true }`                                          |
| POST   | `/auth/forgot-password` | Public        | Asks Supabase Auth to email a password-reset code (`resetPasswordForEmail`). Always succeeds.                                                                                                                                                                                                           | `{ email }`                                                   | `202 { ok: true }`                                          |
| POST   | `/auth/reset-password`  | Public        | Verifies the recovery code with Supabase and updates the Supabase Auth password.                                                                                                                                                                                                                        | `{ email, code, password, confirmPassword? }`                 | `200 { ok: true }`                                          |
| POST   | `/auth/login`           | Public        | Verifies email + password with Supabase (`signInWithPassword`). Unverified accounts get `403 "Please verify your email before signing in."`; bad credentials get `401 "Invalid email or password."`. Returns Supabase tokens; send `accessToken` as `Authorization: Bearer <token>` on protected calls. | `{ email, password }`                                         | `200 { message, data: account, accessToken, refreshToken }` |
| POST   | `/auth/logout`          | Authenticated | Clears the `stormme_session` cookie.                                                                                                                                                                                                                                                                    | —                                                             | `204`                                                       |

Cookie: `stormme_session`, `httpOnly`, `sameSite=lax`, `secure` in production, `path=/`, max-age 7 days.
Token: `base64url(JSON.stringify({ email, role, expiresAt })) + "." + base64url(HMAC_SHA256(payload, AUTH_SECRET))`.

---

## 2. Workspace

| Method | Endpoint     | Permission    | Description                                                                                                | Body / Query | Success response                                                                           |
| ------ | ------------ | ------------- | ---------------------------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------ |
| GET    | `/workspace` | Authenticated | Returns the viewer, the rooms they belong to, rooms they can discover (not a member), and workspace stats. | —            | `{ viewer, rooms: Room[], discoverableRooms: Room[], stats: { rooms, channels, unread } }` |

---

## 3. Rooms

| Method | Endpoint                        | Permission    | Description                                                                                                                                                                                                                  | Body / Query             | Success response                                            |
| ------ | ------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------- |
| GET    | `/rooms`                        | Authenticated | Lists only rooms the viewer is a member of (with channels, questions, answers).                                                                                                                                              | —                        | `200 Room[]`                                                |
| GET    | `/rooms/discoverable`           | Authenticated | Lists rooms the viewer is **not** a member of; `q` searches room name, description and channel names.                                                                                                                        | `?q=`                    | `200 Room[]`                                                |
| POST   | `/rooms`                        | Authenticated | Creates a room from a slug of the name (unique `-1`, `-2` suffix on collision). Creator becomes member **and** room admin. Creates the default `#questions` channel (`${roomId}-questions`) and a random unique invite code. | `{ name, description }`  | `201 { room }`                                              |
| GET    | `/rooms/:roomId`                | Room viewer   | Returns the room with channels/stats. `inviteCode` is included only for room admins or super admins.                                                                                                                         | —                        | `200 { room }`                                              |
| DELETE | `/rooms/:roomId`                | Super admin   | Deletes the room and cascades its memberships, channels, questions and answers.                                                                                                                                              | —                        | `204`                                                       |
| GET    | `/rooms/:roomId/members`        | Room viewer   | Lists members with name, initials and room-admin flag.                                                                                                                                                                       | —                        | `200 { members: { email, name, initials, isRoomAdmin }[] }` |
| POST   | `/rooms/:roomId/members`        | Room admin    | Adds an email to the room (creates a placeholder account if it doesn't exist). Rejects existing members with `409`.                                                                                                          | `{ email }`              | `201 { member }`                                            |
| DELETE | `/rooms/:roomId/members/:email` | Room admin    | Removes a member from the room. Refuses to remove the last room admin (`409`).                                                                                                                                               | —                        | `204`                                                       |
| POST   | `/rooms/:roomId/admins`         | Room admin    | Promotes an existing room member to room admin. `409` if they are not a member or already an admin.                                                                                                                          | `{ email }`              | `200 { adminEmails: string[] }`                             |
| DELETE | `/rooms/:roomId/admins/:email`  | Room admin    | Demotes a room admin back to member. Refuses to remove the last room admin (`409`).                                                                                                                                          | —                        | `204`                                                       |
| POST   | `/rooms/join`                   | Authenticated | Joins a room by id (adds viewer to `members`). Idempotent if already a member.                                                                                                                                               | `{ roomId }`             | `200 { room }`                                              |
| POST   | `/rooms/join-invite`            | Authenticated | Joins a room using its invite code. Wrong code → `403`; already a member → `409`.                                                                                                                                            | `{ roomId, inviteCode }` | `200 { room }`                                              |
| GET    | `/invites/:inviteCode`          | Authenticated | Looks up a room by invite code; returns the room and the invite code. Missing code → `404`.                                                                                                                                  | —                        | `200 { room, inviteCode }`                                  |

---

## 4. Channels

All channel routes live under `/rooms/:roomId/channels`.

| Method | Endpoint                                  | Permission  | Description                                                                                                                                                 | Body                     | Success response  |
| ------ | ----------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------- |
| GET    | `/rooms/:roomId/channels`                 | Room viewer | Lists the room's channels (with questions/answers), ordered by position.                                                                                    | —                        | `200 Channel[]`   |
| POST   | `/rooms/:roomId/channels`                 | Room admin  | Creates a channel. Name is trimmed/lowercased/validated. Channel id = `${roomId}-${name}` (unique suffix on collision). Duplicate name in the room → `409`. | `{ name, description? }` | `201 { channel }` |
| GET    | `/rooms/:roomId/channels/:channelId`      | Room viewer | Returns one channel with its questions and answers.                                                                                                         | —                        | `200 { channel }` |
| PATCH  | `/rooms/:roomId/channels/:channelId`      | Room admin  | Updates the channel description.                                                                                                                            | `{ description? }`       | `200 { channel }` |
| DELETE | `/rooms/:roomId/channels/:channelId`      | Room admin  | Deletes a channel and cascades its questions/answers.                                                                                                       | —                        | `204`             |
| POST   | `/rooms/:roomId/channels/:channelId/read` | Room member | Marks the channel read (no-op for MVP; `unread` is always 0).                                                                                               | —                        | `204`             |

---

## 5. Questions & answers

Base path: `/rooms/:roomId/channels/:channelId/questions`.

| Method | Endpoint                                     | Permission                        | Description                                                              | Body       | Success response            |
| ------ | -------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------ | ---------- | --------------------------- |
| GET    | `/…/questions`                               | Room viewer                       | Lists the channel's questions with their answer threads.                 | —          | `200 Message[]`             |
| POST   | `/…/questions`                               | **Room admin**                    | Posts a new question. `authorId` is the verified session email.          | `{ text }` | `201 { question }`          |
| GET    | `/…/questions/:questionId`                   | Room viewer                       | Returns one question and its answers.                                    | —          | `200 { question, answers }` |
| POST   | `/…/questions/:questionId/answers`           | Room member                       | Posts an answer to a question. `authorId` is the verified session email. | `{ text }` | `201 { answer }`            |
| PATCH  | `/…/questions/:questionId`                   | Question author **or** room admin | Edits the question text.                                                 | `{ text }` | `200 { question }`          |
| PATCH  | `/…/questions/:questionId/answers/:answerId` | Answer author                     | Edits the answer text.                                                   | `{ text }` | `200 { answer }`            |
| DELETE | `/…/questions/:questionId`                   | Question author **or** room admin | Deletes the question (cascades answers).                                 | —          | `204`                       |
| DELETE | `/…/questions/:questionId/answers/:answerId` | Answer author **or** room admin   | Deletes the answer.                                                      | —          | `204`                       |

Missing room/channel/question/answer returns `404`; signed-in users without the required role/ownership get `403`.

---

## 6. Super admin console

All routes require **Super admin** (`401` without session, `403` for any other signed-in role).

| Method | Endpoint                      | Permission  | Description                                                                                                                                                                 | Body / Query                         | Success response                                                                                              |
| ------ | ----------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| GET    | `/admin/overview`             | Super admin | App-wide counts.                                                                                                                                                            | —                                    | `200 { rooms, channels, questions, answers, accounts, superAdmins, roomAdmins, members }`                     |
| GET    | `/admin/rooms`                | Super admin | Lists all rooms with channel/question/answer counts; `q` searches name/description/channel names.                                                                           | `?q=`                                | `200 { rooms: { room, channelCount, questionCount, answerCount }[] }`                                         |
| DELETE | `/admin/rooms/:roomId`        | Super admin | Deletes a room and all its content (cascade).                                                                                                                               | —                                    | `204`                                                                                                         |
| GET    | `/admin/questions`            | Super admin | Latest questions across all rooms with room/channel info and answer counts.                                                                                                 | `?limit=6`                           | `200 { questions: { id, text, authorEmail, time, roomId, roomName, channelId, channelName, answerCount }[] }` |
| GET    | `/admin/accounts`             | Super admin | Lists known accounts (account rows + any email in room membership, placeholders created) with room/admin counts, sorted by email; `q` filters by email.                     | `?q=`                                | `200 { accounts: { email, role, roomCount, roomAdminCount }[] }`                                              |
| POST   | `/admin/super-admins`         | Super admin | Sets an email's structural role to `superadmin` (creates a placeholder account if needed). `409` if already a super admin. This is the **only** way to create super admins. | `{ email }`                          | `201 { account }`                                                                                             |
| PATCH  | `/admin/accounts/:email/role` | Super admin | Changes an account's structural role between `member` and `superadmin`. Refuses self-demotion (`403`).                                                                      | `{ role: "member" \| "superadmin" }` | `200 { account }`                                                                                             |

---

## 7. Roles summary

| Actor                                       | Can do                                                                                                                                                                                                                                                           |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anonymous                                   | `/session`; register, verify/resend OTP, forgot/reset password, login.                                                                                                                                                                                           |
| Member (`accounts.role = member`)           | Everything authenticated: own rooms, discover/join rooms, view room content, answer questions, edit/delete own questions/answers, mark channels read. If made **room admin** of a room: manage its members/admins, channels, questions, and see its invite code. |
| Room admin (`room_members.is_admin = true`) | Scoped to their room: add/remove members, promote/demote admins (never the last one), create/update/delete channels, post/edit/delete questions, view invite code.                                                                                               |
| Super admin (`accounts.role = superadmin`)  | Read any room without membership; delete any room; `/admin/*` overview, search, add super admins, change roles, delete rooms; cannot demote themselves. Does **not** automatically get room-admin write rights in rooms they don't administer.                   |

Accounts are created as `member` by registration; no sign-up path can set `superadmin`.
