import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const equalSecrets = (provided: string, expected: string) => {
  const providedBytes = new TextEncoder().encode(provided);
  const expectedBytes = new TextEncoder().encode(expected);
  if (providedBytes.length !== expectedBytes.length) return false;
  let difference = 0;
  for (let index = 0; index < providedBytes.length; index += 1) {
    difference |= providedBytes[index] ^ expectedBytes[index];
  }
  return difference === 0;
};

const jsonResponse = (status: number, body: Record<string, string | number>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });

Deno.serve(async request => {
  if (request.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  const expectedSecret = Deno.env.get('UPSA_SCHEDULED_NOTIFICATIONS_SECRET');
  const providedSecret = request.headers.get('x-upsa-schedule-secret');
  if (
    !expectedSecret
    || new TextEncoder().encode(expectedSecret).length < 32
    || !providedSecret
    || !equalSecrets(providedSecret, expectedSecret)
  ) {
    return jsonResponse(401, { error: 'Unauthorized' });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(500, { error: 'Scheduled event notifications are not configured' });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data, error } = await supabase.rpc('generate_scheduled_event_notifications');
  if (error) {
    return jsonResponse(500, { error: 'Could not generate scheduled event notifications' });
  }

  return jsonResponse(200, { status: 'completed', notifications_created: Number(data) || 0 });
});
