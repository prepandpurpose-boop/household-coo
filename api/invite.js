// Household COO: sends the invitation email when a parent adds a person.
// Only a parent or owner of the household can use this, and only for an email that is on the household's waiting list.
const SUPABASE_URL = 'https://utqgmylsdzoqovadrwbg.supabase.co';
const SUPABASE_PUBLISHABLE = 'sb_publishable_dycz1DniVdRUep8rh--RMw_qkYH_uac';
const SITE = 'https://householdcoo.provisionhouse.org';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const lc = s => String(s || '').trim().toLowerCase();

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ error: 'Please sign in.' });
    const asUser = { apikey: SUPABASE_PUBLISHABLE, Authorization: 'Bearer ' + token };
    const who = await fetch(SUPABASE_URL + '/auth/v1/user', { headers: asUser });
    if (!who.ok) return res.status(401).json({ error: 'Please sign in again.' });
    const user = await who.json();

    const body = req.body || {};
    const email = lc(body.email), hid = String(body.household_id || '');
    if (!UUID.test(hid) || (!body.user_id && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) return res.status(400).json({ error: 'That email does not look right.' });

    // The caller must be a parent or owner of this household.
    const mem = await fetch(SUPABASE_URL + '/rest/v1/household_members?select=role&user_id=eq.' + encodeURIComponent(user.id) + '&household_id=eq.' + encodeURIComponent(hid), { headers: asUser });
    const rows = mem.ok ? await mem.json() : [];
    if (!rows.some(m => m.role === 'owner' || m.role === 'adult')) return res.status(403).json({ error: 'Only parents can send invitations.' });

    // Someone already in the household: email them a link to choose a new password.
    // The link goes only to their own email, so their private money stays private.
    if (body.user_id) {
      const uid = String(body.user_id);
      if (!UUID.test(uid) || uid === user.id) return res.status(400).json({ error: 'Pick a person.' });
      const m2 = await fetch(SUPABASE_URL + '/rest/v1/household_members?select=role&user_id=eq.' + encodeURIComponent(uid) + '&household_id=eq.' + encodeURIComponent(hid), { headers: asUser });
      const r2 = m2.ok ? await m2.json() : [];
      if (!r2.length || r2[0].role === 'owner') return res.status(403).json({ error: 'You cannot change this person.' });
      const key1 = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
      if (!key1) return res.status(500).json({ error: 'Invitations are not set up yet.' });
      const adm = { apikey: key1 }; if (key1.startsWith('eyJ')) adm.Authorization = 'Bearer ' + key1;
      const got = await fetch(SUPABASE_URL + '/auth/v1/admin/users/' + uid, { headers: adm });
      const target = got.ok ? await got.json() : null;
      if (!target || !target.email) return res.status(200).json({ status: 'failed' });
      const rr = await fetch(SUPABASE_URL + '/auth/v1/recover?redirect_to=' + encodeURIComponent(SITE), {
        method: 'POST', headers: { apikey: SUPABASE_PUBLISHABLE, 'content-type': 'application/json' }, body: JSON.stringify({ email: target.email })
      });
      if (rr.ok) return res.status(200).json({ status: 'sent', email: target.email });
      const t2 = (await rr.text()).toLowerCase();
      console.log('recover error', rr.status, t2.slice(0, 200));
      if (rr.status === 429 || t2.includes('rate limit') || t2.includes('seconds')) return res.status(200).json({ status: 'limit' });
      return res.status(200).json({ status: 'failed' });
    }

    // The email must already be waiting on the household's list.
    const inv = await fetch(SUPABASE_URL + '/rest/v1/household_invites?select=email&household_id=eq.' + encodeURIComponent(hid), { headers: asUser });
    const list = inv.ok ? await inv.json() : [];
    if (!list.some(i => lc(i.email) === email)) return res.status(404).json({ error: 'That person is not on your waiting list.' });

    const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    if (!key) return res.status(500).json({ error: 'Invitations are not set up yet.' });
    const ah = { apikey: key, 'content-type': 'application/json' }; if (key.startsWith('eyJ')) ah.Authorization = 'Bearer ' + key;
    const r = await fetch(SUPABASE_URL + '/auth/v1/invite?redirect_to=' + encodeURIComponent(SITE), {
      method: 'POST',
      headers: ah,
      body: JSON.stringify({ email })
    });
    if (r.ok) return res.status(200).json({ status: 'sent' });
    const txt = (await r.text()).toLowerCase();
    console.log('invite error', r.status, txt.slice(0, 200));
    if (r.status === 429 || txt.includes('rate limit')) return res.status(200).json({ status: 'limit' });
    if (txt.includes('already') || txt.includes('exists') || r.status === 422) return res.status(200).json({ status: 'exists' });
    return res.status(200).json({ status: 'failed' });
  } catch (e) {
    console.log('invite crash', e && e.message);
    return res.status(200).json({ status: 'failed' });
  }
};
