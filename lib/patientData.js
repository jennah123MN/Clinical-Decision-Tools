/**
 * CardioCalc Pro — FHIR query extension layer
 *
 * Purely additive companion to the existing fetchAllFhirData() chain in
 * index.html. Runs AFTER the main FHIR fetch completes and adds queries
 * the original chain does not run:
 *
 *   - Goal           → active BP / LDL targets
 *   - Appointment    → today's visit type
 *   - Specific LOINC "ever-drawn" probes (Lp(a), hsCRP, ARR, renin,
 *                     metanephrines, baseline ALT, baseline CK,
 *                     eGFR CKD-EPI 2021 race-free)
 *   - BP history (last 90 days, up to 50 readings) for 14d/7d averages
 *   - Lab snapshot (last 200 results) for the Lab Gap engine's
 *     LOINC-keyed labHistory map
 *   - Active conditions for the new #asthma populator
 *
 * Results cached on `window.cardioCalcContext`. Failures are non-fatal —
 * the existing manual-entry workflow stays fully functional even if every
 * query 403s.
 *
 * Author: Dr. Fardows Salim, MD
 * Spec: CardioCalc Pro v2.0 — Section 3C (Path 1, browser-side SMART)
 */

(function() {
  'use strict';

  /* ─── helpers ─── */
  function extractFirst(bundle) {
    if (!bundle || !bundle.entry || bundle.entry.length === 0) return null;
    var r = bundle.entry[0].resource;
    if (!r) return null;
    var dateStr = r.effectiveDateTime
      || (r.effectivePeriod && r.effectivePeriod.start)
      || r.issued || null;
    var abnormal = false;
    if (r.interpretation && r.interpretation.length) {
      try {
        abnormal = /\b(A|H|L|HH|LL|AA)\b/.test(JSON.stringify(r.interpretation));
      } catch (e) { /* ignore */ }
    }
    return {
      value:    r.valueQuantity ? r.valueQuantity.value : null,
      unit:     r.valueQuantity ? r.valueQuantity.unit  : null,
      date:     dateStr,
      daysAgo:  dateStr ? Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000) : null,
      abnormal: abnormal,
      _raw: r,
    };
  }

  function safeFetch(promise, label, fallback) {
    return promise.then(function(result) { return result; })
      .catch(function(err) {
        var msg = (err && err.message) || String(err);
        console.warn('[CardioCalc] ' + label + ' failed:', msg);
        return fallback;
      });
  }

  function todayIso() {
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function inferVisitType(appointment) {
    if (!appointment) return null;
    var hay = '';
    try {
      hay += (appointment.appointmentType && appointment.appointmentType.text) || '';
      hay += ' ' + (appointment.serviceType && appointment.serviceType.map(function(s) {
        return (s.text || '') + ' ' + ((s.coding || []).map(function(c){return c.display||'';}).join(' '));
      }).join(' '));
      hay += ' ' + (appointment.description || '');
      hay += ' ' + (appointment.comment || '');
      hay += ' ' + (appointment.reasonCode && appointment.reasonCode.map(function(r) {
        return (r.text || '') + ' ' + ((r.coding || []).map(function(c){return c.display||'';}).join(' '));
      }).join(' '));
    } catch (e) {
      try { hay = JSON.stringify(appointment); } catch (e2) { hay = ''; }
    }
    var s = hay.toLowerCase();
    if (/follow.?up|f\/u|return\b|established|fu\s|recheck/.test(s)) return 'followup';
    if (/new patient|np\b|initial|consult/.test(s)) return 'initial';
    return null;
  }

  function parseGoals(goals) {
    var out = { bpSystolic: null, bpDiastolic: null, ldl: null };
    if (!goals || !goals.length) return out;
    goals.forEach(function(g) {
      try {
        var desc = ((g.description && g.description.text) || '').toLowerCase();
        var targets = g.target || [];
        targets.forEach(function(t) {
          var measureCode = (t.measure && t.measure.coding && t.measure.coding[0] && t.measure.coding[0].code) || '';
          var detail = t.detailQuantity || t.detailRange || null;
          if (measureCode === '8480-6' && detail && detail.value != null && out.bpSystolic == null) {
            out.bpSystolic = detail.value;
          } else if (measureCode === '8462-4' && detail && detail.value != null && out.bpDiastolic == null) {
            out.bpDiastolic = detail.value;
          } else if ((measureCode === '13457-7' || measureCode === '10835-7') &&
                     detail && detail.value != null && out.ldl == null) {
            out.ldl = detail.value;
          }
        });
        if (out.bpSystolic == null && /\b(\d{2,3})\s*\/\s*(\d{2,3})\b/.test(desc)) {
          var m = desc.match(/\b(\d{2,3})\s*\/\s*(\d{2,3})\b/);
          out.bpSystolic = parseInt(m[1], 10);
          out.bpDiastolic = parseInt(m[2], 10);
        }
        if (out.ldl == null && /ldl/.test(desc)) {
          var ldlMatch = desc.match(/<\s*(\d{2,3})/);
          if (ldlMatch) out.ldl = parseInt(ldlMatch[1], 10);
        }
      } catch (e) { /* ignore */ }
    });
    return out;
  }

  /* ─── MAIN: fetch CardioCalc Pro extension data ─── */
  window.fetchCardioCalcExtensions = function(client) {
    if (!client || !client.patient || !client.patient.id) {
      console.log('[CardioCalc] No patient context — skipping extension fetch');
      return Promise.resolve(null);
    }
    var patientId = client.patient.id;
    var iso = todayIso();

    var queries = [
      // [0] Goals
      safeFetch(client.request('Goal?patient=' + patientId + '&lifecycle-status=active&_count=20'),
                'Goals', { entry: [] }),
      // [1] Appointment today
      safeFetch(client.request('Appointment?patient=' + patientId + '&date=ge' + iso + '&date=le' + iso),
                'Appointment', { entry: [] }),
      // [2] Lp(a) ever-drawn
      safeFetch(client.request('Observation?patient=' + patientId + '&code=55440-2&_sort=-date&_count=1'),
                'Lpa', { entry: [] }),
      // [3] hsCRP ever-drawn
      safeFetch(client.request('Observation?patient=' + patientId + '&code=30522-7&_sort=-date&_count=1'),
                'hsCRP', { entry: [] }),
      // [4] Aldosterone ever-drawn
      safeFetch(client.request('Observation?patient=' + patientId + '&code=2915-9&_sort=-date&_count=1'),
                'Aldosterone', { entry: [] }),
      // [5] Renin ever-drawn (activity 14627-4 OR mass 2914-2)
      safeFetch(client.request('Observation?patient=' + patientId + '&code=14627-4,2914-2&_sort=-date&_count=1'),
                'Renin', { entry: [] }),
      // [6] Metanephrines ever-drawn
      safeFetch(client.request('Observation?patient=' + patientId + '&code=3103-9&_sort=-date&_count=1'),
                'Metanephrines', { entry: [] }),
      // [7] Baseline ALT ever-drawn
      safeFetch(client.request('Observation?patient=' + patientId + '&code=1742-6&_sort=-date&_count=1'),
                'BaselineLFT', { entry: [] }),
      // [8] Baseline CK ever-drawn
      safeFetch(client.request('Observation?patient=' + patientId + '&code=2157-6&_sort=-date&_count=1'),
                'BaselineCK', { entry: [] }),
      // [9] eGFR CKD-EPI 2021 race-free
      safeFetch(client.request('Observation?patient=' + patientId + '&code=98979-8&_sort=-date&_count=1'),
                'eGFR2021', { entry: [] }),
      // [10] Active conditions for asthma populator (existing populateConditions
      //      handles COPD/DM/CKD/HF/CAD/etc. but not the new #asthma field)
      safeFetch(client.request('Condition?patient=' + patientId + '&clinical-status=active&_count=100'),
                'AsthmaConditions', { entry: [] }),
      // [11] BP history — last 90 days, up to 50 readings (for 14d/7d averages)
      safeFetch(client.request('Observation?patient=' + patientId +
                  '&category=vital-signs&code=55284-4,85354-9&_sort=-date&_count=50'),
                'BPHistory', { entry: [] }),
      // [12] Lab snapshot — for Lab Gap engine's LOINC-keyed labHistory map
      safeFetch(client.request('Observation?patient=' + patientId +
                  '&category=laboratory&_sort=-date&_count=200'),
                'LabSnapshot', { entry: [] }),
    ];

    return Promise.all(queries).then(function(results) {
      var goals = (results[0].entry || []).map(function(e) { return e.resource; });
      var appointments = (results[1].entry || []).map(function(e) { return e.resource; });
      var asthmaConditions = (results[10].entry || []).map(function(e) { return e.resource; });
      var bpHistory = (results[11].entry || []).map(function(e) { return e.resource; });
      var labSnapshot = (results[12].entry || []).map(function(e) { return e.resource; });

      // ── LOINC-keyed labHistory map (newest result per code) ──
      var labHistory = {};
      labSnapshot.forEach(function(obs) {
        if (!obs || !obs.code || !obs.code.coding) return;
        var dt = obs.effectiveDateTime
          || (obs.effectivePeriod && obs.effectivePeriod.start)
          || obs.issued;
        if (!dt) return;
        var v = obs.valueQuantity ? obs.valueQuantity.value : null;
        var u = obs.valueQuantity ? obs.valueQuantity.unit  : null;
        var abnormal = false;
        if (obs.interpretation && obs.interpretation.length) {
          try {
            abnormal = /\b(A|H|L|HH|LL|AA)\b/.test(JSON.stringify(obs.interpretation));
          } catch (e) { /* ignore */ }
        }
        obs.code.coding.forEach(function(coding) {
          var sys = (coding.system || '').toLowerCase();
          if (!/loinc/.test(sys)) return;
          var code = coding.code;
          if (!code) return;
          if (!labHistory[code]) {
            labHistory[code] = { value: v, unit: u, date: dt, abnormal: abnormal };
          }
        });
      });

      // ── BP averages (14d, 7d, last office) ──
      var bpStats = (function() {
        var now = Date.now();
        var d14 = now - 14 * 86400000;
        var d7  = now - 7  * 86400000;
        var sbp14 = [], dbp14 = [], sbp7 = [], dbp7 = [];
        var lastOffice = null;
        bpHistory.forEach(function(obs) {
          if (!obs) return;
          var dt = obs.effectiveDateTime
            || (obs.effectivePeriod && obs.effectivePeriod.start)
            || obs.issued;
          if (!dt) return;
          var t = new Date(dt).getTime();
          if (!isFinite(t)) return;
          var sys = null, dia = null;
          if (obs.component && obs.component.length) {
            obs.component.forEach(function(c) {
              var code = c.code && c.code.coding && c.code.coding[0] && c.code.coding[0].code;
              if (code === '8480-6' && c.valueQuantity) sys = c.valueQuantity.value;
              if (code === '8462-4' && c.valueQuantity) dia = c.valueQuantity.value;
            });
          }
          if (sys == null || dia == null) return;
          if (lastOffice == null) lastOffice = { sbp: sys, dbp: dia, date: dt };
          if (t >= d14) { sbp14.push(sys); dbp14.push(dia); }
          if (t >= d7)  { sbp7.push(sys);  dbp7.push(dia);  }
        });
        var avg = function(arr) {
          if (!arr.length) return null;
          var s = 0; for (var i = 0; i < arr.length; i++) s += arr[i];
          return Math.round(s / arr.length);
        };
        return {
          avg14: { sbp: avg(sbp14), dbp: avg(dbp14), n: sbp14.length },
          avg7:  { sbp: avg(sbp7),  dbp: avg(dbp7),  n: sbp7.length  },
          lastOffice: lastOffice,
          totalReadings: bpHistory.length,
        };
      })();

      var ctx = {
        goals:        goals,
        appointment:  appointments[0] || null,
        appointments: appointments,
        targets:      parseGoals(goals),
        bpStats:      bpStats,
        labHistory:   labHistory,
        labSnapshot:  labSnapshot,
        everDrawn: {
          lpa:           (results[2].entry || []).length > 0,
          hsCRP:         (results[3].entry || []).length > 0,
          aldosterone:   (results[4].entry || []).length > 0,
          renin:         (results[5].entry || []).length > 0,
          metanephrines: (results[6].entry || []).length > 0,
          baselineLFT:   (results[7].entry || []).length > 0,
          baselineCK:    (results[8].entry || []).length > 0,
          egfr2021:      (results[9].entry || []).length > 0,
        },
        lastResults: {
          lpa:           extractFirst(results[2]),
          hsCRP:         extractFirst(results[3]),
          aldosterone:   extractFirst(results[4]),
          renin:         extractFirst(results[5]),
          metanephrines: extractFirst(results[6]),
          baselineLFT:   extractFirst(results[7]),
          baselineCK:    extractFirst(results[8]),
          egfr2021:      extractFirst(results[9]),
        },
        fetchedAt: new Date().toISOString(),
      };

      window.cardioCalcContext = ctx;
      console.log('[CardioCalc] Extensions loaded — goals:' + ctx.goals.length +
                  ' appt:' + (ctx.appointment ? 'yes' : 'no') +
                  ' bp14d:' + bpStats.avg14.n +
                  ' labs:' + Object.keys(labHistory).length +
                  ' lpaEver:' + ctx.everDrawn.lpa);

      // ── Asthma populator (separate from existing populateConditions) ──
      try {
        var asthmaEl = document.getElementById('asthma');
        if (asthmaEl && (asthmaEl.value === 'N' || asthmaEl.value === '' || !asthmaEl.value)) {
          var hasAsthma = asthmaConditions.some(function(c) {
            if (!c || !c.code || !c.code.coding) return false;
            return c.code.coding.some(function(coding) {
              var sys = (coding.system || '').toLowerCase();
              var code = coding.code || '';
              if (/icd-10/.test(sys) && /^J45/i.test(code)) return true;
              if (/snomed/.test(sys)) {
                if (/^(195967001|304527002|195977004|266361008|31387002|389145006|405944004|55570000)$/.test(code)) {
                  return true;
                }
              }
              return false;
            });
          });
          if (hasAsthma) {
            asthmaEl.value = 'Y';
            asthmaEl.dataset.autofilled = '1';
            try { asthmaEl.dispatchEvent(new Event('change', { bubbles: true })); }
            catch (e) { /* ignore */ }
            console.log('[CardioCalc] Asthma auto-filled from problem list');
          }
        }
      } catch (asthmaErr) {
        console.warn('[CardioCalc] asthma populator threw:', asthmaErr && asthmaErr.message);
      }

      // ── Visit-type auto-flip from Appointment ──
      try {
        var visitTypeEl = document.getElementById('visit_type');
        if (visitTypeEl && (visitTypeEl.value === 'initial' || visitTypeEl.value === '')) {
          var inferred = inferVisitType(ctx.appointment);
          if (inferred === 'followup') {
            if (typeof window.setVisitType === 'function') {
              window.setVisitType('followup', null);
            } else {
              visitTypeEl.value = 'followup';
              try { visitTypeEl.dispatchEvent(new Event('change', { bubbles: true })); }
              catch (e) { /* ignore */ }
            }
            console.log('[CardioCalc] Visit type auto-set to follow-up');
          }
        }
      } catch (vErr) {
        console.warn('[CardioCalc] Visit-type inference threw:', vErr && vErr.message);
      }

      // ── Trigger downstream renderers ──
      if (typeof window.renderPreVisitBrief === 'function') {
        try { window.renderPreVisitBrief(); }
        catch (e) { console.warn('[CardioCalc] renderPreVisitBrief threw:', e && e.message); }
      }
      if (typeof window.renderLabGaps === 'function') {
        try { window.renderLabGaps(); }
        catch (e) { console.warn('[CardioCalc] renderLabGaps threw:', e && e.message); }
      }

      return ctx;
    }).catch(function(err) {
      console.warn('[CardioCalc] Extension fetch failed (non-fatal):', err && err.message);
      window.cardioCalcContext = null;
      return null;
    });
  };

  /* ─── Launch-mode detection ─── */
  window.detectCardioCalcLaunchMode = function(client) {
    var mode = 'standalone';
    try {
      if (client && client.patient && client.patient.id) {
        if (client.encounter && client.encounter.id) mode = 'encounter';
        else mode = 'previsit';
      }
    } catch (e) { mode = 'standalone'; }
    window.cardioCalcLaunchMode = mode;
    try { sessionStorage.setItem('cardioCalc_launchMode', mode); } catch (e) { /* ignore */ }
    console.log('[CardioCalc] Launch mode: ' + mode);
    return mode;
  };

  /* ─── Stale-data badge helper (>12 mo) ─── */
  window.cardioCalcStaleBadge = function(fieldId, dateStr) {
    try {
      var el = document.getElementById(fieldId);
      if (!el || !dateStr) return;
      var daysAgo = (typeof dateStr === 'number')
        ? dateStr
        : Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000);
      if (!isFinite(daysAgo) || daysAgo < 0) return;
      var badgeId = fieldId + '__staleBadge';
      var prior = document.getElementById(badgeId);
      if (prior && prior.parentNode) prior.parentNode.removeChild(prior);
      if (daysAgo < 365) return;
      var months = Math.round(daysAgo / 30);
      var label = months >= 24 ? '~' + Math.round(months/12) + ' yr old' : months + ' mo old';
      var s = document.createElement('span');
      s.id = badgeId;
      s.className = 'cardioCalc-stale';
      s.style.cssText = 'margin-left:6px;font-size:10px;color:#B45309;font-weight:600;' +
        'padding:1px 5px;background:#FEF3C7;border:1px solid #F59E0B;border-radius:3px;';
      s.textContent = label;
      s.title = 'Last drawn ' + daysAgo + ' days ago. Verify currency before using.';
      if (el.parentNode) el.parentNode.appendChild(s);
    } catch (e) {
      console.warn('[CardioCalc] cardioCalcStaleBadge threw:', e && e.message);
    }
  };


  /* ─────────────────────────────────────────────────────────────────────
   * DOMContentLoaded bootstrap — render A&P + MyChart + Lab Gap panels
   * even when no SMART launch occurs (standalone manual-entry mode).
   * Pre-Visit Brief is omitted: its renderer hides itself unless
   * launchMode === 'previsit'.
   * ───────────────────────────────────────────────────────────────────── */
  function bootstrapStandaloneRenderers() {
    try { if (typeof window.renderAPSection === 'function') window.renderAPSection(); }
    catch (e) { console.warn('[CardioCalc] renderAPSection bootstrap threw:', e && e.message); }
    try { if (typeof window.renderMyChartSection === 'function') window.renderMyChartSection(); }
    catch (e) { console.warn('[CardioCalc] renderMyChartSection bootstrap threw:', e && e.message); }
    // Lab Gap renderer is safe to call without FHIR data (uses form-only patient state)
    try { if (typeof window.renderLabGaps === 'function') window.renderLabGaps(); }
    catch (e) { console.warn('[CardioCalc] renderLabGaps bootstrap threw:', e && e.message); }
    // Pre-Visit Brief renderer auto-hides in standalone mode
    try { if (typeof window.renderPreVisitBrief === 'function') window.renderPreVisitBrief(); }
    catch (e) { console.warn('[CardioCalc] renderPreVisitBrief bootstrap threw:', e && e.message); }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapStandaloneRenderers);
  } else {
    // DOM already ready — defer one tick so the other lib/*.js IIFEs finish
    setTimeout(bootstrapStandaloneRenderers, 0);
  }

})();
