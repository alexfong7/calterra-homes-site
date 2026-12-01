/* Calterra Homes: privacy-safe engagement events for Google Tag Manager (GTM-PZDXXVMT).
   This file only pushes events to the dataLayer; Tag Manager decides what to send to Analytics.
   No names, emails, phone numbers, addresses or messages are ever included.
   - generate_lead      one per successful contact form submission (thank-you page, flagged at submit;
                        refreshes and direct visits to /thanks do not count)
   - view_floor_plan    visitor opens a plan's full-size floor plan (once per page view)
   - lot_check_complete visitor answers the lot checker's project type, location and 6+ questions (once per page view)
   Phone and email clicks are tracked in Tag Manager itself (tel: and mailto: links). */
(function () {
  var dl = (window.dataLayer = window.dataLayer || []);
  function push(o) { try { dl.push(o); } catch (e) {} }
  var path = location.pathname.replace(/\.html$/, "").replace(/\/+$/, "") || "/";
  var KEY = "calterraLeadPending", MAX_AGE = 30 * 60 * 1000;

  // Contact form: remember that a real submission is on its way to the thank-you page.
  var form = document.getElementById("intake");
  if (form) {
    form.addEventListener("submit", function () {
      try {
        var t = form.querySelector('input[name="project_type"]:checked');
        var p = form.querySelector("#plan");
        sessionStorage.setItem(KEY, JSON.stringify({
          ts: Date.now(),
          id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
          project_type: t ? t.value : "",
          plan: p && p.value ? p.options[p.selectedIndex].text : ""
        }));
      } catch (e) {}
    });
  }

  // Thank-you page: count the lead once, then clear the flag.
  if (path === "/thanks") {
    try {
      var raw = sessionStorage.getItem(KEY);
      if (raw) {
        sessionStorage.removeItem(KEY);
        var d = JSON.parse(raw);
        if (d && Date.now() - d.ts < MAX_AGE) {
          push({ event: "generate_lead", lead_id: d.id, form_name: "contact",
                 project_type: d.project_type || "(not set)", plan_name: d.plan || "(none)" });
        }
      }
    } catch (e) {}
  }

  // Plan pages: full-size floor plan opened.
  var fp = document.getElementById("fp-open");
  if (fp) {
    var sentPlan = false;
    fp.addEventListener("click", function () {
      if (sentPlan) return; sentPlan = true;
      var h1 = document.querySelector("h1");
      push({ event: "view_floor_plan", plan_name: h1 ? h1.textContent.trim() : path, plan_slug: path.slice(1) });
    });
  }

  // Lot checker: completed evaluation.
  var lc = document.getElementById("lotcheck");
  if (lc) {
    var sentLot = false;
    lc.addEventListener("change", function () {
      if (sentLot) return;
      var b = lc.querySelector('input[name="build"]:checked'), w = document.getElementById("where");
      var answered = [].filter.call(lc.querySelectorAll(".q"), function (q) {
        var s = q.querySelector("select"); return s ? !!s.value : !!q.querySelector("input:checked");
      }).length;
      if (b && w && w.value && answered >= 6) {
        sentLot = true;
        push({ event: "lot_check_complete", lot_project_type: b.value, lot_area: w.value, questions_answered: answered });
      }
    });
  }
})();
