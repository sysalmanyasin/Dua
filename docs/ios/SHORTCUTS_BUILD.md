# Building the three Dua shortcuts (done once, on an Apple device)

A shortcut file can only be made and shared from the Shortcuts app on an iPhone, iPad or Mac signed in to iCloud. This page is the exact recipe. When the three exist, their iCloud links go into `js/enrol/links.js` (a pull request) and the owner's **Make setup code** button switches on.

**Do not start until the on-phone spike (`docs/IPHONE_SPIKE.md`) has passed.** Test S4 (saving and reading a file during an unattended run) decides whether the rolling key below works. If it fails, stop and ask the owner: the fallbacks in `docs/IPHONE_ATTENDANCE_DESIGN.md` §3.4 weaken credential security and need approval.

## What goes in a shortcut, and what must never

The same three shortcuts go to every employee through three public links. So a shortcut may hold only these two public addresses and nothing else:

- Setup address: `https://sdsynzsflubdxnelgthh.supabase.co/functions/v1/attendance-enrol`
- Event address: `https://sdsynzsflubdxnelgthh.supabase.co/functions/v1/attendance-event`

Never put in a shortcut: a setup code, a device id, a device secret, an employee name or id, an API key. (No key is needed: both functions are public by design and the server finds the employee from the device secret.) Before sharing each one, open it in the editor and read it top to bottom.

Everything personal lives in a file the setup shortcut writes on the employee's own phone: **`dua-device.json`** with `device_id` and `secret`, in the **Shortcuts folder on this iPhone** (not iCloud Drive: iCloud would copy the secret to the person's other Apple devices). Use the folder the spike proved works unattended (S4).

All three shortcuts use **Get Contents of URL** with Method **POST**, Request Body **JSON**. That action does not fail on a refusal (401): the answer is read from its reply. It does fail when there is no network, and then the shortcut simply stops, which is why the check shortcuts save their pending event first (below).

## Dua Check-in and Dua Check-out (identical except `kind`)

`kind` is `in` for **Dua Check-in** and `out` for **Dua Check-out**. Names must be exactly these (the setup page and automations use them).

