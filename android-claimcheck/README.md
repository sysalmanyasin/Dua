# Claim Check

An Android app that checks claim status on the AGICO portal from the phone's own connection and saves it to `agico_portal_status`. The portal is only read. It follows the rules of `portal-check/claim_check.py` and uses the same database functions.

- Runs daily at 4 pm phone time, or with **Run now** (one claim or all open claims).
- Portal logins and the check key are encrypted on the phone (Android Keystore).
- The app makes its own check key. Register its hash once: `insert into public.agico_checker_key (key_hash) values ('<hash>');`
- Built by `.github/workflows/claimcheck-build.yml` (artifact `claimcheck-debug-apk`). Each CI build has a new signing key, so updating means uninstalling first. Back up the check key before that, and enter the logins again.
