// The two outside pieces of agico-ingest, kept apart so that the handler test can replace them.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { extractText, getDocumentProxy } from 'npm:unpdf@1.3.2';

export const serviceDb = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

export async function pdfText(base64: string): Promise<string> {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const { text } = await extractText(await getDocumentProxy(bytes), { mergePages: true });
  return text as string;
}
