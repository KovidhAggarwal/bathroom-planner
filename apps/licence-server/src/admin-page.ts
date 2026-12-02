/** The admin page (one file, no build step): add shops, record payments, switch shops on/off. */
export const ADMIN_PAGE = /* html */ `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fitकारी – shops</title>
<link rel="icon" href="/icon.png">
<style>
  :root { --teal:#1f3c98; --red:#b91c1c; --amber:#b45309; --line:#e5e5e2; --mut:#6b6b6b; }
  * { box-sizing: border-box; }
  body { margin:0; font:14px/1.45 system-ui,"Segoe UI",sans-serif; background:#f5f5f3; color:#1f1f1f; }
  header { background:#fff; border-bottom:1px solid var(--line); padding:10px 20px; display:flex; align-items:center; gap:10px; }
  header h1 { font-size:20px; margin:0; flex:1; font-weight:800; }
  header h1 small { font-size:14px; font-weight:400; color:var(--mut); margin-left:6px; }
  .b1 { color:#0124a1; } .b2 { color:#fc5444; }
  main { max-width:1100px; margin:0 auto; padding:18px; }
  .card { background:#fff; border:1px solid var(--line); border-radius:8px; padding:14px 16px; margin-bottom:14px; }
  h2 { font-size:15px; margin:0 0 10px; }
  label { display:inline-flex; flex-direction:column; gap:2px; font-size:12px; color:var(--mut); margin:0 10px 8px 0; }
  input, select { font:inherit; padding:5px 7px; border:1px solid #ccc; border-radius:5px; color:#1f1f1f; min-width:0; }
  button { font:inherit; padding:5px 11px; border:1px solid #bbb; border-radius:5px; background:#fff; cursor:pointer; }
  button:hover { background:#f0f0ee; }
  button.main { background:var(--teal); border-color:var(--teal); color:#fff; }
  button.danger { color:var(--red); }
  table { width:100%; border-collapse:collapse; }
  th, td { text-align:left; padding:7px 6px; border-bottom:1px solid var(--line); vertical-align:top; }
  th { font-size:12px; color:var(--mut); font-weight:600; }
  .tag { display:inline-block; padding:1px 7px; border-radius:10px; font-size:12px; font-weight:600; }
  .ok { background:#dcfce7; color:#166534; } .off { background:#fee2e2; color:var(--red); } .soon { background:#fef3c7; color:var(--amber); }
  .mut { color:var(--mut); font-size:12px; }
  .row-actions button { margin:0 4px 4px 0; }
  .detail { background:#fafaf8; }
  .detail td { padding:10px 12px 14px; }
  .cols { display:grid; grid-template-columns:repeat(auto-fit,minmax(260px,1fr)); gap:16px; }
  .msg { padding:8px 12px; border-radius:6px; margin-bottom:12px; display:none; }
  .msg.err { display:block; background:#fee2e2; color:var(--red); }
  .msg.good { display:block; background:#dcfce7; color:#166534; }
  #login { max-width:340px; margin:80px auto; }
  ul { margin:4px 0; padding-left:18px; }
</style>
</head>
<body>
<header><img src="/icon.png" alt="" width="34" height="34"><h1><span class="b1">Fit</span><span class="b2">कारी</span><small>shops</small></h1><button id="out" hidden>Sign out</button></header>
<main>
  <div id="msg" class="msg"></div>

  <form id="login" class="card" hidden>
    <h2>Admin sign in</h2>
    <label style="display:flex">Admin password <input type="password" name="password" required autofocus></label>
    <button class="main">Sign in</button>
  </form>

  <div id="app" hidden>
    <div class="card">
      <h2>Shops <span id="summary" class="mut"></span></h2>
      <table>
        <thead><tr><th>Shop</th><th>Status</th><th>Paid until</th><th>Computers</th><th>Logins</th><th></th></tr></thead>
        <tbody id="shops"></tbody>
      </table>
    </div>

    <form id="prices" class="card">
      <h2>Online payments (Razorpay) <span id="rzStatus" class="tag"></span></h2>
      <div class="mut" id="rzNote" style="margin-bottom:10px"></div>
      <label>Monthly price ₹ <input name="price_month" type="number" min="0" style="width:110px"></label>
      <label>Yearly price ₹ <input name="price_year" type="number" min="0" style="width:110px"></label>
      <label>Computers for shops that buy online <input name="new_shop_devices" type="number" min="1" max="50" style="width:80px"></label>
      <label>Your phone / WhatsApp (shown on the buy page) <input name="contact" maxlength="60"></label>
      <br><button class="main">Save</button>
      <span class="mut">Buy page for new shops: <a href="/buy" target="_blank">/buy</a> · renew page: <a href="/renew" target="_blank">/renew</a></span>
      <h2 style="margin-top:16px">Recent online payments</h2>
      <table>
        <thead><tr><th>Started</th><th>Shop</th><th>Username</th><th>Plan</th><th>Amount</th><th>Status</th></tr></thead>
        <tbody id="orders"></tbody>
      </table>
    </form>

    <form id="add" class="card">
      <h2>Add a shop</h2>
      <label>Shop name <input name="name" required></label>
      <label>Phone <input name="phone"></label>
      <label>City <input name="city"></label>
      <label>Paid until <input name="paidUntil" type="date" required></label>
      <label>Computers allowed <input name="maxDevices" type="number" min="1" max="50" value="2" style="width:80px"></label>
      <br>
      <label>Owner username <input name="username" required pattern="[a-z0-9._-]{3,40}" title="3–40 small letters, digits, . - _"></label>
      <label>Owner password <input name="password" required minlength="8"></label>
      <label>Owner name <input name="ownerName"></label>
      <br><button class="main">Add shop</button>
      <span class="mut">Give the shop its username and password. They sign in once in the app.</span>
    </form>
  </div>
</main>
<script>
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" })[c]);
let data = null;
const open = new Set();

function say(text, good) {
  const m = $("#msg");
  m.textContent = text;
  m.className = "msg " + (good ? "good" : "err");
  if (good) setTimeout(() => { if (m.textContent === text) m.className = "msg"; }, 3000);
}

async function api(path, method = "GET", body) {
  const r = await fetch("/admin/api" + path, {
    method, headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined, credentials: "same-origin",
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && j.code === "admin") { show(false); throw new Error("Please sign in"); }
  if (!r.ok) throw new Error(j.error || ("Error " + r.status));
  return j;
}

function show(signedIn) {
  $("#login").hidden = signedIn; $("#app").hidden = !signedIn; $("#out").hidden = !signedIn;
}

const daysLeft = (date) => Math.round((Date.parse(date) - Date.parse(data.today)) / 86400000);
const plusMonths = (n) => { const d = new Date(); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 10); };

function status(s) {
  if (!s.active) return '<span class="tag off">Switched off</span>';
  const d = daysLeft(s.paid_until);
  if (d < 0) return '<span class="tag off">Not paid</span>';
  if (d <= 7) return '<span class="tag soon">Ends in ' + d + ' day' + (d === 1 ? "" : "s") + '</span>';
  return '<span class="tag ok">Active</span>';
}

function render() {
  const rows = [];
  let active = 0;
  for (const s of data.shops) {
    const users = data.users.filter((u) => u.shop_id === s.id);
    const devs = data.devices.filter((d) => d.shop_id === s.id);
    const pays = data.payments.filter((p) => p.shop_id === s.id);
    if (s.active && daysLeft(s.paid_until) >= 0) active++;
    rows.push('<tr>' +
      '<td><b>' + esc(s.name) + '</b><div class="mut">' + esc([s.city, s.phone].filter(Boolean).join(" · ")) + '</div></td>' +
      '<td>' + status(s) + '</td>' +
      '<td>' + esc(s.paid_until) + '</td>' +
      '<td>' + devs.length + ' / ' + s.max_devices + '</td>' +
      '<td>' + users.map((u) => esc(u.username)).join(", ") + '</td>' +
      '<td class="row-actions"><button data-act="toggle" data-id="' + s.id + '">' + (open.has(s.id) ? "Close" : "Open") + '</button></td></tr>');
    if (open.has(s.id)) rows.push('<tr class="detail"><td colspan="6"><div class="cols">' +
      '<div><h2>Record a payment</h2>' +
      '<form data-form="pay" data-id="' + s.id + '">' +
      '<label>Amount ₹ <input name="amount" type="number" min="0" required style="width:100px"></label>' +
      '<label>Months <input name="months" type="number" min="1" max="60" value="12" required style="width:70px"></label>' +
      '<label>How <select name="method"><option>UPI</option><option>Bank</option><option>Cash</option><option>Other</option></select></label>' +
      '<label>Reference <input name="reference" placeholder="UPI ref no."></label>' +
      '<button class="main">Save payment</button></form>' +
      '<div class="mut">Adds the months from ' + (daysLeft(s.paid_until) < 0 ? "today" : esc(s.paid_until)) + ' and switches the shop on.</div>' +
      '<h2 style="margin-top:14px">Payments</h2>' +
      (pays.length ? '<ul>' + pays.map((p) => '<li>' + esc(p.paid_on) + ': ₹' + p.amount + ' for ' + p.months + ' month' + (p.months === 1 ? "" : "s") + ' <span class="mut">' + esc([p.method, p.reference].filter(Boolean).join(" ")) + '</span></li>').join("") + '</ul>' : '<div class="mut">None yet</div>') +
      '</div>' +
      '<div><h2>Shop</h2><form data-form="edit" data-id="' + s.id + '">' +
      '<label>Name <input name="name" value="' + esc(s.name) + '"></label>' +
      '<label>Phone <input name="phone" value="' + esc(s.phone) + '"></label>' +
      '<label>City <input name="city" value="' + esc(s.city) + '"></label>' +
      '<label>Paid until <input name="paidUntil" type="date" value="' + esc(s.paid_until) + '"></label>' +
      '<label>Computers allowed <input name="maxDevices" type="number" min="1" max="50" value="' + s.max_devices + '" style="width:70px"></label>' +
      '<br><button>Save</button> <button type="button" class="' + (s.active ? "danger" : "main") + '" data-act="active" data-id="' + s.id + '" data-on="' + (s.active ? 0 : 1) + '">' + (s.active ? "Switch off" : "Switch on") + '</button></form></div>' +
      '<div><h2>Logins</h2><ul>' + users.map((u) => '<li><b>' + esc(u.username) + '</b> <span class="mut">' + esc(u.role) + (u.name ? " · " + esc(u.name) : "") + '</span><br>' +
        '<button data-act="pw" data-id="' + u.id + '">New password</button>' + (u.role === "owner" ? "" : ' <button class="danger" data-act="deluser" data-id="' + u.id + '">Remove</button>') + '</li>').join("") + '</ul>' +
      '<form data-form="user" data-id="' + s.id + '"><label>Username <input name="username" required pattern="[a-z0-9._-]{3,40}"></label>' +
      '<label>Password <input name="password" required minlength="8"></label><label>Name <input name="name"></label>' +
      '<button>Add staff login</button></form>' +
      '<h2 style="margin-top:14px">Computers</h2>' +
      (devs.length ? '<ul>' + devs.map((d) => '<li>' + esc(d.name || "Computer") + ' <span class="mut">last seen ' + esc(d.last_seen.slice(0, 10)) + '</span> <button class="danger" data-act="deldev" data-id="' + d.id + '">Remove</button></li>').join("") + '</ul>' : '<div class="mut">Not signed in anywhere yet</div>') +
      '</div></div></td></tr>');
  }
  $("#shops").innerHTML = rows.join("") || '<tr><td colspan="6" class="mut">No shops yet. Add one below.</td></tr>';
  $("#summary").textContent = "(" + data.shops.length + " total, " + active + " active)";
}

async function load() {
  data = await api("/shops");
  show(true);
  render();
  await loadPay();
}

async function loadPay() {
  const p = await api("/settings");
  const f = $("#prices");
  if (document.activeElement?.form !== f)
    for (const k of ["price_month", "price_year", "new_shop_devices", "contact"]) f[k].value = p.settings[k] ?? "";
  const st = $("#rzStatus");
  st.textContent = p.razorpay === "live" ? "Live" : p.razorpay === "test" ? "Test mode" : "Not connected";
  st.className = "tag " + (p.razorpay === "live" ? "ok" : p.razorpay === "test" ? "soon" : "off");
  $("#rzNote").textContent = p.razorpay === "not set"
    ? "Razorpay keys are not added yet, so the buy page says online payment is not open. You can still add shops by hand below."
    : (p.webhook ? "" : "Webhook secret not added yet: payments still work, but add it so a payment is never missed if the shop closes the page.");
  const label = { month: "1 month", year: "1 year" };
  $("#orders").innerHTML = p.orders.map((o) => "<tr><td>" + esc(new Date(o.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })) + "</td><td>" +
    esc(o.shop || (o.kind === "renew" ? "(renewal)" : "")) + (o.phone ? '<div class="mut">' + esc(o.phone) + "</div>" : "") + "</td><td>" + esc(o.username) +
    "</td><td>" + esc(label[o.plan] || o.plan) + (o.kind === "renew" ? " renewal" : " new shop") + "</td><td>₹" + o.amount + "</td><td>" +
    (o.status === "paid" ? '<span class="tag ok">Paid</span>' : '<span class="tag soon">Not paid</span><div class="mut">left without paying</div>') + "</td></tr>").join("") ||
    '<tr><td colspan="6" class="mut">None yet</td></tr>';
}

$("#prices").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    await api("/settings", "PUT", { price_month: f.price_month.value, price_year: f.price_year.value, new_shop_devices: f.new_shop_devices.value, contact: f.contact.value });
    say("Saved", true);
    await loadPay();
  } catch (err) { say(err.message); }
});

$("#login").addEventListener("submit", async (e) => {
  e.preventDefault();
  try { await api("/login", "POST", { password: e.target.password.value }); e.target.reset(); await load(); }
  catch (err) { say(err.message); }
});
$("#out").addEventListener("click", async () => { await api("/logout", "POST").catch(() => {}); show(false); });

$("#add").paidUntil.value = plusMonths(1);
$("#add").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    await api("/shops", "POST", {
      name: f.name.value, phone: f.phone.value, city: f.city.value, paidUntil: f.paidUntil.value,
      maxDevices: Number(f.maxDevices.value), username: f.username.value, password: f.password.value,
      ownerName: f.ownerName.value,
    });
    say("Shop added. Username: " + f.username.value, true);
    f.reset(); f.paidUntil.value = plusMonths(1);
    await load();
  } catch (err) { say(err.message); }
});

document.addEventListener("submit", async (e) => {
  const f = e.target; const kind = f.dataset.form; if (!kind) return;
  e.preventDefault();
  const id = f.dataset.id;
  try {
    if (kind === "pay") {
      const r = await api("/shops/" + id + "/payments", "POST", { amount: Number(f.amount.value), months: Number(f.months.value), method: f.method.value, reference: f.reference.value });
      say("Payment saved. Paid until " + r.paidUntil, true);
    } else if (kind === "edit") {
      await api("/shops/" + id, "PATCH", { name: f.name.value, phone: f.phone.value, city: f.city.value, paidUntil: f.paidUntil.value, maxDevices: Number(f.maxDevices.value) });
      say("Saved", true);
    } else if (kind === "user") {
      await api("/shops/" + id + "/users", "POST", { username: f.username.value, password: f.password.value, name: f.name.value, role: "staff" });
      say("Login added: " + f.username.value, true);
    }
    await load();
  } catch (err) { say(err.message); }
});

document.addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-act]"); if (!b) return;
  const { act, id } = b.dataset;
  try {
    if (act === "toggle") { open.has(id) ? open.delete(id) : open.add(id); render(); return; }
    if (act === "active") await api("/shops/" + id, "PATCH", { active: b.dataset.on === "1" });
    if (act === "pw") {
      const pw = prompt("New password (at least 8 characters):"); if (!pw) return;
      await api("/users/" + id + "/password", "POST", { password: pw }); say("Password changed", true);
    }
    if (act === "deluser" && confirm("Remove this login?")) await api("/users/" + id, "DELETE");
    if (act === "deldev" && confirm("Remove this computer? It will need to sign in again.")) await api("/devices/" + id, "DELETE");
    await load();
  } catch (err) { say(err.message); }
});

load().catch(() => show(false));
</script>
</body>
</html>`;
