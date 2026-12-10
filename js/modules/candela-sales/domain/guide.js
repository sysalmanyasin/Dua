// The Gateway guide (owner): how to go back to Dropbox, and how to bring the gateway back later. Plain data, shown on the Gateway guide page
// and mirrored in docs/modules/gateway-guide.md (a test keeps the two in step). No secrets belong here: passwords go only into the Windows box.
const R = String.raw;

export const GUIDE = {
  title: 'Gateway guide',
  updated: '10 Dec 2026',
  intro:
    'One step at a time. Do a step, check the "You should see" line, then go on. If anything looks different, stop and send a screenshot to Claude. "You" means you do it. "Claude" means you ask Claude to do it, because it touches the Supabase database.',
  golden: 'Only one of them may write the stock at a time: the gateway (live) or the Dropbox pull (cron job 1). Never both.',
  pieces: [
    ['Gateway folder', R`D:\candela-gateway on SERVER16`, 'The programs and the approved reports. Safe to zip and keep.'],
    [
      'Work folder',
      R`D:\file\gateway on SERVER16`,
      'Logs, the last snapshot and the secrets folder with the device key. Never share it or send it to anyone.',
    ],
    ['Task CandelaGateway-Cycle', 'Windows Task Scheduler', 'Every hour at minute 57: reads Candela and sends the stock to Supabase.'],
    ['Task CandelaGateway-Poller', 'Windows Task Scheduler', 'Every minute: answers Ask Candela questions and the Sync now button.'],
    [
      'Old Dropbox route',
      'Old script task SyncInventory + Supabase cron job 1',
      'The old way: the old script puts a file in Dropbox, Supabase picks it up every hour.',
    ],
  ],
  parts: [
    {
      id: 'back',
      title: 'Part 1: Go back to Dropbox now',
      intro: 'Do this when you want the old way back. About 15 minutes. Keep this order.',
      steps: [
        {
          title: 'Check the old Dropbox script is still alive',
          who: 'you',
          text: 'On SERVER16 open PowerShell (normal is fine) and paste:',
          cmd: ['Get-ScheduledTask -TaskName SyncInventory | Get-ScheduledTaskInfo | Select-Object LastRunTime, LastTaskResult'],
          see: 'A recent time and LastTaskResult 0. If the task does not exist or the result is not 0, stop and send Claude a screenshot: the old script must work before we go back.',
        },
        {
          title: 'Tell Claude you want to go back',
          who: 'you',
          text: 'Write to Claude: "Rollback to Dropbox now." Then wait. Claude will ask you to do step 3, then do step 4.',
        },
        {
          title: 'Put the gateway into shadow mode',
          who: 'you',
          text: 'Supabase dashboard, Edge Functions, Secrets: find GATEWAY_INGEST_MODE and change its value from live to shadow. Save. Do not delete it. Tell Claude "done".',
          see: 'The secret listed again with a new updated time.',
          warn: 'Order matters. Shadow first, Dropbox second. Never turn the Dropbox pull on while the gateway is still live.',
        },
        {
          title: 'Claude switches the Dropbox pull back on',
          who: 'claude',
          text: 'Claude runs cron.alter_job(1, active := true), checks it shows active, then waits for the next hourly Dropbox sync to prove stock is updating again. You do nothing here.',
        },
        {
          title: 'Switch the on-demand reports off in the app',
          who: 'you',
          text: 'Candela Sales, Gateway: turn the master switch off (and Stock update, if it is on). Without the poller, Sync now cannot be answered; the switch off makes the screens say so clearly instead of waiting.',
          see: 'Ask Candela says "On-demand reports are switched off."',
        },
        {
          title: 'Make your safe copy (zip) before deleting anything',
          who: 'you',
          text: 'On SERVER16 PowerShell, paste:',
          cmd: [R`Compress-Archive -Path D:\candela-gateway -DestinationPath D:\candela-gateway-safe-copy.zip`],
          see: 'No red text, and the file D:\\candela-gateway-safe-copy.zip appears. Copy it to a USB stick too.',
          warn: 'The zip holds your config.json. It does not hold the device key (that is in D:\\file\\gateway\\secrets). Keep it private; never upload it to a chat or email it.',
        },
        {
          title: 'Remove the gateway tasks',
          who: 'you',
          text: 'Open PowerShell as administrator (right-click, Run as administrator) and paste:',
          cmd: [
            'Unregister-ScheduledTask -TaskName CandelaGateway-Cycle,CandelaGateway-Poller,CandelaGateway-Small -Confirm:$false -ErrorAction SilentlyContinue',
            'Get-ScheduledTask -TaskName CandelaGateway* -ErrorAction SilentlyContinue',
          ],
          see: 'The second line shows nothing at all.',
        },
        {
          title: 'Decide what to do with the folders',
          who: 'you',
          text: R`Best: leave both folders where they are. Without the tasks they do nothing. You may delete D:\candela-gateway (you have the zip). Do not delete D:\file\gateway unless you accept that coming back needs a brand new device key (Part 2, step 4B), which needs Claude.`,
        },
        {
          title: 'Check the day after',
          who: 'you',
          text: 'Inventory, Sync: the newest run should say "dropbox" and be within the last hour. Overview shows a recent "as of" time. If not, tell Claude. The Sync screen has no Dropbox button any more; if you stay on Dropbox for long, ask Claude to bring back a manual one.',
        },
      ],
      note: 'Do not touch Supabase cron job 3 (the watchdog that warns you when stock is stale). It stays on both ways.',
    },
    {
      id: 'return',
      title: 'Part 2: Come back to the gateway later',
      intro: 'Do this when you want the live gateway again. About 45 minutes. A pause between steps is fine.',
      steps: [
        {
          title: 'Put the programs back',
          who: 'you',
          text: 'Skip if D:\\candela-gateway still exists. Otherwise paste:',
          cmd: ['Expand-Archive D:\\candela-gateway-safe-copy.zip -DestinationPath D:\\'],
          see: 'The folder D:\\candela-gateway with files like Invoke-GatewayCycle.ps1.',
        },
        {
          title: 'Open the safety lock on the files',
          who: 'you',
          text: 'Windows blocks scripts that came from a zip. In PowerShell as administrator:',
          cmd: [
            R`Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force; Get-ChildItem D:\candela-gateway -Recurse | Unblock-File; cd D:\candela-gateway`,
          ],
          see: 'No red text. Repeat the first part in every new PowerShell window. "not digitally signed" means this step was missed. In PowerShell the number 1 looks like the letter l: type .ps1 with the number.',
        },
        {
          title: 'Check the settings file and the programs (nothing is read from Candela)',
          who: 'you',
          text: '',
          cmd: [R`.\Invoke-GatewayRun.ps1 -DryRun`],
          see: 'A log line saying the dry run is OK. "config.json is missing" means the zip was not unpacked into D:\\candela-gateway.',
        },
        {
          hasAlt: true,
          title: 'The device key: normal case',
          who: 'you',
          text: 'Check the key still exists:',
          cmd: [R`Test-Path D:\file\gateway\secrets`],
          see: 'True. Then go to step 5.',
        },
        {
          alt: true,
          title: 'The device key: you deleted the work folder, or moved to another PC',
          who: 'both',
          text: 'Run the line below. It never shows the key; it prints only a hash and one line of SQL. Send Claude a screenshot of that output (the hash is safe to share). Claude registers it in Supabase and removes the old device.',
          cmd: [R`.\New-GatewayToken.ps1`],
        },
        {
          title: 'Check the internet line to Supabase',
          who: 'you',
          text: '',
          cmd: [R`.\Send-Snapshot.ps1 -ConnectivityTest`],
          see: 'A line saying the server answered 401. This is correct: a dummy key is sent on purpose and nothing is stored.',
        },
        {
          title: 'Cut over to the gateway, in this exact order',
          who: 'both',
          text: '6a Claude: say "Cut over to the gateway." Claude switches the Dropbox pull OFF first and shows you it is false. Wait for that. 6b You: Supabase, Edge Functions, Secrets: set GATEWAY_INGEST_MODE to live and Save. 6c You: run one full cycle by hand:',
          cmd: [R`.\Invoke-GatewayCycle.ps1`],
          see: 'HTTP 200 and mode=live. If it says mode=shadow, wait one minute and run .\\Send-Snapshot.ps1.',
          warn: 'Never set the secret to live while Dropbox job 1 is still on. If unsure, stop and ask Claude to check job 1.',
        },
        {
          title: 'Install the hourly task',
          who: 'you',
          text: 'PowerShell as administrator, in D:\\candela-gateway. A Windows box asks for the password of server16\\fdpp: type it there, never in chat.',
          cmd: [R`.\Install-GatewayTask.ps1 -Cycle -AtMinute 57`],
          see: 'Task CandelaGateway-Cycle created, with a first run time.',
        },
        {
          title: 'Install the question-answering task',
          who: 'you',
          text: 'Same password box.',
          cmd: [R`.\Install-GatewayPollerTask.ps1`],
          see: 'Task CandelaGateway-Poller created.',
        },
        {
          title: 'Switch it on in the app, then prove it',
          who: 'you',
          text: 'Candela Sales, Gateway: SERVER16 should show green ("heard just now"). Turn the master switch on, and the reports you want (including Stock update for Sync now). Then Inventory, Sync, Sync now.',
          see: 'Done within about a minute, and stock matches Candela on one product you check.',
        },
        {
          title: 'Watch the next two hourly runs',
          who: 'you',
          text: 'Inventory, Sync, Recent runs: two new "gateway" lines about an hour apart, both Updated or No change. Then you are done.',
        },
      ],
    },
  ],
  trouble: [
    [
      'Stock looks old, the Sync screen shows no new run for 2+ hours',
      'Do Part 1 steps 3 and 4 (shadow, then Claude turns Dropbox on). Stock keeps updating through Dropbox while we look.',
    ],
    ['"not digitally signed" in PowerShell', 'Part 2 step 2, in the same window.'],
    [
      'The cycle says mode=shadow',
      'The secret is not saved yet or the function has not picked it up: wait one minute and run .\\Send-Snapshot.ps1.',
    ],
    [
      'Ask Candela says "The shop computer has not checked in"',
      'The poller task is missing or stopped. Run Get-ScheduledTask CandelaGateway-Poller; if empty, do Part 2 step 8.',
    ],
    ['SERVER16 was off or cannot be reached', 'Nothing is lost. Tasks restart after a reboot. Check Part 2 step 10.'],
  ],
  never:
    'Never paste into a chat: passwords, the secrets folder, the Supabase service key, the Dropbox app secret or a GitHub token. A screenshot of PowerShell output is always safe to send.',
};

