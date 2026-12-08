# Ö0 — Teacher accounts, classes and join codes

Read `docs/urun/ogretmen-paneli.md`, the product decision behind this task. Follow
`docs/yapay-zeka/promptlar/A-kurallar.md` for code and database rules. New screens follow
`docs/tasarim/promptlar/T-kurallar.md` and use the `src/design/` tokens and components.
Do not use subagents.

## Goal

The app gets its second kind of user, the teacher. In this task:
- a teacher can log in, create classes and see each class's join code and members
- a student can join a class with the code

The dashboard and assignments come in Ö1. Keep this task to roles, classes and membership.

## Server

1. **Roles.**
   - Add an enum `user_role` with `STUDENT` and `TEACHER` (leave room for `ADMIN` later) and a
     `users.role` column, default `STUDENT`.
   - Teachers have no grade. The preferred design is a nullable `users.grade` with a CHECK:
     - `STUDENT`: grade is 1-8
     - `TEACHER`: grade is null
   - Add a `requireStudent(request)` guard next to `requireAuth`. It returns the user with a
     non-null grade. Every student route uses it: journey, lessons, reading sessions, texts,
     placement, metrics, exercises and stats. A teacher calling those routes gets 403 with a clear
     Turkish message.
   - If you find a simpler design that keeps type safety and the existing tests, propose it in the
     plan before writing code.
   - `GET /me` returns `role`. For teachers: `needsPlacement` is false, and there is no placement,
     welcome back or reminder.
2. **Teacher accounts.**
   - No public sign-up for teachers. `POST /auth/register` always creates students.
   - Add a CLI: `npm run teacher:create -- --username=<u> --name="<Ad Soyad>"`.
     - It creates the teacher with a random, readable temporary password and prints it once.
     - `--password` can be given for the demo seed only.
   - Login is the same `POST /auth/login`.
3. **Classes.**
   - `classes` table:
     - `id`, `teacher_id`, `name` (1-40 characters, e.g. "4-A Okuma")
     - optional `grade_level` (1-8)
     - `join_code`: unique, 6 characters, from an alphabet without look-alikes (no 0/O, 1/I/L),
       stored uppercase
     - `archived_at`, `created_at`, `updated_at`
   - `class_members` table: `class_id`, `user_id`, `joined_at`, unique `(class_id, user_id)`.
   - Only students can be members. Enforce this in code and test it.
   - Follow `server/docs/veritabani.md`: Turkish comments, CHECKs, constraint names.
4. **Teacher endpoints** (teacher only; a teacher sees only their own classes, otherwise 404):
   - `GET /teacher/classes`: classes with member counts. Archived classes are hidden unless
     `?archived=1`.
   - `POST /teacher/classes` `{ name, gradeLevel? }`: creates a class with a fresh code.
   - `PATCH /teacher/classes/:id` `{ name?, archived? }`
   - `POST /teacher/classes/:id/code`: makes a new code; the old one stops working.
   - `GET /teacher/classes/:id`: the class, its code and its members (id, name, username, grade,
     joined date, last reading date). The full statistics come in Ö1.
   - `DELETE /teacher/classes/:id/members/:userId`: removes a student. The student's own data is
     not touched.
5. **Student endpoints:**
   - `POST /me/classes/join` `{ code, consent: true }`
     - Codes are case-insensitive. Spaces and dashes are ignored.
     - Archived classes cannot be joined.
     - Joining the same class twice returns the class and does not fail.
     - `consent` must be true: the child, or the parent, confirms that the teacher will see the
       reading statistics.
     - Rate-limit it per user (10 attempts per 15 minutes) so codes cannot be guessed.
   - `GET /me/classes`: the student's classes with the class name and the teacher's name only.
6. **Tests** (Vitest, following `server/test/`):
   - roles and the guards: a teacher on a student route gets 403
   - the teacher CLI creates a teacher
   - class CRUD and ownership: another teacher gets 404
   - code generation and regeneration: the old code fails
   - join: wrong code, archived class, double join, missing consent, rate limit
   - removing a member
   - a student cannot call teacher routes
   - existing tests still pass
7. **Seed** (idempotent):
   - a demo teacher `ogretmen.demo` / `okuma123`, named "Ayten Öğretmen"
   - one class "4-A Okuma" with a fixed join code, e.g. `OKU4AA`
   - members: `demo.istanbul`, `demo.izmir`, `demo.efes`, `demo.g1`, `demo.g3`
   - a second, empty class
   - update the demo table in `veritabani.md`
8. **CORS:** the teacher area will be used in a web browser. Make sure the Expo web dev origin is
   in `CORS_ORIGINS` for development and add it to `server/.env.example`.

## App

1. **Routing by role.**
   - After login (or session restore), a `TEACHER` goes to a separate teacher area, for example
     `src/app/(teacher)/` with its own layout. A teacher never sees the student tabs, placement,
     welcome back or reminder.
   - A `STUDENT` gets the app as today.
2. **Teacher area.** It must work on a phone and in a web browser or tablet: content width capped,
   two columns on wide screens where it helps.
   - **"Sınıflarım":**
     - the list of classes (name, member count, grade level)
     - a "YENİ SINIF" button that opens a small form (name and optional grade)
     - an empty state with Pırıl and a short explanation for teachers
   - **Class detail:**
     - the join code, large and easy to read
     - copy and share buttons, and "Yeni kod oluştur" with a confirmation
     - the member list (name, grade, joined date, last reading date) and a remove action with a
       confirmation
     - rename and archive
   - **Header:** the teacher's name and a menu with "Ayarlar" (name change, which exists) and
     "Çıkış yap".
   - The Turkish copy is for adults: clear and short, not childish. Pırıl appears only in empty
     states.
3. **Student side.**
   - In Profile, a "Sınıfa katıl" row opens a screen with:
     - a 6-character code field: uppercase, monospace-like spacing, paste-friendly
     - a required checkbox: "Öğretmenimin okuma istatistiklerimi görebileceğini biliyorum."
     - a short line for parents
   - Success shows the class name and the teacher's name, with Pırıl `happy`.
   - Profile lists the student's classes ("Sınıflarım": class name and teacher).
   - Errors are friendly: wrong code, archived class, too many attempts.
4. **Web check:** start the app with `npx expo start --web` and check that login and the teacher
   area work in the browser. The student app does not need to be web-perfect in this task.

## Before you finish

- `server/`: `npm run lint`, `npm run typecheck`, `npm test`. Run migrations as in A0. If a reset
  is needed, stop and ask.
- Root: `npx expo lint` and `npx tsc --noEmit`.
- Write a short report in Turkish with a test list:
  - log in as `ogretmen.demo` on the phone and in the browser
  - create a class, copy its code
  - log in as a student, join with the code, and see the student in the teacher's list
  - regenerate the code: the old code must fail
  - remove the student
  - a teacher must not reach student screens
