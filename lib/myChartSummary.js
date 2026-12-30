/**
 * CardioCalc Pro — Post-Visit MyChart summary generator
 *
 * Produces a warm, plain-language patient-facing summary signed by
 * Dr. Fardows Salim. ~200 words max, no medical jargon, no em dashes,
 * numbered list, specific and actionable.
 *
 * Author: Dr. Fardows Salim, MD
 * Spec: CardioCalc Pro v2.0 — Section 7
 */

(function() {
  'use strict';

  function $(id) { return document.getElementById(id); }
  function val(id) { var el = $(id); return el ? el.value : ''; }
  function num(id) { var v = parseFloat(val(id)); return isFinite(v) ? v : null; }
  function checked(id) { var el = $(id); return el ? !!el.checked : false; }

  function bpAtGoal(sbp, dbp) {
    var ctx = window.cardioCalcContext || {};
    var gs = (ctx.targets && ctx.targets.bpSystolic)  || 130;
    var gd = (ctx.targets && ctx.targets.bpDiastolic) || 80;
    if (sbp == null || dbp == null) return null;
    return sbp < gs && dbp < gd;
  }

  function ldlGoalForTier() {
    var tier = (val('lp_tier') || val('prevent') || '').toLowerCase();
    if (/very.?high|vhr/.test(tier)) return 55;
    if (/^hi|high/.test(tier))       return 70;
    if (/intermediate/.test(tier))   return 100;
    if (/borderline/.test(tier))     return 130;
    return 100;
  }

  /* ─────────────────────────────────────────────────────────────────────
   * Build the patient-facing summary. Replaces em-dashes with hyphens.
   * ───────────────────────────────────────────────────────────────────── */
  window.generateMyChartSummary = function() {
    var sbp = num('sbp'), dbp = num('dbp');
    var ctx = window.cardioCalcContext || {};
    if (ctx.bpStats && ctx.bpStats.avg14 && ctx.bpStats.avg14.sbp) {
      sbp = ctx.bpStats.avg14.sbp;
      dbp = ctx.bpStats.avg14.dbp;
    }
    var bpGoal = bpAtGoal(sbp, dbp);

    var ldl = num('lp_ldl');
    var ldlGoal = ldlGoalForTier();
    var ldlAtGoal = (ldl != null) ? (ldl <= ldlGoal) : null;

    // Medication change cues -- look at currently-checked drugs as proxy
    // (actual changes during visit are not separately tracked; we list
    // the active regimen and let the clinician edit before sending).
    var medParts = [];
    [['on_acei','an ACE inhibitor for blood pressure'],
     ['on_arb','an ARB for blood pressure'],
     ['on_ccb','a calcium channel blocker for blood pressure'],
     ['on_ccb_nd','a calcium channel blocker for blood pressure'],
     ['on_thiaz','a water pill (thiazide) for blood pressure'],
     ['on_loop','a water pill (loop diuretic)'],
     ['on_aldo','spironolactone for blood pressure'],
     ['on_bb','a beta-blocker'],
     ['on_sglt2','an SGLT2 medicine for kidney and heart protection']].forEach(function(p) {
       if (checked(p[0])) medParts.push(p[1]);
     });
    if (val('lp_statin_drug')) medParts.push('a statin for cholesterol');

    // Lab orders today (from Lab Gap engine)
    var gaps = [];
    if (typeof window.evaluateLabGaps === 'function') {
      try { gaps = window.evaluateLabGaps() || []; } catch (e) { gaps = []; }
    }
    var labParts = gaps.slice(0, 5).map(function(g) {
      // Translate to plain-language reasons
      var name = g.name
        .replace(/Urine microalbumin\/creatinine ratio/i, 'a urine test for kidney protein')
        .replace(/Basic metabolic panel.*/i, 'kidney function and electrolyte labs')
        .replace(/Fasting lipid panel/i, 'a cholesterol panel')
        .replace(/Lipoprotein\(a\).*/i, 'a one-time Lp(a) test (a special cholesterol marker)')
        .replace(/Apolipoprotein B.*/i, 'an ApoB cholesterol test')
        .replace(/HbA1c/i, 'an HbA1c (3-month blood sugar)')
        .replace(/Fasting glucose/i, 'a fasting blood sugar')
        .replace(/TSH/i, 'a thyroid test')
        .replace(/High-sensitivity CRP.*/i, 'an hsCRP inflammation test')
        .replace(/Creatine kinase.*/i, 'a CK muscle enzyme test')
        .replace(/Liver function tests.*/i, 'a baseline liver test')
        .replace(/Plasma aldosterone.*/i, 'a hormone test for blood pressure causes')
        .replace(/Plasma fractionated metanephrines/i, 'a hormone test to rule out a rare adrenal cause')
        .replace(/Potassium.*/i, 'a potassium recheck')
        .replace(/Uric acid/i, 'a uric acid test');
      return name;
    });

    // Visit type for follow-up wording
    var followup = val('visit_type') === 'followup' ? 'in 3 months' : 'in 4 to 6 weeks';
    var sbpStage = (function() {
      var s = sbp || 0, d = dbp || 0;
      if (s >= 180 || d >= 120) return 'crisis';
      if (s >= 140 || d >= 90)  return 'high';
      if (s >= 130 || d >= 80)  return 'mildly elevated';
      return 'normal';
    })();
    if (sbpStage === 'high' || sbpStage === 'crisis') followup = 'in 4 weeks';

    var lines = [];
    lines.push('Dear patient,');
    lines.push('');
    lines.push('Thank you for coming in today. Here is a summary of what we discussed:');
    lines.push('');

    // 1. Blood pressure
    if (sbp != null && dbp != null) {
      var bpLine = '1. Blood pressure: Your reading was ' + sbp + '/' + dbp + ' mmHg. ';
      if (bpGoal === true) {
        bpLine += 'This is at our target of below 130/80. Great work keeping it controlled.';
      } else if (bpGoal === false) {
        bpLine += 'This is above our goal of below 130/80. We are adjusting your plan to help bring it down.';
      } else {
        bpLine += 'We will continue to monitor it.';
      }
      lines.push(bpLine);
    }

    // 2. Cholesterol
    if (ldl != null) {
      var lipLine = '2. Cholesterol: Your LDL cholesterol was ' + ldl + ' mg/dL. ';
      if (ldlAtGoal) {
        lipLine += 'This is at your target of below ' + ldlGoal + '. Keep up the good work.';
      } else {
        lipLine += 'Our goal for you is below ' + ldlGoal + '. We are adjusting your medicine to help reach this.';
      }
      lines.push(lipLine);
    } else {
      lines.push('2. Cholesterol: We will check your cholesterol with the labs ordered today.');
    }

    // 3. Medications
    if (medParts.length) {
      lines.push('3. Your current medicines for heart and blood pressure: ' + medParts.join(', ') + '.');
    } else {
      lines.push('3. We did not start any new medicines today.');
    }

    // 4. Labs
    if (labParts.length) {
      lines.push('4. Labs we ordered: ' + labParts.join(', ') + '. Please complete these before your next visit.');
    } else {
      lines.push('4. No new labs are needed at this time.');
    }

    // 5. Next steps
    var steps = [];
    steps.push('Check your blood pressure at home daily. Goal: below 130/80.');
    steps.push('If your reading is above 160/100 twice in a row, call us.');
    steps.push('Your next visit is ' + followup + '.');
    if (val('lp_statin_drug')) {
      steps.push('Take your cholesterol medicine every evening as prescribed.');
    }
    lines.push('5. Next steps:');
    steps.forEach(function(s) { lines.push('   - ' + s); });
    lines.push('');
    lines.push('Warm regards,');
    lines.push('Fardows Salim, MD');
    lines.push('Your care team');

    var text = lines.join('\n');
    // Replace em-dashes with hyphens, remove non-ASCII smart punctuation
    text = text.replace(/—|–/g, '-')
               .replace(/‘|’/g, "'")
               .replace(/“|”/g, '"');

    return text;
  };

  /* ─── Render UI ─── */
  window.renderMyChartSection = function() {
    var container = document.getElementById('cardioCalcMyChartSection');
    if (!container) return;
    container.innerHTML =
      '<h3>MyChart Post-Visit Summary</h3>' +
      '<div class="cc-ap-buttons">' +
        '<button type="button" onclick="cardioCalcGenerateMyChart()">Generate MyChart Summary</button>' +
        '<button type="button" class="cc-secondary" onclick="cardioCalcCopyMyChart()">Copy to Clipboard</button>' +
      '</div>' +
      '<pre class="cc-ap-output" id="cardioCalcMyChartOutput">Click "Generate MyChart Summary" to render the patient-facing summary.</pre>';
  };

  window.cardioCalcGenerateMyChart = function() {
    var text = window.generateMyChartSummary();
    var out = document.getElementById('cardioCalcMyChartOutput');
    if (out) out.textContent = text;
  };

  window.cardioCalcCopyMyChart = function() {
    var text = window.generateMyChartSummary();
    if (typeof window.cardioCalcCopy === 'function') {
      window.cardioCalcCopy(text);
    } else {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch (e) { /* ignore */ }
    }
  };

})();