// Step numbers: 1, 2, 3, 4A / 4B (alternatives share a number), 5 ...
for (const part of GUIDE.parts) {
  let n = 0;
  for (const s of part.steps) {
    if (!s.alt) n += 1;
    s.no = s.alt ? `${n}B` : s.hasAlt ? `${n}A` : String(n);
  }
}

export const stepCount = (g = GUIDE) => g.parts.reduce((n, p) => n + p.steps.length, 0);

// The same guide as Markdown, for docs/modules/gateway-guide.md (a test fails when the file is out of date: run
// `node tools/gateway-guide-md.mjs` to rewrite it).
const WHO = { you: 'You', claude: 'Claude', both: 'You and Claude' };
export function guideMarkdown(g = GUIDE) {
  const out = [
    `# ${g.title} (updated ${g.updated})`,
    '',
    '> Generated from `js/modules/candela-sales/domain/guide.js`. It is also shown in the app (Candela Sales, Gateway, Setup and rollback guide). Edit the JS file, then run `node tools/gateway-guide-md.mjs`.',
    '',
    g.intro,
    '',
    `**Golden rule.** ${g.golden}`,
    '',
    '## What it is made of',
    '',
    '| Piece | Where | What it does |',
    '|---|---|---|',
  ];
  for (const [a, b, c] of g.pieces) out.push(`| ${a} | ${b} | ${c} |`);
  for (const p of g.parts) {
    out.push('', `## ${p.title}`, '', p.intro, '');
    for (const s of p.steps) {
      out.push(`### ${s.no}. ${s.title} (${WHO[s.who]})`, '');
      if (s.text) out.push(s.text, '');
      for (const c of s.cmd ?? []) out.push('```powershell', c, '```', '');
      if (s.see) out.push(`**You should see:** ${s.see}`, '');
      if (s.warn) out.push(`**Warning:** ${s.warn}`, '');
    }
    if (p.note) out.push(`*${p.note}*`, '');
  }
  out.push('## If something goes wrong', '', '| You see | Do this |', '|---|---|');
  for (const [a, b] of g.trouble) out.push(`| ${a} | ${b} |`);
  out.push('', `**${g.never}**`, '');
  return out.join('\n');
}
