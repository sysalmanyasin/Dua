# AGICO mailbox script

Sends AGICO e-mails to the `agico-ingest` Edge Function. Set it up once, signed in as the mailbox that receives them.

1. In Supabase, **Edge Functions → Secrets**, add `AGICO_INGEST_KEY`: a random password of 24 characters or more.
2. In script.google.com, open the project. Paste `Code.gs` over its code.
3. **Project Settings** → tick **Show "appsscript.json"**, then paste `appsscript.json` over that file.
4. **Project Settings → Script properties**: add `AGICO_INGEST_KEY` with the same value.
5. Choose the function `setup` and press **Run**. Allow the permissions (read mail, contact DUA, run on a timer).

The log shows `found, sent, failed, left`. Older mail is taken in over several runs. Attachment files stay in Gmail; only PDF text and file names are saved for now.
