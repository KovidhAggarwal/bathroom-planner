/** The public page where a shop buys the planner (/buy) or pays to continue (/renew). */
export const BUY_PAGE = /* html */ `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fitकारी</title>
<link rel="icon" href="/icon.png">
<style>
  :root { --teal:#1f3c98; --red:#b91c1c; --line:#e5e5e2; --mut:#6b6b6b; }
  * { box-sizing:border-box; }
  body { margin:0; font:15px/1.5 system-ui,"Segoe UI",sans-serif; background:#f5f5f3; color:#1f1f1f; }
  header { background:#fff; border-bottom:1px solid var(--line); padding:12px 20px; display:flex; align-items:center; gap:12px; }
  header h1 { font-size:24px; margin:0; font-weight:800; line-height:1.1; }
  header p { margin:2px 0 0; color:var(--mut); font-size:14px; }
  .b1 { color:#0124a1; } .b2 { color:#fc5444; }
  main { max-width:560px; margin:0 auto; padding:18px; }
  .card { background:#fff; border:1px solid var(--line); border-radius:10px; padding:18px; margin-bottom:14px; }
  h2 { font-size:16px; margin:0 0 12px; }
  .plans { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:14px; }
  .plan { border:2px solid var(--line); border-radius:10px; padding:12px; cursor:pointer; text-align:center; background:#fff; font:inherit; }
  .plan b { display:block; font-size:22px; }
  .plan.on { border-color:var(--teal); background:#f0fdfa; }
  .plan small { color:var(--mut); }
  label { display:block; font-size:13px; color:var(--mut); margin-bottom:10px; }
  input { display:block; width:100%; font:inherit; padding:8px 10px; border:1px solid #ccc; border-radius:6px; color:#1f1f1f; margin-top:3px; }
  .two { display:grid; grid-template-columns:1fr 1fr; gap:0 10px; }
  button.pay { width:100%; padding:11px; font:inherit; font-weight:600; font-size:16px; border:0; border-radius:8px; background:var(--teal); color:#fff; cursor:pointer; }
  button.pay:disabled { opacity:.6; cursor:wait; }
  .msg { padding:10px 12px; border-radius:8px; margin-bottom:12px; }
  .err { background:#fee2e2; color:var(--red); }
  .note { background:#fef3c7; color:#92400e; }
  .good { background:#dcfce7; color:#166534; }
  .mut { color:var(--mut); font-size:13px; }
  .big { font-size:18px; font-weight:600; }
  a { color:var(--teal); }
  [hidden] { display:none !important; }
</style>
</head>
<body>
<header><img src="/icon.png" alt="" width="40" height="40"><div><h1><span class="b1">Fit</span><span class="b2">कारी</span></h1><p id="sub"></p></div></header>
<main>
  <div id="test" class="msg note" hidden>Test mode: no real money is taken. Use Razorpay's test card or UPI.</div>
  <div id="off" class="msg note" hidden></div>
  <div id="err" class="msg err" hidden></div>

  <form id="form" class="card" hidden>
    <h2 id="title"></h2>
    <div class="plans" id="plans"></div>
    <div id="newShop">
      <label>Shop name <input name="shopName" maxlength="120"></label>
      <div class="two">
        <label>Your name <input name="ownerName" maxlength="100"></label>
        <label>Phone <input name="phone" inputmode="tel" maxlength="30"></label>
      </div>
      <label>City <input name="city" maxlength="60"></label>
      <h2 style="margin-top:6px">Your login for the app</h2>
    </div>
    <label>Username <input name="username" autocomplete="username" maxlength="40" autocapitalize="none"
      placeholder="for example sharma-sanitary"></label>
    <div id="newPass">
      <label>Password (at least 8 characters) <input name="password" type="password" autocomplete="new-password" minlength="8"></label>
    </div>
    <button class="pay" id="payBtn">Pay</button>
    <p class="mut" id="switch"></p>
  </form>

  <div id="done" class="card" hidden></div>
  <p class="mut" id="contact"></p>
</main>
<script src="https://checkout.razorpay.com/v1/checkout.js"></script>
<script>
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" })[c]);
const renew = location.pathname.startsWith("/renew");
const f = $("#form");
let info = null, plan = "year";

const rupees = (n) => "₹" + Number(n).toLocaleString("en-IN");
const nice = (d) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
function error(text) { const e = $("#err"); e.textContent = text || ""; e.hidden = !text; if (text) e.scrollIntoView({ block: "center" }); }

async function post(path, data) {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || ("Error " + r.status));
  return j;
}

function drawPlans() {
  $("#plans").innerHTML = info.plans.map((p) => {
    const perMonth = p.months > 1 ? '<small>' + rupees(Math.round(p.price / p.months)) + ' a month</small>' : '<small>pay every month</small>';
    return '<button type="button" class="plan' + (p.id === plan ? " on" : "") + '" data-plan="' + p.id + '">' + esc(p.label) + '<b>' + rupees(p.price) + '</b>' + perMonth + '</button>';
  }).join("");
  const p = info.plans.find((x) => x.id === plan);
  $("#payBtn").textContent = "Pay " + rupees(p ? p.price : 0);
}

async function start() {
  $("#sub").textContent = renew ? "Pay to continue using the planner" : "3D bathroom designs for your shop";
  $("#title").textContent = renew ? "Renew your subscription" : "Buy the planner for your shop";
  $("#newShop").hidden = $("#newPass").hidden = renew;
  $("#switch").innerHTML = renew ? 'New shop? <a href="/buy">Buy the planner</a>' : 'Already have a login? <a href="/renew">Renew here</a>';
  const u = new URLSearchParams(location.search).get("u");
  if (u) f.username.value = u;
  try { info = await (await fetch("/v1/pay/plans")).json(); }
  catch { error("Cannot reach the server. Please check the internet and reload."); return; }
  if (info.contact) $("#contact").textContent = "Questions? Call or WhatsApp " + info.contact;
  if (!info.enabled) {
    $("#off").textContent = "Online payment is not open yet." + (info.contact ? " Please call or WhatsApp " + info.contact + "." : " Please contact us.");
    $("#off").hidden = false; return;
  }
  $("#test").hidden = !info.test;
  if (!info.plans.some((p) => p.id === plan)) plan = info.plans[0].id;
  drawPlans();
  f.hidden = false;
}

$("#plans").addEventListener("click", (e) => {
  const b = e.target.closest("[data-plan]"); if (!b) return;
  plan = b.dataset.plan; drawPlans();
});

f.addEventListener("submit", async (e) => {
  e.preventDefault(); error("");
  const btn = $("#payBtn"); btn.disabled = true;
  try {
    const order = await post("/v1/pay/order", {
      kind: renew ? "renew" : "new", plan,
      username: f.username.value.trim().toLowerCase(),
      password: f.password.value, shopName: f.shopName.value, ownerName: f.ownerName.value,
      phone: f.phone.value, city: f.city.value,
    });
    const rzp = new Razorpay({
      key: order.keyId, amount: order.amount, currency: order.currency, order_id: order.orderId,
      name: "Fitकारी", image: location.origin + "/icon.png", description: order.description + (renew ? " for " + order.shop : ""),
      prefill: order.prefill, theme: { color: "#0f766e" },
      handler: async (res) => {
        try {
          const r = await post("/v1/pay/verify", { orderId: res.razorpay_order_id, paymentId: res.razorpay_payment_id, signature: res.razorpay_signature });
          showDone(r);
        } catch (err) { error(err.message + " Payment id: " + res.razorpay_payment_id); btn.disabled = false; }
      },
      modal: { ondismiss: () => { btn.disabled = false; } },
    });
    rzp.on("payment.failed", (r) => { error("Payment failed: " + ((r.error && r.error.description) || "please try again") + "."); });
    rzp.open();
  } catch (err) { error(err.message); btn.disabled = false; }
});

function showDone(r) {
  f.hidden = true; $("#test").hidden = true;
  const d = $("#done");
  d.innerHTML = r.kind === "new"
    ? '<div class="msg good big">Payment done. Welcome!</div>' +
      '<p><b>' + esc(r.shop) + '</b> can use the planner until <b>' + esc(nice(r.paidUntil)) + '</b>.</p>' +
      '<p>Your username: <b>' + esc(r.username) + '</b><br><span class="mut">and the password you just chose. Please note them down.</span></p>' +
      '<h2>Next</h2><ol><li><a href="' + esc(info.download) + '" target="_blank" rel="noopener">Download the planner</a> (the "Setup.exe" file) and install it.</li>' +
      '<li>Open it and sign in with your username and password.</li></ol>'
    : '<div class="msg good big">Payment done. Thank you!</div>' +
      '<p><b>' + esc(r.shop) + '</b> is now paid until <b>' + esc(nice(r.paidUntil)) + '</b>.</p>' +
      '<p>Go back to the planner and click <b>"I\\'ve paid, check again"</b>, or just reopen it.</p>';
  d.hidden = false;
}

start();
</script>
</body>
</html>`;
