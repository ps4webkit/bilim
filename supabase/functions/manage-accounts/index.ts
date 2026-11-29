import { createClient } from 'npm:@supabase/supabase-js@2';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};
const respond = (status: number, value: unknown) =>
  new Response(JSON.stringify(value), { status, headers });
const validEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const asText = (value: unknown, max = 160) => String(value ?? '').trim().slice(0, max);
const randomPassword = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#';
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return Array.from(bytes, n => chars[n % chars.length]).join('');
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return respond(405, { error: 'Method not allowed' });
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return respond(401, { error: 'Sign in required' });
  const projectUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!projectUrl || !serviceKey) return respond(500, { error: 'Server is not configured' });
  const admin = createClient(projectUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: session, error: sessionError } = await admin.auth.getUser(token);
  if (sessionError || !session.user) return respond(401, { error: 'Invalid session' });
  const actorId = session.user.id;
  const { data: actor } = await admin.from('profiles').select('role,active').eq('id', actorId).single();
  if (!actor?.active || !['teacher', 'admin'].includes(actor.role))
    return respond(403, { error: 'Account management is unavailable' });

  async function canManageGroup(groupId: string) {
    if (!groupId) return false;
    const { data: group } = await admin.from('groups').select('owner_id,curator_id').eq('id', groupId).single();
    return !!group && (actor.role === 'admin' || group.owner_id === actorId || group.curator_id === actorId);
  }
  async function allocateEmail() {
    for (let i = 0; i < 10; i++) {
      const { data, error } = await admin.rpc('next_student_login');
      if (error || typeof data !== 'string') throw new Error('Unable to allocate a student login');
      const { data: existing } = await admin.from('profiles').select('id').eq('login_name', data).limit(1);
      if (!existing?.length) return data;
    }
    throw new Error('Unable to allocate a unique student login');
  }
  async function create(input: Record<string, unknown>) {
    const role = asText(input.role, 20) || 'student';
    const name = asText(input.full_name);
    const groupId = asText(input.group_id, 50);
    if (!name || !['student', 'teacher', 'admin'].includes(role)) throw new Error('Name and role are required');
    if (actor.role !== 'admin' && role !== 'student') throw new Error('Only administrators create staff accounts');
    if (role === 'student' && !(await canManageGroup(groupId))) throw new Error('Select a managed group');
    let email = asText(input.email, 200).toLowerCase();
    const autoLogin = !email && role === 'student';
    if (autoLogin) email = await allocateEmail();
    if (!validEmail(email)) throw new Error('Enter a valid email/login');
    const password = asText(input.password, 200) || randomPassword();
    if (password.length < 8) throw new Error('Password must contain at least 8 characters');
    const { data: created, error: authError } = await admin.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { full_name: name },
    });
    if (authError || !created.user) throw new Error(authError?.message || 'Unable to create account');
    const { error: profileError } = await admin.from('profiles').update({
      full_name: name, role, group_id: role === 'student' ? groupId : null,
      login_name: email, position: asText(input.position, 100),
      category: asText(input.category, 100), active: true,
    }).eq('id', created.user.id).select('id').single();
    if (profileError) {
      await admin.auth.admin.deleteUser(created.user.id);
      throw new Error(profileError.message);
    }
    return { id: created.user.id, full_name: name, email, password, role };
  }
  async function change(input: Record<string, unknown>) {
    const id = asText(input.id, 50);
    const { data: target } = await admin.from('profiles')
      .select('id,role,group_id,active').eq('id', id).single();
    if (!target) throw new Error('Account not found');
    if (actor.role !== 'admin') {
      if (target.role !== 'student' || !(await canManageGroup(target.group_id)))
        throw new Error('Only your students can be edited');
    }
    const action = asText(input.action, 20);
    if (id === actorId && action !== 'update') throw new Error('Cannot disable your own account');
    if (action === 'disable' || action === 'enable') {
      if (target.role === 'admin' && action === 'disable') {
        const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true })
          .eq('role', 'admin').eq('active', true);
        if ((count ?? 0) < 2) throw new Error('Keep at least one active administrator');
      }
      const active = action === 'enable';
      const { error: authError } = await admin.auth.admin.updateUserById(id, {
        ban_duration: active ? 'none' : '876000h',
      });
      if (authError) throw authError;
      const { error } = await admin.from('profiles').update({ active }).eq('id', id);
      if (error) throw error;
      return { ok: true };
    }
    const role = asText(input.role, 20) || target.role;
    if (!['student', 'teacher', 'admin'].includes(role)) throw new Error('Invalid role');
    if (actor.role !== 'admin' && role !== 'student') throw new Error('Cannot assign a staff role');
    if (id === actorId && role !== 'admin') throw new Error('Cannot remove your own administrator role');
    if (target.role === 'admin' && role !== 'admin') {
      const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true })
        .eq('role', 'admin').eq('active', true);
      if ((count ?? 0) < 2) throw new Error('Keep at least one active administrator');
    }
    const groupId = role === 'student' ? asText(input.group_id, 50) : '';
    if (role === 'student' && !(await canManageGroup(groupId))) throw new Error('Select a managed group');
    const name = asText(input.full_name);
    const email = asText(input.email, 200).toLowerCase();
    const password = asText(input.password, 200);
    if (!name) throw new Error('Enter a name');
    if (email && !validEmail(email)) throw new Error('Invalid email/login');
    if (password && password.length < 8) throw new Error('Password must contain at least 8 characters');
    const changes: Record<string, unknown> = { user_metadata: { full_name: name } };
    if (email) { changes.email = email; changes.email_confirm = true; }
    if (password) changes.password = password;
    const { error: authError } = await admin.auth.admin.updateUserById(id, changes);
    if (authError) throw authError;
    const data: Record<string, unknown> = {
      full_name: name, role, group_id: groupId || null,
      position: asText(input.position, 100), category: asText(input.category, 100),
    };
    if (email) data.login_name = email;
    const { error } = await admin.from('profiles').update(data).eq('id', id);
    if (error) throw error;
    return { ok: true, password: password || undefined };
  }

  try {
    const input = await req.json();
    if (input.action === 'batch') {
      if (!Array.isArray(input.people) || input.people.length < 1 || input.people.length > 50)
        return respond(400, { error: 'Upload between 1 and 50 students per batch' });
      const created = [], errors = [];
      for (const [i, person] of input.people.entries()) {
        try { created.push(await create({ ...person, group_id: input.group_id, role: 'student' })); }
        catch (e) { errors.push({ row: i + 1, message: e instanceof Error ? e.message : 'Error' }); }
      }
      return respond(200, { created, errors });
    }
    if (input.action === 'create') return respond(201, await create(input));
    if (['update', 'disable', 'enable'].includes(input.action))
      return respond(200, await change(input));
    return respond(400, { error: 'Unknown action' });
  } catch (e) {
    return respond(400, { error: e instanceof Error ? e.message : 'Request failed' });
  }
});
