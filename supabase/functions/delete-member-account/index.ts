import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const jsonResponse = (status: number, body: Record<string, string>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  });

Deno.serve(async request => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (request.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  const authorization = request.headers.get('authorization') || '';
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return jsonResponse(401, { error: 'Sign in again before deleting your account' });

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse(500, { error: 'Account deletion is not configured' });
  }

  const callerClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } }
  });
  const { data: userData, error: userError } = await callerClient.auth.getUser(accessToken);
  if (userError || !userData.user) {
    return jsonResponse(401, { error: 'Your sign-in could not be verified' });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const listUserFiles = async (bucketName: string) => {
    const bucket = adminClient.storage.from(bucketName);
    const paths: string[] = [];
    const folders = [userData.user.id];

    while (folders.length) {
      const folder = folders.pop();
      if (!folder) continue;

      for (let offset = 0; ; offset += 100) {
        const { data: entries, error: listError } = await bucket.list(folder, {
          limit: 100,
          offset
        });
        if (listError) return { paths, error: listError };

        entries.forEach(entry => {
          if (!entry.name) return;
          const entryPath = `${folder}/${entry.name}`;
          if (entry.id) paths.push(entryPath);
          else folders.push(entryPath);
        });
        if (entries.length < 100) break;
      }
    }

    return { paths, error: null };
  };

  for (const [bucketName, label] of [
    ['member-profile-images', 'profile photos'],
    ['event-registration-documents', 'event registration documents']
  ]) {
    const { paths, error: listError } = await listUserFiles(bucketName);
    if (listError) {
      return jsonResponse(500, { error: `Could not verify or remove your ${label}` });
    }
    if (paths.length) {
      const { error: removeError } = await adminClient.storage.from(bucketName).remove(paths);
      if (removeError) {
        return jsonResponse(500, { error: `Could not remove your ${label}; your account was not deleted` });
      }
    }
  }

  const { error: deleteError } = await adminClient.auth.admin.deleteUser(userData.user.id);
  if (deleteError) {
    return jsonResponse(500, { error: 'Your uploaded files were removed, but the account could not be deleted. Contact UPSA support.' });
  }

  return jsonResponse(200, { status: 'deleted' });
});
