/**
 * CardioCalc Pro — Pre-Visit Brief renderer
 *
 * Renders the collapsible Pre-Visit Brief panel at the top of the page.
 * Visible only when launchMode === 'previsit' (patient context, no active
 * encounter). Hidden in 'encounter' and 'standalone' modes.
 *
 * Dependencies (graceful — degrades cleanly if missing):
 *   - window.cardioCalcContext  (set by lib/patientData.js)
 *   - window.cardioCalcLaunchMode
 *   - window.evaluateLabGaps   (from lib/labRules.js — Phase 5)
 *
 * The renderer is idempotent — calling it twice produces the same output.
 *
 * Author: Dr. Fardows Salim, MD
 * Spec: CardioCalc Pro v2.0 — Section 4
 */

(function() {
  'use strict';

  /* ─────────────────────────────────────────────────────────────────────
   * Helpers
   * ───────────────────────────────────────────────────────────────────── */

  function $(id) { return document.getElementById(id); }
  function val(id) { var el = $(id); return el ? el.value : ''; }
  function num(id) {
    var v = parseFloat(val(id));
    return isFinite(v) ? v : null;
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function fmtDate(iso) {
    if (!iso) return '—';
    try {
      var d = new Date(iso);
      if (!isFinite(d.getTime())) return '—';
      var y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate();
      return m + '/' + day + '/' + y;
    } catch (e) { return '—'; }
  }
  function daysAgo(iso) {
    if (!iso) return null;
    var t = new Date(iso).getTime();
    if (!isFinite(t)) return null;
    return Math.floor((Date.now() - t) / 86400000);
  }
  function todayStr() {
    var d = new Date();
    return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  }

  /* ─────────────────────────────────────────────────────────────────────
   * BP staging — mirrors the AHA/ACC 2025 thresholds the existing app uses.
   * Returns 'Normal' | 'Elevated' | 'Stage 1' | 'Stage 2' | 'Crisis' or '—'.
   * ───────────────────────────────────────────────────────────────────── */
  function stageBP(sbp, dbp) {
    if (sbp == null && dbp == null) return '—';
    var s = sbp || 0, d = dbp || 0;
    if (s >= 180 || d >= 120) return 'Crisis';
    if (s >= 140 || d >= 90)  return 'Stage 2';
    if (s >= 130 || d >= 80)  return 'Stage 1';
    if (s >= 120 && d < 80)   return 'Elevated';
    return 'Normal';
  }

  /* ─────────────────────────────────────────────────────────────────────
   * BP control vs goal. Goal can come from FHIR Goal resource (cardioCalcContext.targets)
   * or default to <130/80 per AHA/ACC 2025.
   * ───────────────────────────────────────────────────────────────────── */
  function bpControlStatus(sbp, dbp) {
    var ctx = window.cardioCalcContext || {};
    var goalSbp = (ctx.targets && ctx.targets.bpSystolic)  || 130;
    var goalDbp = (ctx.targets && ctx.targets.bpDiastolic) || 80;
    if (sbp == null || dbp == null) return { label: '—', controlled: null, goalSbp: goalSbp, goalDbp: goalDbp };
    var controlled = sbp < goalSbp && dbp < goalDbp;
    return {
      label: controlled ? 'CONTROLLED' : 'UNCONTROLLED — ' + stageBP(sbp, dbp),
      controlled: controlled,
      goalSbp: goalSbp, goalDbp: goalDbp,
    };
  }

  /* ─────────────────────────────────────────────────────────────────────
   * Compile current antihypertensive regimen from existing form fields.
   * Mirrors the on_* checkbox naming convention used by the live app.
   * Returns an array of { className, drug, dose } objects.
   * ───────────────────────────────────────────────────────────────────── */
  function currentHTNRegimen() {
    var classes = [
      { id: 'on_acei',    label: 'ACEi',         drugId: 'drug_raas',   doseId: 'dose_raas'   },
      { id: 'on_arb',     label: 'ARB',          drugId: 'drug_raas',   doseId: 'dose_raas'   },
      { id: 'on_ccb',     label: 'CCB-DHP',      drugId: 'drug_ccb',    doseId: 'dose_ccb'    },
      { id: 'on_ccb_nd',  label: 'CCB-nonDHP',   drugId: 'drug_ccb_nd', doseId: 'dose_ccb_nd' },
      { id: 'on_thiaz',   label: 'Thiazide',     drugId: 'drug_thiaz',  doseId: 'dose_thiaz'  },
      { id: 'on_loop',    label: 'Loop',         drugId: 'drug_loop',   doseId: 'dose_loop'   },
      { id: 'on_aldo',    label: 'MRA',          drugId: 'drug_mra',    doseId: 'dose_mra'    },
      { id: 'on_bb',      label: 'Beta-blocker', drugId: 'drug_bb',     doseId: 'dose_bb'     },
      { id: 'on_alpha',   label: 'Alpha-blocker',drugId: 'drug_alpha',  doseId: 'dose_alpha'  },
      { id: 'on_centr',   label: 'Central',      drugId: 'drug_centr',  doseId: 'dose_centr'  },
      { id: 'on_hydral',  label: 'Hydralazine',  drugId: 'drug_hydral', doseId: 'dose_hydral' },
      { id: 'on_minox',   label: 'Minoxidil',    drugId: 'drug_minox',  doseId: 'dose_minox'  },
      { id: 'on_sglt2',   label: 'SGLT2i',       drugId: 'drug_sglt2',  doseId: 'dose_sglt2'  },
    ];
    var out = [];
    classes.forEach(function(c) {
      var cb = $(c.id);
      if (cb && cb.checked) {
        var drug = val(c.drugId);
        var dose = val(c.doseId);
        out.push({ className: c.label, drug: drug || c.label, dose: dose || '' });
      }
    });
    return out;
  }

  /* ─────────────────────────────────────────────────────────────────────
   * Lipid summary — pulls from the form fields the existing populator
   * populates. Falls back to HTN-tab fields if Lipid-tab fields empty.
   * ───────────────────────────────────────────────────────────────────── */
  function lipidSummary() {
    var ldl   = num('lp_ldl');
    var hdl   = num('lp_hdl')   != null ? num('lp_hdl')   : num('hdl');
    var tc    = num('lp_tc')    != null ? num('lp_tc')    : num('tchol');
    var tg    = num('lp_trig');
    var nonHdl = (tc != null && hdl != null) ? (tc - hdl) : null;
    var apoB  = num('lp_apob');
    var lpa   = num('lp_lpa');
    var hsCRP = num('lp_hscrp');
    // Risk: HTN-tab field is htn_prevent_input; lipid-tab field is lp_pce.
    // Both currently receive the PREVENT 10-yr Total CVD value (see audit).
    // The label in the brief is intentionally Total-CVD until the
    // PREVENT-ASCVD branch lands (Phase 6+).
    var riskTotalCVD = num('htn_prevent_input') != null ? num('htn_prevent_input') : num('lp_pce');
    return {
      ldl: ldl, hdl: hdl, tc: tc, tg: tg, nonHdl: nonHdl,
      apoB: apoB, lpa: lpa, hsCRP: hsCRP,
      riskTotalCVD: riskTotalCVD,
    };
  }

  /* ─────────────────────────────────────────────────────────────────────
   * Statin assessment — drug + dose + intensity classification.
   * The existing app's calcStatinIntensity() exists but is IIFE-scoped, so
   * we re-implement a minimal classifier here.
   * ───────────────────────────────────────────────────────────────────── */
  function statinAssessment() {
    // Lipid-tab statin first, fall back to HTN-tab statin status
    var statinDrug = val('lp_statin_drug');
    var statinDose = parseFloat(val('lp_statin_dose')) || null;
    if (!statinDrug) {
      var legacyStatin = val('statin');
      if (legacyStatin === 'Y') return { drug: 'Unspecified statin', dose: null, intensity: 'Unknown' };
      return { drug: null, dose: null, intensity: 'Not on statin' };
    }
    // High-intensity thresholds per 2018/2026 ACC/AHA
    var hi = {
      atorvastatin: 40, rosuvastatin: 20,
    };
    var mod = {
      atorvastatin: 10, rosuvastatin: 5,
      simvastatin: 20, pravastatin: 40, lovastatin: 40,
      fluvastatin: 80, pitavastatin: 1,
    };
    var d = (statinDrug || '').toLowerCase();
    var intensity = 'Low';
    if (statinDose) {
      if (hi[d] && statinDose >= hi[d]) intensity = 'High';
      else if (mod[d] && statinDose >= mod[d]) intensity = 'Moderate';
      else intensity = 'Low';
    } else {
      intensity = 'Unspecified dose';
    }
    return { drug: statinDrug, dose: statinDose, intensity: intensity };
  }

  /* ─────────────────────────────────────────────────────────────────────
   * Lab gaps preview — pulls top 5 from the Lab Gap engine if loaded.
   * Returns [] if engine not yet loaded (Phase 5).
   * ───────────────────────────────────────────────────────────────────── */
  function topLabGaps(maxCount) {
    if (typeof window.evaluateLabGaps !== 'function') return [];
    try {
      var gaps = window.evaluateLabGaps() || [];
      return gaps.slice(0, maxCount || 5);
    } catch (e) {
      console.warn('[CardioCalc] evaluateLabGaps threw:', e && e.message);
      return [];
    }
  }

  /* ─────────────────────────────────────────────────────────────────────
   * Today's agenda paragraph — narrative summary of highest-priority
   * actions for this visit. Generated from current form state + ctx.
   * ───────────────────────────────────────────────────────────────────── */
  function buildAgenda(bp, lip, regimen, gaps) {
    var bullets = [];
    if (bp.controlled === false) {
      bullets.push('BP is uncontrolled (' + bp.sbp + '/' + bp.dbp + ', goal <' +
        bp.goalSbp + '/' + bp.goalDbp + ') — discuss titration and adherence.');
    } else if (bp.controlled === true) {
      bullets.push('BP at goal — confirm home readings and continue current regimen.');
    }
    if (lip.ldl != null && lip.ldlGoal != null && lip.ldl > lip.ldlGoal) {
      bullets.push('LDL ' + lip.ldl + ' mg/dL is ' + (lip.ldl - lip.ldlGoal) +
        ' above goal of <' + lip.ldlGoal + ' — intensify lipid therapy.');
    }
    if (gaps && gaps.length) {
      var priorityCount = gaps.filter(function(g){return g.priority === 'priority';}).length;
      if (priorityCount > 0) {
        bullets.push(priorityCount + ' priority lab(s) overdue — order before titrating therapy.');
      } else {
        bullets.push(gaps.length + ' routine lab(s) due — see Lab Recommendations below.');
      }
    }
    if (!bullets.length) {
      return 'No active CV concerns flagged from chart data. Confirm history, lifestyle, ' +
             'and labs during visit.';
    }
    return bullets.join(' ');
  }

  /* ─────────────────────────────────────────────────────────────────────
   * MAIN render
   * ───────────────────────────────────────────────────────────────────── */
  window.renderPreVisitBrief = function() {
    var container = document.getElementById('cardioCalcPreVisitBrief');
    if (!container) {
      console.warn('[CardioCalc] Pre-Visit Brief container missing');
      return;
    }
    var mode = window.cardioCalcLaunchMode ||
               (sessionStorage.getItem('cardioCalc_launchMode') || 'standalone');
    if (mode !== 'previsit') {
      container.style.display = 'none';
      return;
    }

    var ctx = window.cardioCalcContext || {};
    var bpStats = ctx.bpStats || { avg14: { sbp: null, dbp: null, n: 0 }, avg7: { sbp: null, dbp: null, n: 0 }, lastOffice: null };
    var avg14 = bpStats.avg14;
    var avg7  = bpStats.avg7;
    var lastBP = bpStats.lastOffice;

    // Use 14-day avg as the canonical "current BP" for the brief
    var control = bpControlStatus(avg14.sbp, avg14.dbp);
    control.sbp = avg14.sbp; control.dbp = avg14.dbp;

    var regimen = currentHTNRegimen();
    var lip = lipidSummary();
    // LDL goal — risk-tier-based (matches existing engine when possible)
    var ldlGoal = (function() {
      // Look at existing form's risk tier dropdown for canonical answer
      var tier = val('lp_tier') || val('prevent') || '';
      if (/very.?high|vhr/.test(tier))     return 55;
      if (/high|hi/.test(tier))            return 70;
      if (/intermediate/.test(tier))       return 100;
      if (/borderline/.test(tier))         return 130;
      return 100;
    })();
    lip.ldlGoal = ldlGoal;

    var gaps = topLabGaps(5);
    var agenda = buildAgenda(control, lip, regimen, gaps);

    // Build markup
    var regimenHtml = regimen.length
      ? regimen.map(function(r) {
          return esc(r.drug) + (r.dose ? ' ' + esc(r.dose) : '');
        }).join(' + ')
      : '<em class="cc-muted">No antihypertensives currently selected</em>';

    var lastBpHtml = lastBP
      ? esc(lastBP.sbp) + '/' + esc(lastBP.dbp) + ' (' + fmtDate(lastBP.date) + ')'
      : '<em class="cc-muted">No prior office reading</em>';

    var lipidHtml = (lip.ldl != null
      ? 'LDL-C: <strong>' + lip.ldl + '</strong> mg/dL ' +
        (lip.ldl > ldlGoal
          ? '<span class="cc-warn">(' + (lip.ldl - ldlGoal) + ' above goal)</span>'
          : '<span class="cc-ok">(at goal)</span>')
      : 'LDL-C: <em class="cc-muted">not on file</em>');

    var labsLine = ['HDL ' + (lip.hdl != null ? lip.hdl : '—'),
                    'TG ' + (lip.tg != null ? lip.tg : '—'),
                    'Non-HDL ' + (lip.nonHdl != null ? Math.round(lip.nonHdl) : '—')]
                   .map(esc).join(' | ');

    var statin = statinAssessment();
    var statinHtml = statin.drug
      ? esc(statin.drug) + (statin.dose ? ' ' + statin.dose + 'mg' : '') +
        ' <span class="cc-muted">(' + esc(statin.intensity) + ' intensity)</span>'
      : '<em class="cc-muted">Not on statin</em>';

    var gapsHtml;
    if (gaps.length === 0) {
      gapsHtml = (typeof window.evaluateLabGaps === 'function')
        ? '<div class="cc-ok">No lab gaps detected.</div>'
        : '<div class="cc-muted">Lab Gap engine loading…</div>';
    } else {
      gapsHtml = gaps.map(function(g) {
        var priorityCls = 'cc-pri-' + (g.priority || 'routine');
        var status = g.neverDrawn
          ? '<span class="cc-warn">Never drawn</span>'
          : '<span class="cc-warn">' + (g.daysSince != null ? g.daysSince + 'd ago' : 'Overdue') + '</span>';
        return '<div class="cc-gap"><span class="cc-prio ' + priorityCls + '">' +
               (g.priority || 'routine').toUpperCase() + '</span> ' +
               '<span class="cc-gap-name">' + esc(g.name) + '</span> ' +
               status + '</div>';
      }).join('');
    }

    container.innerHTML =
      '<div class="cc-brief-card">' +
        '<div class="cc-brief-head">' +
          '<div>' +
            '<div class="cc-brief-title">CARDIO PRE-VISIT BRIEF</div>' +
            '<div class="cc-brief-date">' + esc(todayStr()) + '</div>' +
          '</div>' +
          '<div class="cc-brief-actions">' +
            '<button type="button" class="cc-btn-print" onclick="window.print()">Print</button>' +
            '<button type="button" class="cc-btn-toggle" id="cc-brief-collapse">Collapse Brief</button>' +
          '</div>' +
        '</div>' +
        '<div class="cc-brief-body" id="cc-brief-body">' +
          '<div class="cc-section">' +
            '<div class="cc-sec-hdr">BLOOD PRESSURE</div>' +
            '<div>14-day average: <strong>' + (avg14.sbp || '—') + '/' + (avg14.dbp || '—') + '</strong> mmHg ' +
              '<span class="cc-meta">(n=' + avg14.n + ')</span> ' +
              '<span class="cc-pill cc-pill-' + (control.controlled ? 'ok' : 'warn') + '">' +
              esc(control.label) + '</span></div>' +
            '<div>7-day average: <strong>' + (avg7.sbp || '—') + '/' + (avg7.dbp || '—') + '</strong> mmHg ' +
              '<span class="cc-meta">(n=' + avg7.n + ')</span></div>' +
            '<div>Last office: ' + lastBpHtml + '</div>' +
            '<div class="cc-row"><span class="cc-label">Current regimen:</span> ' + regimenHtml + '</div>' +
          '</div>' +
          '<div class="cc-section">' +
            '<div class="cc-sec-hdr">LIPIDS</div>' +
            '<div>' + lipidHtml + '</div>' +
            '<div>' + labsLine + ' mg/dL</div>' +
            '<div>PREVENT 10-yr Total CVD risk: <strong>' +
              (lip.riskTotalCVD != null ? lip.riskTotalCVD : '—') + '%</strong> ' +
              '<span class="cc-meta">(label per existing calc; ASCVD-only branch pending Phase 6)</span></div>' +
            '<div>LDL goal: &lt;<strong>' + ldlGoal + '</strong> mg/dL</div>' +
            '<div class="cc-row"><span class="cc-label">Statin:</span> ' + statinHtml + '</div>' +
          '</div>' +
          '<div class="cc-section">' +
            '<div class="cc-sec-hdr">LAB GAPS TODAY <span class="cc-meta">(top 5)</span></div>' +
            gapsHtml +
          '</div>' +
          '<div class="cc-section">' +
            '<div class="cc-sec-hdr">TODAY\'S AGENDA SUGGESTION</div>' +
            '<div class="cc-agenda">' + esc(agenda) + '</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    container.style.display = 'block';

    // Wire collapse/expand
    var collapseBtn = document.getElementById('cc-brief-collapse');
    var body = document.getElementById('cc-brief-body');
    if (collapseBtn && body) {
      collapseBtn.onclick = function() {
        var isCollapsed = body.style.display === 'none';
        body.style.display = isCollapsed ? 'block' : 'none';
        collapseBtn.textContent = isCollapsed ? 'Collapse Brief' : 'Expand Brief';
      };
    }
  };

})();
