# Chitty: chit fund website for friends and family

A free-to-host website for running a chit together:

- one sign-in page for everyone (members never see the admin side)
- a monthly **spin**: any member can spin once, and then the wheel locks for everyone
- everyone with the page open sees the spin happen live
- the admin can spin at random, or **set the winner**: the spin still happens and the wheel lands on that person
- "how the winner was chosen" is recorded and shown to the admin only
- members record their payments (UPI / bank / cash, optional screenshot), and the admin confirms them

**Built with:** React (Vite) static site + Supabase (login, database, live updates, file storage).
**Hosting:** free on Vercel or Netlify, with Supabase's free plan.

---

## 1. Set up Supabase (about 10 minutes)

1. Create a free account at <https://supabase.com> and click **New project**.
   Pick the **Mumbai (ap-south-1)** region and save the database password somewhere safe.
2. Open **SQL Editor → New query**, paste all of `supabase/schema.sql`, and click **Run**.
3. Open `supabase/seed.sql` and edit the lines marked `EDIT`:
   chit name, monthly amount, number of months, first spin date and time, first payment due date.
   Paste it into a new query and click **Run**.
4. **Make sign-up invite-only.** Go to **Authentication → Sign In / Providers**:
   - turn **off** "Allow new users to sign up"
   - leave **Email** turned on
5. **Add people.** Go to **Authentication → Users → Add user → Create new user**.
   Enter their email and a starting password, tick **Auto Confirm User**, and click Create.
   Do this for yourself first, then everyone else.
   (Each person can change their password later with "Forgot password?".)
6. **Make yourself the admin.** In the SQL Editor, run this with your own email:
   ```sql
   insert into public.admins (user_id)
   select id from auth.users where email = 'you@example.com';
   ```
7. Copy the two keys from **Project Settings → API**:
   **Project URL** and the **anon public** key. You'll need them in step 3.

## 2. Try it on your computer (optional)

You need Node.js 18 or newer.

```bash
npm install
cp .env.example .env        # then paste your Project URL and anon key into .env
npm run dev                 # open the address it prints, e.g. http://localhost:5173
```

## 3. Put it online for free

### Vercel (recommended)
1. Put this folder on GitHub (a private repository is fine).
2. At <https://vercel.com>, click **Add New → Project** and import the repository.
3. Under **Environment Variables**, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
4. Click **Deploy**. You get an address like `https://chitty-yourname.vercel.app`.

### Netlify (alternative)
Import the repository, set the build command to `npm run build` and the publish directory to `dist`,
add the same two environment variables, and deploy.

### After the site is live
In Supabase, go to **Authentication → URL Configuration**:
- set **Site URL** to your site's address
- add `https://your-site-address/reset` under **Redirect URLs** (password reset links use it)

## 4. Keep the free Supabase project awake

Free Supabase projects pause after a week with no activity, which can happen between monthly spins.
This repository includes a GitHub Action (`.github/workflows/keep-supabase-awake.yml`) that pings the database once a day.
In your GitHub repository, go to **Settings → Secrets and variables → Actions** and add:
- `SUPABASE_URL`: your Project URL
- `SUPABASE_ANON_KEY`: your anon public key

To test it, open **Actions → Keep Supabase awake → Run workflow**.

---

## How it works

**Signing in.** Everyone uses the same page. After sign-in the app asks the database whether this person is an admin.
Admins go to the admin panel; everyone else goes to the member dashboard.
If a member types `/admin`, they get a normal "Page not found". The list of admins can't be read by anyone,
and every admin action is checked inside the database, so the admin side stays hidden and locked.

**The spin.** Pressing Spin calls a database function (`spin_wheel`) that:
1. locks the month so two people pressing at once can't both spin
2. checks nobody has spun this month yet, and that the spin time has arrived (the admin may spin early)
3. uses the admin's chosen winner if one is set, or otherwise picks a random member who hasn't won yet
4. saves the result. Every open screen gets the update instantly and plays the same spin

The winner is decided by the database, not the browser, so nobody can cheat by editing the page.

**Admin "Set winner".** The admin picks a member in the admin panel. Nothing changes for members:
the spin room still shows the button, and whoever spins (the admin with **Spin now**, or any member)
sees the wheel land on that person. The history records it as **Admin set**; members can't see this.

**Reopen.** If a spin happened by mistake, the admin can reopen the latest month, and the wheel opens again for everyone.

**Payments.** Members record their payment on the Payments page; screenshots go to private storage that only
the member and the admin can see. The admin confirms or rejects payments in the admin panel.

## Day-to-day admin tasks

| Task | Where |
|---|---|
| Add a member | Supabase → Authentication → Users → Add user, then **Rename** them in the admin panel |
| Remove a member from the chit | Supabase → Table Editor → `profiles` → set `active` to false |
| Change a spin date | Supabase → Table Editor → `cycles` → edit `spin_opens_at` |
| Add another admin | Run the `insert into public.admins …` query with their email |

## Notes

- **SMS one-time codes** aren't included because Supabase needs a paid SMS provider (such as Twilio) for them. Email and password works for free.
- Supabase's built-in email sender is limited to a few emails per hour. That's fine for occasional password resets.
- This app is a record-keeper for an informal chit among people you know. Money moves outside the app (UPI, cash, bank).
