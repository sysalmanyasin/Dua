// The mailbox script, run with a stand-in Gmail service. Invented data only.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const code = readFileSync(new URL('../../integrations/agico-gmail/Code.gs', import.meta.url), 'utf8');

function read(headers) {
  const payload = { mimeType: 'text/plain', body: {}, headers };
  const context = { Gmail: { Users: { Messages: { get: () => ({ internalDate: '0', payload }) } } } };
  vm.runInNewContext(code, context);
  return context.read('m1');
}

describe('agico mailbox script', () => {
  it('sends the verdict Gmail added', () => {
    const message = read([
      { name: 'Authentication-Results', value: 'mx.google.com; dmarc=fail header.from=agico.com.pk' },
      { name: 'Authentication-Results', value: 'mx.google.com; dmarc=pass header.from=agico.com.pk' },
    ]);
    expect(message.authResults).toContain('dmarc=fail');
  });

  it('sends an empty verdict when there is none', () => {
    expect(read([]).authResults).toBe('');
  });
});
