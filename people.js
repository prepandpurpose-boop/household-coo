// Household COO: People. Parents add people, choose a role, and choose who can see money or add to the Command Center.
(function () {
  const ROLE = { owner: 'Owner', adult: 'Parent', kid: 'Household member', helper: 'Helper', staff: 'Staff' };
  const mgr = () => S.me && ['owner', 'adult'].includes(S.me.role);
  const ppcss = document.createElement('style');
  ppcss.textContent = 'label.pp-chk{display:flex;flex-direction:row;gap:10px;align-items:center;justify-content:flex-start;text-align:left;font-size:15px}label.pp-chk input[type=checkbox]{width:22px;height:22px;min-height:22px;min-width:22px;flex:0 0 22px;margin:0;padding:0}';
  document.head.appendChild(ppcss);

  // Household member type: adult (own private money) or child, 13 and under (parents manage their money).
  // Kept in its own record so it is never overwritten by calendar saves.
  const lc = x => String(x || '').trim().toLowerCase();
  async function readTypes() {
    try {
      const { data } = await sb.from('app_data').select('data').eq('household_id', S.me.household_id).eq('module', 'member_types').maybeSingle();
      const t = (data && data.data) || {};
      t.adult = t.adult || {}; t.adultEmail = t.adultEmail || {};
      return t;
    } catch (e) { return { adult: {}, adultEmail: {} }; }
  }
  async function writeTypes(change) {
    const t = await readTypes(); change(t); S.types = t;
    const { error } = await sb.from('app_data').upsert({ household_id: S.me.household_id, module: 'member_types', data: t, updated_at: new Date().toISOString() }, { onConflict: 'household_id,module' });
    if (error) { alert('That change did not save. Please try again.'); return false; }
    return true;
  }
  window.isAdultRec = function (m) {
    const t = S.types || {};
    return !!(m && m.role === 'kid' && ((t.adult || {})[m.user_id] || (m.user_id === (S.user && S.user.id) && (t.adultEmail || {})[lc(S.user.email)])));
  };
  window.isAdultMember = function () { return isAdultRec(S.me); };
  window.loadTypes = async function () {
    S.types = await readTypes();
    // An adult who was invited by email: record their account so parents see the right type.
    if (S.me.role === 'kid' && !S.types.adult[S.user.id] && S.types.adultEmail[lc(S.user.email)]) {
      await writeTypes(t => { t.adult[S.user.id] = true; });
    }
  };

  // The message a parent sends by text. The parent creates the sign-in, so the person only signs in.
  const inviteText = (name, email, pw) => 'Hi ' + (name || '') + '! You are in ' + ((S.hh && S.hh.name) || 'our household') + ' on Household COO.\n\n1. Open https://householdcoo.provisionhouse.org\n2. Tap Sign in\n3. Email: ' + email + '\n4. Password: ' + pw + '\n\nDo not create an account. Just sign in.';
  // Creates the sign-in for a waiting person. Returns 'created', 'updated', 'exists' or 'failed'.
  async function makeLogin(email, password, userId) {
    try {
      const { data: { session } } = await sb.auth.getSession();
      const r = await fetch('/api/create-member', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + (session ? session.access_token : '') }, body: JSON.stringify({ email, password, user_id: userId || undefined, household_id: S.me.household_id }) });
      const j = await r.json().catch(() => ({}));
      makeLogin.email = j.email || '';
      return j.status || 'failed';
    } catch (e) { return 'failed'; }
  }
  // Emails the person from the household's support address. With email: a new person's invitation.
  // With userId: a link for someone already in the household to choose a new password.
  async function sendEmail(email, userId) {
    try {
      const { data: { session } } = await sb.auth.getSession();
      const r = await fetch('/api/invite', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + (session ? session.access_token : '') }, body: JSON.stringify({ email: email || undefined, user_id: userId || undefined, household_id: S.me.household_id }) });
      const j = await r.json().catch(() => ({}));
      return j.status || 'failed';
    } catch (e) { return 'failed'; }
  }
  const emailMsg = (st, who) => st === 'sent' ? 'An email is on its way to ' + who + '. It has a link to choose their password and sign in. Ask them to check their spam folder if they do not see it in a few minutes.'
    : st === 'limit' ? 'Too many emails were sent in the last hour. Please try again in a little while.'
    : st === 'exists' ? who + ' already has an account of their own. They sign in with their own email and password.'
    : 'The email could not be sent. Please try again.';
  // Only a phone can send a text, so the Text it button shows only on a phone.
  const onPhone = () => /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent);
  const loginMsg = (st, who) => (st === 'created' || st === 'updated') ? ''
    : st === 'exists' ? who + ' already has an account of their own. They sign in with their own password.'
    : 'The sign-in could not be created. Please try again.';

  window.loadInvites = async function () {
    try {
      const { data } = await sb.from('household_invites').select('*').eq('household_id', S.me.household_id).order('created_at');
      S.invites = data || [];
    } catch (e) { S.invites = []; }
  };
  async function reloadMembers() {
    const { data } = await sb.from('household_members').select('*').eq('household_id', S.me.household_id);
    S.members = data || S.members;
    const me = S.members.find(m => m.user_id === S.user.id);
    if (me) S.me = me;
  }
  async function saveCal() {
    const { error } = await sb.from('app_data').upsert({ household_id: S.me.household_id, module: 'calendar', data: S.cal, updated_at: new Date().toISOString() }, { onConflict: 'household_id,module' });
    if (error) alert(error.message);
  }
  const roleOpts = sel => ['adult', 'kid', 'helper', 'staff'].map(r => '<option value="' + r + '"' + (r === sel ? ' selected' : '') + '>' + ROLE[r] + '</option>').join('');

  window.peopleView = function () {
    if (!mgr()) return '<div class="eyebrow">Household</div><h1>People.</h1><div class="rule"></div><div class="card"><p class="note">Only parents can add and manage people.</p></div>';
    if (!S.invites) { loadInvites().then(() => { if (S.page === 'people') render(); }); return '<div class="eyebrow">Household</div><h1>Loading.</h1>'; }
    S.cal = S.cal || {}; S.cal.perms = S.cal.perms || {};
    const rows = S.members.map(m => {
      const id = m.user_id, me = id === S.user.id, owner = m.role === 'owner';
      const name = esc(nm(id)) + (me ? ' (you)' : '');
      if (owner || me) {
        return '<div class="row"><div style="flex:1"><div style="font-weight:600">' + name + '</div><div class="note">' + (isAdultRec(m) ? 'Adult household member · private money' : ROLE[m.role]) + (m.can_see_money ? ' · sees money' : '') + '</div><div class="note" data-pppush="' + id + '">Phone reminders: checking.</div></div></div>';
      }
      return '<div class="card" style="margin:10px 0;padding:14px"><div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap"><div><div style="font-weight:600">' + name + '</div><div class="note" data-pppush="' + id + '">Phone reminders: checking.</div></div>' +
        '<span>' + (m.role !== 'owner' ? '<button class="btn ghost" style="min-height:32px;padding:0 12px;margin-right:8px" data-ppmail="' + id + '">Email sign-in link</button><button class="btn ghost" style="min-height:32px;padding:0 12px;margin-right:8px" data-ppsetpw="' + id + '">Set password</button>' : '') + '<button class="btn ghost" style="min-height:32px;padding:0 12px" data-ppdel="' + id + '">Remove</button></span></div>' +
        '<label for="r_' + id + '">Role</label><select id="r_' + id + '" data-pprole="' + id + '">' + roleOpts(m.role) + '</select>' +
        (m.role === 'kid' ? '<label for="t_' + id + '">Type</label><select id="t_' + id + '" data-pptype="' + id + '"><option value="adult"' + (isAdultRec(m) ? ' selected' : '') + '>Adult</option><option value="child"' + (isAdultRec(m) ? '' : ' selected') + '>Child, 13 and under</option></select>' : '') +
        (m.role === 'adult' ? '<label class="pp-chk" style="margin-top:10px"><input type="checkbox" data-ppmoney="' + id + '"' + (m.can_see_money ? ' checked' : '') + '> Can see money</label>'
          : (m.role === 'kid' && isAdultRec(m) ? '<p class="note" style="margin:8px 0 0">Has their own private Money and Receipts. You cannot see them.</p>'
          : (m.role === 'kid' ? '<p class="note" style="margin:8px 0 0">Their money is in Members\' money. You manage it.</p>' : '<p class="note" style="margin:8px 0 0">Cannot see money.</p>'))) +
        (m.role !== 'adult' ? '<label class="pp-chk" style="margin-top:10px"><input type="checkbox" data-ppadd="' + id + '"' + (S.cal.perms[id] ? ' checked' : '') + '> Can add to the Command Center for everyone</label>' : '') +
(m.role !== 'adult' ? '<label class="pp-chk" style="margin-top:10px"><input type="checkbox" data-pptv="' + id + '"' + ((S.cal.tv || {})[id] ? ' checked' : '') + '> This is the TV screen account. It opens only the family board and cannot leave it.</label>' : '') +
        '</div>';
    }).join('');
    const pend = S.invites.length ? '<div class="card" style="margin-top:18px"><h2>Waiting to sign in</h2><p class="note">They join your household the first time they sign in. They open the email from Household COO, tap the link and choose their password. No email? Tap Email again, or tap Set password and give them a password yourself.</p>' +
      S.invites.map(i => '<div class="row"><div style="flex:1"><div style="font-weight:600">' + esc(i.display_name || i.email) + '</div><div class="note">' + esc(i.email) + ' · ' + esc(ROLE[i.role] || i.role) + '</div></div><button class="btn ghost" style="min-height:32px;padding:0 12px;margin-right:8px" data-ppresend="' + esc(i.email) + '" data-ppname="' + esc(i.display_name || '') + '">Set password</button><button class="btn ghost" style="min-height:32px;padding:0 12px;margin-right:8px" data-ppinvite="' + esc(i.email) + '" data-ppname="' + esc(i.display_name || '') + '">Email again</button><button class="btn ghost" style="min-height:32px;padding:0 12px" data-ppcancel="' + i.id + '">Cancel</button></div>').join('') + '</div>' : '';
    const sendCard = S.ppSend ? '<div class="card" style="margin-top:18px;border-left:4px solid var(--gold)"><h2>Send this to ' + esc(S.ppSend.name) + '</h2>' +
      (onPhone() ? '<p class="note">Tap Text it. Your Messages app opens with this message already typed. Tap Send.</p>' : '<p class="note">Tap Copy message, then paste it into a text or email to ' + esc(S.ppSend.name) + '.</p>') +
      '<textarea id="pp_sendtext" readonly rows="9" style="width:100%;box-sizing:border-box;font-size:15px;margin:8px 0">' + esc(S.ppSend.text) + '</textarea>' +
      (onPhone() ? '<label for="pp_phone">Their cell phone number (you can leave this blank)</label><input id="pp_phone" type="tel" autocomplete="off" placeholder="704 555 0123">' : '') +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px">' + (onPhone() ? '<a class="btn" id="pp_sms" href="#">Text it</a>' : '') + '<button class="btn ghost" id="pp_copy">Copy message</button><button class="btn ghost" id="pp_done">Done</button></div>' +
      '<p class="note" id="pp_copied"></p></div>' : '';
    const msg = S.ppMsg ? '<div class="card" style="margin-top:18px;border-left:4px solid var(--gold)"><p style="margin:0">' + esc(S.ppMsg) + '</p></div>' : '';
    const form = '<div class="card" style="margin-top:18px"><h2>Add a person</h2>' +
      '<label for="pp_name">Name</label><input id="pp_name" placeholder="First name" autocomplete="off" name="pp_member_name">' +
      '<label for="pp_email">Email they will sign in with</label><input id="pp_email" type="email" autocomplete="off">' +
      '<label for="pp_role">Role</label><select id="pp_role">' + roleOpts('kid') + '</select>' +
      '<div id="pp_trow"><label for="pp_type">Is this person an adult or a child?</label><select id="pp_type"><option value="adult">Adult</option><option value="child">Child, 13 and under</option></select>' +
      '<p class="note" id="pp_tnote"></p></div>' +
      '<p class="note" style="margin-top:12px">When you tap Add person, Household COO emails them a link to choose their own password and sign in.</p>' +
      '<label for="pp_pw">Temporary password (leave blank, unless this is the TV screen)</label><input id="pp_pw" type="text" autocomplete="off" placeholder="Leave blank to email them">' +
      '<label id="pp_mrow" class="pp-chk" style="display:none;margin-top:10px"><input type="checkbox" id="pp_money"> Can see money</label>' +
      '<p class="note">Helpers and staff never see money.</p>' +
      '<div style="margin-top:12px"><button class="btn" id="pp_add">Add person</button></div></div>';
    const ex = 'yourname+tv@gmail.com';
const tvHelp = '<div class="card" style="margin-top:18px"><h2>Set up a TV screen</h2>' +
'<p class="note">Show the family board on a TV without putting a parent account on it. The TV gets its own sign-in that can only see the board. You create that sign-in here. Do not create an account on the TV.</p>' +
'<ol style="padding-left:20px;line-height:1.6;margin:10px 0">' +
'<li><b>Add a person</b> in the form above. Name: TV. Role: Staff. Email: use your own email and type +tv before the @ sign. For example, if your email is yourname@gmail.com, the TV email is <b>' + esc(ex) + '</b>. Nothing is sent to this email. Type a password of at least 8 characters in the Temporary password box and write it down. Tap Add person.</li>' +
'<li><b>Tick the TV box.</b> Under Your household, find TV and tick This is the TV screen account.</li>' +
'<li><b>On the TV</b>, open householdcoo.provisionhouse.org. Tap Sign in. Type the TV email and the password from step 1. Do not tap Create an account.</li>' +
'<li><b>The TV shows the family board only.</b> It cannot open anything else. If the TV does not change, reload it.</li></ol>' +
'<p class="note">Forgot the TV password? Under Your household, tap Set password on the TV row and type a new one. Then sign in on the TV with the new password.</p>' +
'<p class="note">The + sign works with Gmail and Google Workspace email. If your email provider does not accept it, use a different email address.</p></div>';
return '<div class="eyebrow">' + esc(S.hh.name) + '</div><h1>People.</h1><div class="rule"></div>' +
      '<div class="card"><h2>Your household</h2>' + (rows || '<p class="note">Just you so far.</p>') + '</div>' + msg + sendCard + form + pend + tvHelp;
  };

  window.peopleBind = function () {
    if (S.page !== 'people' || !S.invites) return;
    const $$ = s => document.querySelector(s);
    // Show whether each person has phone reminders turned on.
    (async () => {
      const spots = document.querySelectorAll('[data-pppush]'); if (!spots.length) return;
      let counts = null;
      try {
        const { data: { session } } = await sb.auth.getSession();
        const r = await fetch('/api/push', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + (session ? session.access_token : '') }, body: JSON.stringify({ mode: 'status' }) });
        const j = await r.json(); if (r.ok && j.counts) counts = j.counts;
      } catch (e) { }
      spots.forEach(el => {
        if (!counts) { el.textContent = 'Phone reminders: could not check right now.'; return; }
        const n = counts[el.dataset.pppush] || 0;
        el.textContent = n ? 'Phone reminders: on (' + n + ' phone' + (n > 1 ? 's' : '') + ')' : 'Phone reminders: off. Turn them on from Tasks on ' + (el.dataset.pppush === S.user.id ? 'your' : 'their') + ' phone.';
        el.style.color = n ? '#2f8f4e' : 'var(--red)';
      });
    })();
    const rs = $$('#pp_role');
    const ts = $$('#pp_type'), tnote = () => {
      const kid = rs.value === 'kid';
      $$('#pp_trow').style.display = kid ? 'block' : 'none';
      $$('#pp_tnote').textContent = ts.value === 'adult'
        ? 'Adults get their own private Money and Receipts. Parents cannot see them.'
        : 'Children use Members\' money, which parents manage.';
    };
    if (rs) rs.onchange = () => { $$('#pp_mrow').style.display = rs.value === 'adult' ? 'flex' : 'none'; tnote(); };
    if (ts) ts.onchange = tnote;
    if (rs) tnote();
    const sms = $$('#pp_sms');
    if (S.ppSend && $$('#pp_copy')) {
      const link = () => {
        if (!sms) return;
        const num = (($$('#pp_phone') || {}).value || '').replace(/[^0-9+]/g, '');
        sms.href = 'sms:' + num + '?&body=' + encodeURIComponent(S.ppSend.text);
      };
      link();
      if ($$('#pp_phone')) $$('#pp_phone').oninput = link;
      if (sms) sms.onclick = link;
      $$('#pp_copy').onclick = async () => {
        let ok = false;
        try { await navigator.clipboard.writeText(S.ppSend.text); ok = true; } catch (e) { const t = $$('#pp_sendtext'); t.focus(); t.select(); try { ok = document.execCommand('copy'); } catch (e2) {} }
        $$('#pp_copied').textContent = ok ? 'Copied. Paste it into a text or email.' : 'Press and hold the message above, tap Select All, then Copy.';
      };
      $$('#pp_done').onclick = () => { S.ppSend = null; S.ppMsg = ''; render(); };
    }
    const add = $$('#pp_add');
    if (add) add.onclick = async () => {
      const email = $$('#pp_email').value.trim(), name = $$('#pp_name').value.trim(), role = $$('#pp_role').value;
      const pw = $$('#pp_pw').value;
      if (!email) { alert('Type their email.'); return; }
      if (pw && pw.length < 8) { alert('The temporary password needs at least 8 characters, or leave it blank.'); return; }
      add.disabled = true;
      const before = S.members.map(x => x.user_id), isAdultKid = role === 'kid' && $$('#pp_type').value === 'adult';
      const { data, error } = await sb.rpc('invite_member', { h: S.me.household_id, p_email: email, p_name: name, p_role: role, p_money: role === 'adult' && $$('#pp_money').checked });
      add.disabled = false;
      if (error) { alert(error.message); return; }
      S.ppSend = null;
      if (data === 'added') S.ppMsg = (name || email) + ' is now in your household. They already have their own account, so they sign in with their own email and password.';
      else if (!pw) {
        const st = await sendEmail(email);
        S.ppMsg = (name || email) + ' is added. ' + emailMsg(st, name || email);
      } else {
        const st = await makeLogin(email, pw), bad = loginMsg(st, name || email);
        if (bad) S.ppMsg = bad;
        else { S.ppMsg = (name || email) + ' is added. Give them the message below so they can sign in.'; S.ppSend = { name: name || email, text: inviteText(name, email, pw) }; }
      }
      await reloadMembers();
      if (isAdultKid) {
        const fresh = S.members.filter(x => !before.includes(x.user_id)).map(x => x.user_id);
        await writeTypes(t => { fresh.forEach(u => { t.adult[u] = true; }); if (data !== 'added') t.adultEmail[lc(email)] = true; });
      }
      await loadInvites(); render();
    };
    document.querySelectorAll('[data-pprole]').forEach(s => s.onchange = async () => {
      const m = S.members.find(x => x.user_id === s.dataset.pprole);
      const { error } = await sb.rpc('update_member', { h: S.me.household_id, u: m.user_id, p_role: s.value, p_money: false });
      if (error) alert(error.message);
      if (s.value !== 'adult') { delete S.cal.perms[m.user_id]; }
      await reloadMembers(); render();
    });
    document.querySelectorAll('[data-pptype]').forEach(s => s.onchange = async () => {
      const u = s.dataset.pptype, adult = s.value === 'adult';
      if (!adult && !confirm('Make ' + nm(u) + ' a child? Their private money stays private and will not be shown to you. They will use Members\' money instead.')) { render(); return; }
      await writeTypes(t => { if (adult) t.adult[u] = true; else delete t.adult[u]; });
      render();
    });
    document.querySelectorAll('[data-ppmoney]').forEach(c => c.onchange = async () => {
      const m = S.members.find(x => x.user_id === c.dataset.ppmoney);
      const { error } = await sb.rpc('update_member', { h: S.me.household_id, u: m.user_id, p_role: m.role, p_money: c.checked });
      if (error) alert(error.message);
      await reloadMembers(); render();
    });
    document.querySelectorAll('[data-ppadd]').forEach(c => c.onchange = async () => {
      if (c.checked) S.cal.perms[c.dataset.ppadd] = true; else delete S.cal.perms[c.dataset.ppadd];
      await saveCal(); render();
    });
    document.querySelectorAll('[data-pptv]').forEach(c => c.onchange = async () => {
S.cal.tv = S.cal.tv || {}; if (c.checked) S.cal.tv[c.dataset.pptv] = true; else delete S.cal.tv[c.dataset.pptv];
await saveCal(); render();
});
document.querySelectorAll('[data-ppdel]').forEach(b => b.onclick = async () => {
      if (!confirm('Remove ' + nm(b.dataset.ppdel) + ' from your household?')) return;
      const { error } = await sb.rpc('remove_member', { h: S.me.household_id, u: b.dataset.ppdel });
      if (error) alert(error.message);
      await reloadMembers(); render();
    });
    document.querySelectorAll('[data-ppsetpw]').forEach(b => b.onclick = async () => {
      const id = b.dataset.ppsetpw, who = nm(id);
      const pw = window.prompt('Type a new password for ' + who + ' (at least 8 characters). Use it to sign in on that device.');
      if (pw === null) return;
      if (pw.length < 8) { alert('The password needs at least 8 characters.'); return; }
      b.disabled = true;
      const st = await makeLogin('', pw, id);
      S.ppSend = null;
      if (st === 'updated') {
        S.ppMsg = 'Done. ' + who + ' has a new password. Send them the message below.';
        if (makeLogin.email) S.ppSend = { name: who, text: inviteText(who, makeLogin.email, pw) };
      } else if (st === 'signed_in') {
        S.ppMsg = who + ' has already signed in, so their money is private and only they can change their password. On the sign-in screen they tap Forgot password.';
      } else S.ppMsg = 'The password could not be set. Please try again.';
      render();
    });
    document.querySelectorAll('[data-ppresend]').forEach(b => b.onclick = async () => {
      const pw = window.prompt('Type a temporary password for ' + (b.dataset.ppname || b.dataset.ppresend) + ' (at least 8 characters). You give it to them.');
      if (pw === null) return;
      if (pw.length < 8) { alert('The password needs at least 8 characters.'); return; }
      b.disabled = true;
      const st = await makeLogin(b.dataset.ppresend, pw), bad = loginMsg(st, b.dataset.ppname || b.dataset.ppresend);
      if (bad) S.ppMsg = bad;
      else { S.ppMsg = 'Done. Send ' + (b.dataset.ppname || b.dataset.ppresend) + ' the message below so they can sign in.'; S.ppSend = { name: b.dataset.ppname || b.dataset.ppresend, text: inviteText(b.dataset.ppname, b.dataset.ppresend, pw) }; }
      render();
    });
    document.querySelectorAll('[data-ppmail]').forEach(b => b.onclick = async () => {
      const who = nm(b.dataset.ppmail);
      b.disabled = true; b.textContent = 'Sending...';
      const st = await sendEmail('', b.dataset.ppmail);
      S.ppSend = null; S.ppMsg = emailMsg(st, who);
      render();
    });
    document.querySelectorAll('[data-ppinvite]').forEach(b => b.onclick = async () => {
      const who = b.dataset.ppname || b.dataset.ppinvite;
      b.disabled = true; b.textContent = 'Sending...';
      const st = await sendEmail(b.dataset.ppinvite);
      S.ppSend = null; S.ppMsg = emailMsg(st, who);
      render();
    });
    document.querySelectorAll('[data-ppcancel]').forEach(b => b.onclick = async () => {
      await sb.from('household_invites').delete().eq('id', b.dataset.ppcancel);
      await loadInvites(); render();
    });
  };
})();
