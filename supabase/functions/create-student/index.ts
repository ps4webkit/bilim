import { createClient } from 'npm:@supabase/supabase-js@2';

const originHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};
const reply = (code: number, data: object) => new Response(JSON.stringify(data), {
  status: code, headers: originHeaders,
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: originHeaders });
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return reply(401, { error: 'Sign in required' });
  const projectUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!projectUrl || !serviceKey) return reply(500, { error: 'Server is not configured' });
  const admin = createClient(projectUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: auth, error: authError } = await admin.auth.getUser(token);
  if (authError || !auth.user) return reply(401, { error: 'Invalid session' });
  const { data: actor } = await admin.from('profiles').select('role').eq('id', auth.user.id).single();
  if (actor?.role !== 'teacher' && actor?.role !== 'admin') return reply(403, { error: 'Teacher role required' });
  try {
    const input = await req.json();
    const action = String(input.action || 'create');
    const groupId = String(input.group_id || '');
    const name = String(input.full_name || '').trim();
    if (!groupId || !name || name.length > 150) return reply(400, { error: 'Name and group are required' });
    const { data: group } = await admin.from('groups').select('id,owner_id').eq('id', groupId).single();
    if (!group || group.owner_id !== auth.user.id) return reply(403, { error: 'You do not own this group' });
    if (action === 'update') {
      const studentId = String(input.student_id || '');
      const { data: student } = await admin.from('profiles').select('id,role,group_id').eq('id', studentId).single();
      if (!student || student.role !== 'student') return reply(404, { error: 'Student not found' });
      const { data: previousGroup } = await admin.from('groups').select('owner_id').eq('id', student.group_id).single();
      if (previousGroup?.owner_id !== auth.user.id) return reply(403, { error: 'Not your student' });
      const { error } = await admin.from('profiles').update({ full_name: name, group_id: groupId }).eq('id', studentId);
      if (error) throw error;
      return reply(200, { ok: true, student_id: studentId });
    }
    if (action !== 'create') return reply(400, { error: 'Unknown action' });
    const email = String(input.email || '').trim().toLowerCase();
    const password = String(input.password || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8)
      return reply(400, { error: 'Valid email and password (8+ characters) are required' });
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { full_name: name },
    });
    if (createError || !created.user) return reply(400, { error: createError?.message || 'Account creation failed' });
    const { error: profileError } = await admin.from('profiles')
      .update({ full_name: name, group_id: groupId, login_name: email }).eq('id', created.user.id);
    if (profileError) {
      await admin.auth.admin.deleteUser(created.user.id);
      throw profileError;
    }
    return reply(201, { ok: true, student_id: created.user.id });
  } catch (e) {
    return reply(400, { error: e instanceof Error ? e.message : 'Request failed' });
  }
});
