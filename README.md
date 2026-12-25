# Mom Schedule

Task Manager: a one-task-at-a-time house organizer for iPhone. Pick a room, do one short timed step, move on.

- `public/` is the whole app. No build step. Tasks are saved on the phone only.
- `supabase/` sends the timer alerts. It holds an alert's text only until it is sent or cancelled.
- `npm start` runs the app at http://localhost:8766. `npm test` runs the tests (needs Deno).

## Putting it online

1. Supabase (done, in the `urena-household` project): the `mom_push` migration and the `mom-push` function, with JWT checking off.
2. (Done) Put the function's address in `public/config.js`.
3. Import the repo in Vercel with the default settings. It serves `public/`.
4. On the iPhone: open the site in Safari, Share, Add to Home Screen, open it from there, tap Turn on alerts.
