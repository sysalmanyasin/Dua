// Sends AGICO e-mails from this mailbox to DUA. It can only read mail: see appsscript.json.
var URL = 'https://sdsynzsflubdxnelgthh.supabase.co/functions/v1/agico-ingest';
var QUERY = 'from:agico.com.pk after:1788202800'; // 1 September 2026, Pakistan time

// Run once by hand: checks every 15 minutes from then on.
function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sync').timeBased().everyMinutes(15).create();
  sync();
}

function sync() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  var started = Date.now();
  var ids = [];
  var token;
  do {
    var page = Gmail.Users.Messages.list('me', { q: QUERY, maxResults: 500, pageToken: token });
    (page.messages || []).forEach(function (m) {
      ids.push(m.id);
    });
    token = page.nextPageToken;
  } while (token);
  ids.reverse(); // oldest first

  var done = {};
  for (var i = 0; i < ids.length; i += 100) {
    post({ ids: ids.slice(i, i + 100) }).done.forEach(function (id) {
      done[id] = true;
    });
  }
  var pending = ids.filter(function (id) {
    return !done[id];
  });
  var sent = 0;
  var failed = 0;
  // Stops before Google's 6 minute limit; the next run carries on.
  for (var j = 0; j < pending.length && Date.now() - started < 270000; j++) {
    try {
      post({ message: read(pending[j]) });
      sent++;
    } catch (e) {
      failed++;
      console.error(pending[j] + ': ' + e.message);
    }
  }
  console.log('found ' + ids.length + ', sent ' + sent + ', failed ' + failed + ', left ' + (pending.length - sent));
  if (failed) throw new Error(failed + ' e-mail(s) failed; they will be tried again.');
}

function post(payload) {
  var res = UrlFetchApp.fetch(URL, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-agico-key': PropertiesService.getScriptProperties().getProperty('AGICO_INGEST_KEY') },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) throw new Error('DUA answered ' + res.getResponseCode() + ' ' + res.getContentText());
  return JSON.parse(res.getContentText());
}

function read(id) {
  var m = Gmail.Users.Messages.get('me', id, { format: 'full' });
  var headers = {};
  var authResults = '';
  m.payload.headers.forEach(function (h) {
    var name = h.name.toLowerCase();
    headers[name] = h.value;
    // Gmail's own verdict is the first such header.
    if (name === 'authentication-results' && !authResults) authResults = h.value;
  });
  var plain = '';
  var html = '';
  var attachments = [];
  (function walk(part) {
    if (part.filename) {
      var file = { name: part.filename, mime: part.mimeType };
      if (/\.pdf$/i.test(part.filename)) {
        var data = part.body.data || Gmail.Users.Messages.Attachments.get('me', id, part.body.attachmentId).data;
        file.data = Utilities.base64Encode(bytes(data));
      }
      attachments.push(file);
    } else if (part.body && part.body.data) {
      var text = Utilities.newBlob(bytes(part.body.data)).getDataAsString('UTF-8');
      if (part.mimeType === 'text/plain') plain += text;
      if (part.mimeType === 'text/html') html += text;
    }
    (part.parts || []).forEach(walk);
  })(m.payload);

  return {
    id: id,
    sender: headers.from,
    authResults: authResults,
    subject: headers.subject || '',
    sentAt: new Date(Number(m.internalDate)).toISOString(),
    body:
      plain ||
      html
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' '),
    attachments: attachments,
  };
}

// The Gmail service gives bytes; the raw API form is web-safe base64 text.
function bytes(data) {
  return typeof data === 'string' ? Utilities.base64DecodeWebSafe(data) : data;
}