1. **Get File** `dua-device.json` (Shortcuts folder, *Error If Not Found* **off**). **If** it has no value → **Show Notification** "Dua is not set up on this phone. Run Dua Setup." → **Stop This Shortcut**.
2. **Get Dictionary from Input**, then save `device_id` and `secret` as variables.
3. **Get File** `dua-pending.json` (*Error If Not Found* off). **If** it has a value → send it first as in step 8 (it keeps its own event id, so the server answers "already recorded" at worst), then continue.
4. **Get Current Location**. Then **Get Details of Locations** for *Latitude*, *Longitude*, *Horizontal Accuracy* (accuracy may be missing: that is accepted, and the plain pharmacy radius then applies).
5. **UUID** (or the replacement the spike found) → this is the event id. **Current Date** → **Format Date**, *ISO 8601* (the spike's S10 says which format your iOS produces; the server accepts an ISO time with a zone, epoch seconds or epoch milliseconds).
6. **Dictionary** `{kind, event_id, at, latitude, longitude, accuracy}`.
7. **Save File** the dictionary as `dua-pending.json` (Shortcuts folder, Ask Where to Save **off**, Overwrite **on**). *The event is saved before it is sent. If the phone has no signal the shortcut stops here and the event is still waiting for the next Arrive or Leave.*
8. **Get Contents of URL**, event address, POST, JSON: the dictionary from step 6 **plus** `device_id` and `secret`. (Add these two to a copy of the dictionary; the secret is not written to the pending file.)
9. **Get Dictionary Value** `next_secret` from the reply. **If** it has a value: **Set Dictionary Value** `secret` to it in the device dictionary → **Save File** `dua-device.json` (overwrite). **Do this before anything else with the reply.** (The server rolls the key on every answer; if this save is lost the old key still works once and the server simply issues another.)
10. **Get Dictionary Value** `status` from the reply.
    - Value empty (the reply is `{"error": …}`, a refusal): **Show Notification** "Dua stopped for this phone. Ask your manager for a new setup code." Do **not** delete `dua-pending.json`; stop. *(The phone was revoked, the person's right was removed, or the key was refused.)*
    - Otherwise: **Delete Files** `dua-pending.json`, then notify by `status` and `reason`:

| status | reason | Notification |
|---|---|---|
| accepted | | "Checked in" / "Checked out", with the time |
| ignored | already_in | "You are already checked in." |
| ignored | not_in | "You were not checked in." |
| ignored | older | "A later record already exists." |
| ignored | stale | "Too old to record." |
| rejected | outside | "Not recorded: you are not at the pharmacy." |
| rejected | still_inside | "Not recorded: you are still at the pharmacy." |
| rejected | weak_signal | "Not recorded: the location was not exact enough." |
| rejected | no_place_set | "Not recorded: no pharmacy place is set up." |

A rejected or ignored answer is a final answer: the event is deleted from pending, never retried. A trigger that fails or never runs produces **no** event: Dua never invents one. The owner corrects a missed day from Attendance as today.

## Dua Setup (run once from the setup page; safe to run again)

1. **Get File** `dua-device.json` (*Error If Not Found* off). **If** it has a value → jump to step 9 (the phone is already enrolled: only the test and confirmation are run again). Use **If … Otherwise** around steps 2 to 8.
2. **If** *Shortcut Input* has a value: use it. **Otherwise** **Ask for Input** (Text) "Paste the setup text from the page".
3. **Match Text** `[0-9a-f]{64}` (case insensitive) in that text → **Get Text from Matches**. **If** nothing matches → **Show Alert** "That is not a Dua setup code." → Stop. (This also accepts the whole pasted link: only the 64 characters are kept.)
4. **Get Contents of URL**, setup address, `{"action": "peek", "token": <the 64 characters>}`. **Get Dictionary Value** `name`. **If** empty → **Show Alert** "This code cannot be used. It may have run out. Ask your manager for a new one." → Stop.
5. **Show Alert** "Set up Dua attendance for *name*? If this is not you, tap Cancel." (**Cancel** stops the shortcut.)
6. **Get Device Details** → *Device Name*. **Get Contents of URL**, setup address, `{"action": "consume", "token": …, "device_name": <device name>}`. The code is used up here.
7. **Get Dictionary Value** `device_id` and `secret`. **If** either is empty → **Show Alert** "Setup did not finish. Ask your manager for a new code." → Stop.
8. **Dictionary** `{device_id, secret}` → **Save File** `dua-device.json` (as above). *Save before anything else.*
9. **Show Alert** "Stand at the pharmacy, then tap OK." → **Get Current Location** → latitude, longitude, accuracy → **Get Contents of URL**, event address, `{"kind": "test", device_id, secret, latitude, longitude, accuracy}` (nothing is recorded in attendance). Save `next_secret` exactly as in step 9 of the check shortcuts.
10. **Show Alert** by `status`: `ok` "Test passed: Dua sees you at the pharmacy." · `outside` "Dua does not see you at the pharmacy. Move closer and run Dua Setup again." · `weak_signal` "The location was not exact enough. Go outside and run Dua Setup again." · `no_place_set` "No pharmacy place is set up. Tell your manager."
11. **Choose from Menu** "Have you made both automations (Arrive and Leave)?" → **Yes** / **Not yet**. *Yes*: **Get Contents of URL** `{"kind": "confirm", device_id, secret}` and save `next_secret`; **Show Alert** "Done. Dua will now record your arrival and leaving." *Not yet*: **Show Alert** "Make them, then run Dua Setup again."

Dua then shows the phone as "set up", "tested" (the server measured the test), "confirmed" (the employee's word) and finally "working" once a real arrival or leaving has come in.

## Sharing

For each shortcut: open it → **Share** → **Copy iCloud Link**. Paste the three links into `js/enrol/links.js`:

```js
setup: { name: 'Dua Setup', link: 'https://www.icloud.com/shortcuts/…' },
```

A link must look exactly like `https://www.icloud.com/shortcuts/` followed by 32 hex characters, otherwise the button stays off. Open the pull request, and test the whole flow with a real enrolment on one iPhone before giving a code to anyone else.

Changing a shortcut later: edit the same shortcut and share it again (iCloud keeps the link). An employee who already added it keeps the old copy until they add it again, so a changed shortcut means a message to each employee.
