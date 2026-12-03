// Timesheets page: "Clock-in reminders" card (admins and managing directors). Emails anyone who has not clocked in by the
// chosen time, and optionally sends managers and HR officers a list. Database: phase49-clock-in-reminders.sql.

(function () {
  const WS = (() => { try { return localStorage.getItem("kairoxWorkspace") || "kairox-exchange"; } catch (e) { return "kairox-exchange"; } })();
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[c]));
  const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const when = (iso) => new Date(iso).toLocaleString("en-GB", { timeZone: "America/Jamaica", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

  let s = null;
  let people = [];

  function card() {
    const box = document.createElement("section");
    box.className = "page-card";
    box.id = "crCard";
    const after = document.getElementById("tsSwitchCard");
    const main = document.querySelector("main") || document.body;
    if (after && after.parentNode) after.after(box); else main.insertBefore(box, main.querySelector(".page-card"));
    return box;
  }

  function warnings() {
    const w = [];
    if (!s.clock_in_on) w.push("Clock-in is off for employees, so no reminders will be sent. An admin can turn it on above.");
    if (!s.email_ready) w.push("Email is not set up yet (Settings > Email alerts), so no reminders can be sent.");
    if (!s.scheduler_ready) w.push("The reminder schedule is not running. In Supabase, switch on pg_cron (Database > Extensions), then run phase49-clock-in-reminders.sql again.");
    return w;
  }

  function render(box) {
    const w = warnings();
    box.innerHTML = `
      <div class="page-card-head"><div><h3>Clock-in reminders</h3>
        <p>Anyone who has not clocked in by this time gets one email. People on approved leave, on a public holiday, or already clocked in are not reminded.</p></div></div>
      ${w.length ? `<div style="background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;border-radius:10px;padding:10px 12px;margin:0 0 12px">${w.map((x) => `<p style="margin:2px 0">${esc(x)}</p>`).join("")}</div>` : ""}
      <label style="display:flex;gap:8px;align-items:center;font-weight:700;margin:0 0 12px"><input type="checkbox" id="crOn" ${s.enabled ? "checked" : ""}> Send clock-in reminders</label>
      <div style="display:flex;gap:18px;flex-wrap:wrap;align-items:flex-end;margin:0 0 12px">
        <div class="field" style="margin:0"><label for="crTime">Remind at (Jamaica time)</label><input type="time" id="crTime" value="${esc(s.remind_at)}" step="300" style="min-width:140px"></div>
        <fieldset style="border:0;padding:0;margin:0"><legend style="font-weight:700;font-size:14px;margin-bottom:6px">On these days</legend>
          <div style="display:flex;gap:10px;flex-wrap:wrap">${DAYS.map((d, i) => `<label style="display:flex;gap:4px;align-items:center"><input type="checkbox" class="crDay" value="${i + 1}" ${s.days.includes(i + 1) ? "checked" : ""}> ${d}</label>`).join("")}</div></fieldset>
      </div>
      <label style="display:flex;gap:8px;align-items:flex-start;margin:0 0 14px"><input type="checkbox" id="crManagers" ${s.notify_managers ? "checked" : ""} style="margin-top:3px">
        <span>Also email each manager (their own team) and the HR officers one list of who had not clocked in</span></label>
      <details style="margin:0 0 14px"><summary style="cursor:pointer;font-weight:700">Who gets reminders (${people.filter((p) => p.has_login !== false && !s.skip.includes(p.id)).length} of ${people.length})</summary>
        <p class="muted small" style="margin:6px 0">Untick anyone who does not need to clock in, for example someone who works away from the office. People without a My portal login cannot clock in, so they are never reminded.</p>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:6px">${people.map((p) => {
          const noLogin = p.has_login === false;
          return `<label style="display:flex;gap:6px;align-items:center${noLogin ? ";opacity:.55" : ""}"><input type="checkbox" class="crPerson" value="${esc(p.id)}" ${!noLogin && !s.skip.includes(p.id) ? "checked" : ""} ${noLogin ? "disabled" : ""}>
            <span>${esc(p.name)}${noLogin ? ' <span class="muted small">(no login)</span>' : ""}</span></label>`;
        }).join("") || '<p class="muted">No employees.</p>'}</div></details>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <button type="button" class="btn primary" id="crSave">Save reminders</button>
        <span id="crMsg" class="form-message" role="status" style="margin:0"></span>
      </div>
      <p class="muted small" style="margin:10px 0 0">${s.sent_7_days ? `${s.sent_7_days} ${s.sent_7_days === 1 ? "reminder" : "reminders"} sent in the last 7 days. Last one: ${esc(when(s.last_sent))}.` : "No reminders sent in the last 7 days."}
        Emails count towards your Gmail limit of about 90 a day.</p>`;
  }

  function say(text, ok) { const m = document.getElementById("crMsg"); m.textContent = text; m.className = `form-message ${ok ? "ok" : "error"}`; }

  async function save() {
    const days = [...document.querySelectorAll(".crDay:checked")].map((b) => Number(b.value));
    const skip = [...document.querySelectorAll(".crPerson:not(:disabled)")].filter((b) => !b.checked).map((b) => b.value);
    const on = document.getElementById("crOn").checked;
    const time = document.getElementById("crTime").value;
    if (on && !time) return say("Choose a time.", false);
    if (on && !days.length) return say("Tick at least one day.", false);
    const btn = document.getElementById("crSave"); btn.disabled = true;
    const { error } = await supabaseClient.rpc("save_clock_reminders", {
      p_workspace: WS, p_enabled: on, p_time: time || "08:15", p_days: days, p_managers: document.getElementById("crManagers").checked, p_skip: skip
    });
    btn.disabled = false;
    if (error) return say(/could not find the function/i.test(error.message || "") ? "Run phase49-clock-in-reminders.sql in Supabase first." : error.message || "Not saved.", false);
    Object.assign(s, { enabled: on, remind_at: time, days, skip, notify_managers: document.getElementById("crManagers").checked });
    say(on ? `Saved. Reminders go out at ${time} on ${days.map((d) => DAYS[d - 1]).join(", ")}. A change made after today's time starts tomorrow.` : "Saved. No reminders will be sent.", true);
  }

  async function start() {
    if (typeof supabaseClient === "undefined") return;
    const { data } = await supabaseClient.auth.getSession();
    if (!data || !data.session) return;
    const { data: role } = await supabaseClient.rpc("get_my_role", { p_workspace: WS });
    if (!["admin", "director"].includes(role)) return;
    const res = await supabaseClient.rpc("clock_reminder_settings", { p_workspace: WS });
    const box = card();
    if (res.error || !res.data || !res.data.length) {
      box.innerHTML = `<div class="page-card-head"><div><h3>Clock-in reminders</h3><p>${esc(/could not find the function/i.test((res.error && res.error.message) || "")
        ? "Not set up yet. Run phase49-clock-in-reminders.sql in Supabase, then refresh." : (res.error && res.error.message) || "Could not load.")}</p></div></div>`;
      return;
    }
    s = res.data[0];
    s.days = (s.days || []).map(Number); s.skip = s.skip || [];
    const dir = await supabaseClient.rpc("people_directory", { p_workspace: WS });
    people = (dir.data || []).filter((p) => !/archived|terminated|left|inactive/i.test(p.employment_status || "")).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    render(box);
    box.addEventListener("click", (e) => { if (e.target.id === "crSave") save(); });
  }

  if (!window.__CR_TEST__) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  }
})();
