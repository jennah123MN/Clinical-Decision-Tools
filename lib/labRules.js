/**
 * CardioCalc Pro — Guideline-driven Lab Gap Engine
 *
 * Pure-logic rules engine. Given a patient object + LOINC-keyed labHistory,
 * returns a sorted array of overdue lab recommendations.
 *
 * The engine is decoupled from the DOM. lib/preVisitBrief.js (and the Lab
 * Gap UI renderer below) build the patient object from form fields +
 * window.cardioCalcContext, then hand it to evaluateLabGaps().
 *
 * Author: Dr. Fardows Salim, MD
 * Spec: CardioCalc Pro v2.0 — Section 5
 *
 * Guideline citations (year shown is the version this engine was built
 * against — update when guidelines refresh):
 *   2026 ACC/AHA Dyslipidemia Guideline
 *   AHA/ACC 2025 Hypertension Guideline
 *   ADA 2025 Standards of Medical Care in Diabetes
 *   KDIGO 2024 CKD Guideline
 *   USPSTF 2021 Prediabetes/T2DM Screening
 *   Endocrine Society 2014 Pheochromocytoma Guideline
 *   Endocrine Society 2016 Primary Aldosteronism Guideline
 *   ACC 2022 Expert Consensus on Lp(a)
 *   ATA 2023 Thyroid Guideline
 */

(function() {
  'use strict';

  /* ─────────────────────────────────────────────────────────────────────
   * Lab rules — full set per Spec Section 5B.
   * ───────────────────────────────────────────────────────────────────── */
  var labRules = [
    // ── RENAL ─────────────────────────────────────────────────────────
    {
      id: 'microalbumin',
      name: 'Urine microalbumin/creatinine ratio',
      loincCode: '14959-1',
      indication: function(pt) {
        return pt.hasHTN || pt.hasDM || pt.hasCKD;
      },
      overdueAfterDays: 365,
      overdueIfAbnormalDays: 180,
      neverDrawnIsAlwaysFlag: true,
      priority: 'routine',
      guideline: 'ADA 2025 Standards of Care; AHA/ACC HTN 2025; KDIGO 2024',
      reason: function(pt) {
        if (pt.hasDM && pt.hasHTN)
          return 'Annual screening — diabetic and hypertensive nephropathy per ADA 2025, AHA/ACC HTN 2025';
        if (pt.hasDM) return 'Annual diabetic nephropathy screening — ADA 2025';
        return 'Hypertensive nephropathy screening; microalbuminuria is an ASCVD risk enhancer — AHA/ACC HTN 2025';
      },
    },
    {
      id: 'bmp',
      name: 'Basic metabolic panel (eGFR, K+, creatinine)',
      loincCode: '38483-4',
      indication: function(pt) {
        return pt.hasHTN || pt.hasDM || pt.hasCKD ||
               pt.onACEorARB || pt.onDiuretic || pt.onMRA;
      },
      overdueAfterDays: 365,
      overdueIfEGFRLow: 90,
      overdueAfterMedChange: 30,
      neverDrawnIsAlwaysFlag: true,
      priority: 'routine',
      guideline: 'AHA/ACC HTN 2025; KDIGO 2024; ADA 2025',
      reason: function(pt) {
        var parts = [];
        if (pt.onACEorARB) parts.push('ACE/ARB — K+ and creatinine monitoring (AHA/ACC HTN 2025)');
        if (pt.onMRA)      parts.push('MRA — hyperkalemia monitoring (AHA/ACC HTN 2025)');
        if (pt.onDiuretic) parts.push('Diuretic — electrolyte monitoring');
        if (pt.hasDM)      parts.push('Diabetic nephropathy monitoring — ADA 2025');
        return parts.join('; ') || 'Hypertension monitoring — AHA/ACC HTN 2025';
      },
    },

    // ── LIPIDS ────────────────────────────────────────────────────────
    {
      id: 'lipid_panel',
      name: 'Fasting lipid panel',
      loincCode: '2093-3',
      category: 'lipid',
      indication: function(pt) { return pt.age >= 20; },
      overdueAfterDays: 1825,
      overdueIfOnStatin: 365,
      overdueIfLDLAboveGoal: 180,
      overdueAfterStatinChange: 56,
      neverDrawnIsAlwaysFlag: true,
      priority: 'routine',
      guideline: '2026 ACC/AHA Dyslipidemia Guideline',
      reason: function(pt) {
        if (pt.recentStatinChange)
          return 'Statin dose changed — recheck LDL-C response at 6–8 weeks per 2026 ACC/AHA';
        if (pt.onStatin && pt.ldlAboveGoal)
          return 'LDL-C above goal on current statin — reassess intensity per 2026 ACC/AHA';
        if (pt.onStatin) return 'Annual lipid monitoring on statin therapy — 2026 ACC/AHA';
        return 'Cardiovascular risk screening — 2026 ACC/AHA Dyslipidemia Guideline';
      },
    },
    {
      id: 'lpa',
      name: 'Lipoprotein(a) [Lp(a)]',
      loincCode: '55440-2',
      category: 'lipid',
      indication: function(pt) {
        return pt.hasPrematureASCVD ||
               pt.hasFamilyHistoryPrematureASCVD ||
               pt.suspectedFH ||
               pt.ldl >= 160 ||
               pt.hasRecurrentASCVD ||
               pt.ascvdRisk >= 5;
      },
      overdueAfterDays: 36500,
      neverDrawnIsAlwaysFlag: true,
      priority: 'routine',
      guideline: '2026 ACC/AHA Dyslipidemia Guideline; ACC 2022 Expert Consensus on Lp(a)',
      reason: function() {
        return 'Measure ONCE in a lifetime per 2026 ACC/AHA. Lp(a) ≥50 mg/dL (≈≥125 nmol/L) ' +
               'independently elevates ASCVD risk, reclassifies borderline patients ' +
               'to high risk, and supports PCSK9i candidacy. Critically underordered ' +
               'in primary care.';
      },
    },
    {
      id: 'apob',
      name: 'Apolipoprotein B (ApoB)',
      loincCode: '1869-7',
      category: 'lipid',
      indication: function(pt) {
        return pt.ascvdRisk >= 5 || pt.hasDM || pt.bmi >= 30 || pt.tg >= 200;
      },
      overdueAfterDays: 365,
      neverDrawnIsAlwaysFlag: false,
      priority: 'optional',
      guideline: '2026 ACC/AHA Dyslipidemia Guideline',
      reason: function() {
        return 'ApoB is more accurate than LDL-C in metabolic syndrome, diabetes, ' +
               'or hypertriglyceridemia. Goal <80 mg/dL (high risk), <65 mg/dL (very ' +
               'high risk) per 2026 ACC/AHA.';
      },
    },

    // ── GLUCOSE / DIABETES ────────────────────────────────────────────
    {
      id: 'hba1c',
      name: 'HbA1c',
      loincCode: '4548-4',
      indication: function(pt) {
        return pt.hasDM || pt.hasPrediabetes || pt.bmi >= 30 || pt.onStatin;
      },
      overdueAfterDaysUncontrolled: 90,
      overdueAfterDaysControlled: 180,
      overdueAfterDaysPreDM: 365,
      // Screening interval in adults WITHOUT diabetes or prediabetes (indicated
      // only by BMI ≥30 or statin use): every 3 years — ADA 2025, USPSTF 2021.
      overdueAfterDaysScreening: 1095,
      // Default threshold used by evaluateLabGaps (per-DM-state computed below)
      overdueAfterDays: 180,
      neverDrawnIsAlwaysFlag: true,
      priority: 'routine',
      guideline: 'ADA 2025 Standards of Care; USPSTF 2021 Prediabetes/T2DM Screening',
      reason: function(pt) {
        if (pt.hasDM)
          return 'Diabetes monitoring — every 3 months if uncontrolled, 6 months if at goal per ADA 2025';
        if (pt.hasPrediabetes)
          return 'Prediabetes — annual HbA1c to detect progression to diabetes per ADA 2025';
        if (pt.onStatin)
          return 'Statins raise glucose — screen for new-onset diabetes; 3-year screening interval if prior result normal per ADA 2025, USPSTF 2021';
        return 'Obesity (BMI ≥30) diabetes screening — 3-year screening interval if prior result normal per ADA 2025, USPSTF 2021';
      },
    },
    {
      id: 'fasting_glucose',
      name: 'Fasting glucose',
      loincCode: '2345-7',
      indication: function(pt) {
        return !pt.hasDM && (pt.bmi >= 25 || pt.hasHTN || pt.ascvdRisk >= 5 || pt.age >= 45);
      },
      // Base interval (prediabetes, or a prior abnormal value): annual.
      overdueAfterDays: 365,
      overdueIfAbnormalDays: 365,
      // Screening in adults WITHOUT diabetes/prediabetes and no prior abnormal
      // value: every 3 years — ADA 2025, USPSTF 2021.
      overdueAfterDaysScreening: 1095,
      neverDrawnIsAlwaysFlag: true,
      priority: 'routine',
      guideline: 'ADA 2025; USPSTF 2021 Prediabetes/T2DM Screening',
      reason: function(pt) {
        if (pt.hasPrediabetes)
          return 'Prediabetes — annual fasting glucose to detect progression to diabetes per ADA 2025';
        return 'Diabetes screening in at-risk adults — 3-year screening interval if prior result normal, ' +
               'annually if a prior value was abnormal — ADA 2025, USPSTF 2021';
      },
    },

    // ── THYROID ───────────────────────────────────────────────────────
    {
      id: 'tsh',
      name: 'TSH',
      loincCode: '3016-3',
      indication: function(pt) {
        return pt.hasHyperlipidemia || pt.hasHTN || pt.bmi >= 30;
      },
      overdueAfterDays: 730,
      overdueIfOnThyroidMed: 365,
      neverDrawnIsAlwaysFlag: true,
      priority: 'routine',
      guideline: 'ATA 2023 Thyroid Guideline; 2026 ACC/AHA Dyslipidemia — secondary cause exclusion',
      reason: function() {
        return 'Hypothyroidism is a fully reversible secondary cause of both ' +
               'hyperlipidemia and hypertension. Exclude before intensifying lipid ' +
               'or BP therapy. ATA 2023.';
      },
    },

    // ── CARDIOVASCULAR BIOMARKERS ─────────────────────────────────────
    {
      id: 'hscrp',
      name: 'High-sensitivity CRP (hsCRP)',
      loincCode: '30522-7',
      category: 'lipid',
      indication: function(pt) { return pt.ascvdRisk >= 3 && pt.ascvdRisk < 10; },
      overdueAfterDays: 36500,
      neverDrawnIsAlwaysFlag: true,
      priority: 'optional',
      guideline: '2026 ACC/AHA Dyslipidemia Guideline — borderline/intermediate risk reclassification',
      reason: function() {
        return 'hsCRP ≥2.0 mg/L is a risk enhancer supporting statin initiation in ' +
               'borderline or intermediate-risk patients. Order once for ' +
               'reclassification per 2026 ACC/AHA.';
      },
    },
    {
      id: 'ck',
      name: 'Creatine kinase (CK)',
      loincCode: '2157-6',
      category: 'lipid',
      // 2026 ACC/AHA does NOT recommend routine baseline CK before statin
      // initiation (including high-intensity). CK is indicated for symptoms
      // (myalgia) or specific high-risk combinations (statin + fibrate —
      // gemfibrozil especially).
      indication: function(pt) {
        // Myalgia only drives a CK check while a statin is actually on board — a
        // historical "myalgia (no CK rise)" intolerance with no current statin is not.
        return pt.onStatinPlusFibrate || (pt.reportingMyalgia && pt.onStatin);
      },
      overdueAfterDays: 36500,
      neverDrawnIsAlwaysFlag: true,
      priority: 'routine',
      // Per-patient priority bump: statin + gemfibrozil is the high-rhabdo
      // combination. Resolved by evaluateLabGaps.
      priorityIf: function(pt) { return pt.onGemfibrozil ? 'priority' : null; },
      guideline: '2026 ACC/AHA Dyslipidemia Guideline — statin myopathy monitoring (no routine baseline CK)',
      reason: function(pt) {
        if (pt.reportingMyalgia)
          return 'Patient reporting myalgia on statin — CK to rule out myositis per 2026 ACC/AHA';
        if (pt.onGemfibrozil)
          return 'Statin + gemfibrozil — highest-risk combination for myopathy/rhabdomyolysis; ' +
                 'check CK and prefer switching to fenofibrate per 2026 ACC/AHA';
        if (pt.onStatinPlusFibrate)
          return 'Statin + fibrate — CK for myopathy risk per 2026 ACC/AHA';
        return 'Statin myopathy risk assessment — CK indicated for symptoms or statin + fibrate ' +
               '(routine baseline CK not recommended) per 2026 ACC/AHA';
      },
    },
    {
      id: 'lft_baseline',
      name: 'Liver function tests (ALT/AST) — baseline',
      loincCode: '1742-6',
      indication: function(pt) { return pt.onStatin && !pt.hasBaselineLFT; },
      overdueAfterDays: 36500,
      neverDrawnIsAlwaysFlag: true,
      priority: 'routine',
      guideline: '2026 ACC/AHA Dyslipidemia Guideline',
      reason: function() {
        return 'Baseline LFTs before statin initiation. Routine monitoring not ' +
               'required unless symptomatic per 2026 ACC/AHA. Flag if baseline ' +
               'never obtained.';
      },
    },

    // ── SECONDARY HTN WORKUP ──────────────────────────────────────────
    {
      id: 'arr',
      name: 'Plasma aldosterone/renin ratio (ARR)',
      loincCode: '2915-9',
      indication: function(pt) {
        return pt.resistantHTN ||
               pt.hypokalemiaNotOnDiuretic ||
               pt.adrenalIncidentaloma ||
               (pt.age < 30 && pt.hasHTN && !pt.hasFamilyHTN);
      },
      overdueAfterDays: 36500,
      neverDrawnIsAlwaysFlag: true,
      priority: 'priority',
      guideline: 'Endocrine Society 2016 Primary Aldosteronism Guideline; AHA/ACC HTN 2025',
      reason: function() {
        return 'Primary aldosteronism is the most common secondary cause of HTN ' +
               '(5–10% of all HTN, up to 20% of resistant HTN). Screen: ' +
               'uncontrolled on ≥3 agents including diuretic, spontaneous ' +
               'hypokalemia, adrenal incidentaloma, or young-onset HTN.';
      },
    },
    {
      id: 'metanephrines',
      name: 'Plasma fractionated metanephrines',
      loincCode: '3103-9',
      indication: function(pt) {
        return pt.resistantHTN &&
               (pt.episodicHeadache || pt.episodicDiaphoresis || pt.episodicPalpitations);
      },
      overdueAfterDays: 36500,
      neverDrawnIsAlwaysFlag: true,
      priority: 'priority',
      guideline: 'Endocrine Society 2014 Pheochromocytoma Guideline; AHA/ACC HTN 2025',
      reason: function() {
        return 'Pheochromocytoma screening: resistant HTN + episodic headache, ' +
               'diaphoresis, or palpitations. Plasma fractionated metanephrines ' +
               'preferred — highest sensitivity.';
      },
    },
    {
      id: 'potassium_monitoring',
      name: 'Potassium (repeat)',
      loincCode: '6298-4',
      indication: function(pt) { return pt.onACEorARB || pt.onMRA || pt.onDiuretic; },
      overdueAfterMedChange: 30,
      overdueAfterDays: 365,
      neverDrawnIsAlwaysFlag: false,
      priority: 'priority',
      guideline: 'AHA/ACC HTN 2025',
      reason: function(pt) {
        if (pt.onMRA)
          return 'MRA — K+ check at 1 month then annually. Hyperkalemia risk. AHA/ACC HTN 2025.';
        if (pt.onACEorARB)
          return 'ACE/ARB — K+ and creatinine at 1–4 weeks after initiation or dose change.';
        return 'Diuretic therapy — electrolyte monitoring. AHA/ACC HTN 2025.';
      },
    },
    {
      id: 'uric_acid',
      name: 'Uric acid',
      loincCode: '3084-1',
      indication: function(pt) { return pt.onThiazide && pt.hasGout; },
      overdueAfterDays: 365,
      neverDrawnIsAlwaysFlag: false,
      priority: 'routine',
      guideline: 'AHA/ACC HTN 2025 — thiazide adverse effect monitoring',
      reason: function() {
        return 'Thiazide diuretics raise uric acid. Annual monitoring with gout ' +
               'history per AHA/ACC HTN 2025.';
      },
    },
  ];

  /* ─────────────────────────────────────────────────────────────────────
   * evaluateLabGaps — main engine entry point.
   *
   * @param {Object} patient    - Clinical state (see buildPatientFromForm below)
   * @param {Object} labHistory - LOINC-keyed { value, date, unit, abnormal }
   * @returns {Array} sorted overdue lab recommendation objects
   * ───────────────────────────────────────────────────────────────────── */
  /* Form fields that hold a result for each lab rule. If any is non-empty,
   * the lab has been entered in the app and is not a gap. */
  var RULE_FORM_FIELDS = {
    microalbumin:         ['acr'],
    bmp:                  ['egfr', 'kplus', 'scr', 'sodium'],
    lipid_panel:          ['lp_ldl', 'lp_tc', 'lp_hdl', 'lp_trig', 'tchol', 'hdl'],
    lpa:                  ['lp_lpa'],
    apob:                 ['lp_apob'],
    hba1c:                ['a1c'],
    fasting_glucose:      ['gluc'],
    tsh:                  ['tsh'],
    hscrp:                ['lp_hscrp'],
    lft_baseline:         ['alt'],
    arr:                  ['arr', 'aldo', 'renin'],
    potassium_monitoring: ['kplus'],
    uric_acid:            ['uric'],
  };
  function labEnteredInForm(ruleId) {
    var ids = RULE_FORM_FIELDS[ruleId] || [];
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (el && String(el.value || '').trim() !== '') return true;
    }
    return false;
  }

  function evaluateLabGaps(patient, labHistory) {
    patient = patient || {};
    labHistory = labHistory || {};
    var today = Date.now();

    return labRules
      .filter(function(rule) {
        try { return rule.indication(patient); }
        catch (e) {
          console.warn('[CardioCalc] indication threw for ' + rule.id + ':', e && e.message);
          return false;
        }
      })
      // A value typed into the form for this lab means it has been drawn —
      // never recommend ordering a test the clinician just entered.
      .filter(function(rule) { return !labEnteredInForm(rule.id); })
      .map(function(rule) {
        var lastResult = labHistory[rule.loincCode];
        var neverDrawn = !lastResult || lastResult.value == null;
        var daysSince = lastResult && lastResult.date
          ? Math.floor((today - new Date(lastResult.date).getTime()) / 86400000)
          : null;

        // Adjust threshold based on dynamic flags
        var threshold = rule.overdueAfterDays;
        // Screening interval (no diabetes, no prediabetes) REPLACES the base
        // interval before any tightening is applied — 3-year HbA1c / fasting
        // glucose screening per ADA 2025, USPSTF 2021. Tightenings below
        // (e.g. prior abnormal value) still shorten it.
        if (rule.overdueAfterDaysScreening && !patient.hasDM && !patient.hasPrediabetes)
          threshold = rule.overdueAfterDaysScreening;
        if (rule.overdueIfOnStatin && patient.onStatin)
          threshold = Math.min(threshold, rule.overdueIfOnStatin);
        if (rule.overdueIfLDLAboveGoal && patient.ldlAboveGoal)
          threshold = Math.min(threshold, rule.overdueIfLDLAboveGoal);
        if (rule.overdueAfterStatinChange && patient.recentStatinChange)
          threshold = Math.min(threshold, rule.overdueAfterStatinChange);
        if (rule.overdueIfAbnormalDays && lastResult && lastResult.abnormal)
          threshold = Math.min(threshold, rule.overdueIfAbnormalDays);
        if (rule.overdueAfterMedChange && patient.recentMedChange)
          threshold = Math.min(threshold, rule.overdueAfterMedChange);
        if (rule.overdueIfEGFRLow && patient.egfr != null && patient.egfr < 60)
          threshold = Math.min(threshold, rule.overdueIfEGFRLow);
        if (rule.overdueIfOnThyroidMed && patient.onThyroidMed)
          threshold = Math.min(threshold, rule.overdueIfOnThyroidMed);
        // HbA1c special-case: per-DM-state thresholds
        if (rule.id === 'hba1c') {
          if (patient.hasDM) {
            threshold = patient.dmUncontrolled
              ? rule.overdueAfterDaysUncontrolled
              : rule.overdueAfterDaysControlled;
          } else if (patient.hasPrediabetes) {
            threshold = rule.overdueAfterDaysPreDM;
          } else if (rule.overdueAfterDaysScreening) {
            threshold = rule.overdueAfterDaysScreening; // non-diabetic screening: 3 years
          }
        }

        var overdue = neverDrawn
          ? (rule.neverDrawnIsAlwaysFlag !== false)
          : (daysSince != null && daysSince > threshold);

        // Per-patient priority override (e.g. CK: statin + gemfibrozil)
        var priority = rule.priority;
        if (typeof rule.priorityIf === 'function') {
          try { priority = rule.priorityIf(patient) || priority; }
          catch (e) { console.warn('[CardioCalc] priorityIf threw for ' + rule.id + ':', e && e.message); }
        }

        return {
          id: rule.id,
          name: rule.name,
          loincCode: rule.loincCode,
          category: rule.category || 'htn',
          priority: priority,
          overdue: overdue,
          neverDrawn: neverDrawn,
          lastDrawnDate: lastResult ? lastResult.date : null,
          lastValue: lastResult && lastResult.value != null
            ? (lastResult.value + (lastResult.unit ? ' ' + lastResult.unit : ''))
            : null,
          daysSince: daysSince,
          guideline: rule.guideline,
          reason: typeof rule.reason === 'function'
            ? safeReason(rule, patient)
            : rule.reason,
        };
      })
      .filter(function(lab) { return lab.overdue; })
      .sort(function(a, b) {
        var order = { priority: 0, routine: 1, optional: 2 };
        return (order[a.priority] || 99) - (order[b.priority] || 99);
      });
  }

  function safeReason(rule, patient) {
    try { return rule.reason(patient); }
    catch (e) {
      console.warn('[CardioCalc] reason() threw for ' + rule.id + ':', e && e.message);
      return rule.guideline;
    }
  }

  /* ─────────────────────────────────────────────────────────────────────
   * buildPatientFromForm — assembles the patient object the engine
   * needs from current form fields + cardioCalcContext.
   * ───────────────────────────────────────────────────────────────────── */
  function buildPatientFromForm() {
    var $ = function(id) { return document.getElementById(id); };
    var v = function(id) { var el = $(id); return el ? el.value : ''; };
    var n = function(id) { var x = parseFloat(v(id)); return isFinite(x) ? x : null; };
    var checked = function(id) { var el = $(id); return el ? !!el.checked : false; };

    var ldl  = n('lp_ldl');
    var tg   = n('lp_trig');
    var bmi  = n('bmi_calc');
    var ascvdRisk = n('htn_prevent_input');
    if (ascvdRisk == null) ascvdRisk = n('lp_pce');

    var sex  = v('sex'); // 'M' or 'F'
    var age  = n('age');

    // Conditions
    var hasDM  = v('dm') === 'Y';
    var ckdVal = v('ckd');
    var hasCKD = ['mild', 'mod', 'severe'].indexOf(ckdVal) !== -1;
    var hasHTN = (n('sbp') != null && n('sbp') >= 130) || (n('dbp') != null && n('dbp') >= 80) ||
                 v('htn_hx') === 'prev' ||
                 (function() {
                   // any antihypertensive currently selected
                   return ['on_acei','on_arb','on_ccb','on_ccb_nd','on_thiaz','on_bb','on_aldo',
                           'on_loop','on_alpha','on_centr','on_hydral','on_minox']
                     .some(function(id) { return checked(id); });
                 })();
    var hasGout = v('gout') === 'Y';
    var hasFamilyHTN = false; // not currently captured in form
    var hasHyperlipidemia = ldl >= 100 || tg >= 150 ||
                            checked('lp_statin_drug') || !!v('lp_statin_drug');

    // Medications — class flags
    var onACEorARB = checked('on_acei') || checked('on_arb');
    var onDiuretic = checked('on_thiaz') || checked('on_loop');
    var onMRA      = checked('on_aldo');
    var onThiazide = checked('on_thiaz');
    var onStatin   = !!v('lp_statin_drug') || v('statin') === 'Y';
    // Fibrate: checkbox lp_on_fibrate + select lp_fibrate_type
    // ('fenofibrate' | 'gemfibrozil') in the lipid tab's non-statin section.
    var onFibrate   = checked('lp_on_fibrate');
    var fibrateType = (v('lp_fibrate_type') || '').toLowerCase();
    var onGemfibrozil = onFibrate && fibrateType === 'gemfibrozil';
    var onStatinPlusFibrate = onStatin && onFibrate;
    // Statin intolerance select lp_intol: '' | 'myalgia' | 'rhabdo' | 'hepato' | 'dm_risk'
    var reportingMyalgia = v('lp_intol') === 'myalgia';

    var statinDose = parseFloat(v('lp_statin_dose')) || 0;
    var statinDrug = (v('lp_statin_drug') || '').toLowerCase();
    var onHighDoseStatin = (statinDrug === 'atorvastatin' && statinDose >= 40) ||
                          (statinDrug === 'rosuvastatin' && statinDose >= 20);

    // Risk-enhancer-derived flags
    var hasFamilyHistoryPrematureASCVD = checked('re_fh');
    var hasPrematureASCVD = false; // not directly captured; uses ASCVD hx instead
    // ASCVD-history checkboxes from lipid tab
    var ascvdEventCount = ['lp_mi','lp_revasc','lp_cva','lp_pad_hx','lp_carotid','lp_aortic']
      .filter(function(id) { return checked(id); }).length;
    var hasRecurrentASCVD = ascvdEventCount >= 2;
    var suspectedFH = ldl >= 190;

    // BP control state for HbA1c branching is wrong — we want DM control
    var dmUncontrolled = (function() {
      var a1c = n('a1c');
      // A typed #a1c suppresses the hba1c rule (labEnteredInForm), so the
      // uncontrolled (90 d) path must also see the last FHIR/history value.
      if (a1c == null) {
        var hist = ((window.cardioCalcContext || {}).labHistory || {})['4548-4'];
        if (hist && hist.value != null) {
          var hv = parseFloat(hist.value);
          if (isFinite(hv)) a1c = hv;
        }
      }
      return a1c != null && a1c >= 7;
    })();

    // LDL goal vs current LDL — used by lipid_panel rule's overdueIfLDLAboveGoal
    // gate. Preferred source: the app's own lipid pipeline in index.html
    // (collectLipidData → buildLipidCtx → calcLipidBenefitGroup →
    // isVeryHighRiskASCVD → calcLdlGoal), so this engine never disagrees with
    // the LDL goal shown elsewhere in the tool (it also factors in CAC score,
    // diabetes, and VHR-ASCVD criteria this module can't see on its own).
    // Every call is guarded — the module must not throw if loaded standalone.
    var ldlGoal = null;
    var ldlGoalSource = 'fallback';
    try {
      if (typeof window.collectLipidData === 'function' &&
          typeof window.buildLipidCtx === 'function' &&
          typeof window.calcLipidBenefitGroup === 'function' &&
          typeof window.calcLdlGoal === 'function') {
        var ld = window.collectLipidData({
          cad: v('cad') === 'Y', stroke: v('stroke') === 'Y', pad: v('pad') === 'Y'
        });
        var lctx = window.buildLipidCtx(ld);
        var bg = window.calcLipidBenefitGroup(lctx);
        if (bg && bg.group > 0) {
          lctx._bgResult = bg; // calcLdlGoal reads riskTier from here (as the app's own callers do)
          var isVHR = typeof window.isVeryHighRiskASCVD === 'function'
            ? !!window.isVeryHighRiskASCVD(lctx) : false;
          var goal = window.calcLdlGoal(bg.group, isVHR, lctx);
          if (typeof goal === 'number' && isFinite(goal) && goal > 0) {
            ldlGoal = goal;
            ldlGoalSource = 'engine';
          }
        }
      }
    } catch (e) {
      console.warn('[CardioCalc] LDL-goal engine call failed, using fallback tiers:', e && e.message);
      ldlGoal = null;
      ldlGoalSource = 'fallback';
    }
    // Fallback (engine unavailable or outside its management groups): a
    // monotonic tier table approximating 2026 ACC/AHA LDL goals.
    //   ≥2 ASCVD events → 55 (very-high-risk ASCVD)
    //   1 ASCVD event, LDL ≥190 (likely FH), or PREVENT ≥10% → 70
    //   PREVENT 5–9.9% → 100 (also capped at 100 with diabetes)
    //   PREVENT <5% (incl. <3%) or no risk score → 130
    if (ldlGoal == null) {
      if (ascvdEventCount >= 2) ldlGoal = 55;
      else if (ascvdEventCount >= 1) ldlGoal = 70;
      else if (suspectedFH) ldlGoal = 70;
      else if (ascvdRisk != null && ascvdRisk >= 10) ldlGoal = 70;
      else if (ascvdRisk != null && ascvdRisk >= 5) ldlGoal = 100;
      else ldlGoal = 130;
      if (hasDM && ldlGoal > 100) ldlGoal = 100;
    }
    var ldlAboveGoal = ldl != null && ldl > ldlGoal;

    // Resistant HTN flag
    var resistantHTN = v('resist') === 'Y';
    // Hypokalemia not on diuretic
    var k = n('kplus');
    var hypokalemiaNotOnDiuretic = k != null && k < 3.5 && !onDiuretic;

    // eGFR, for the bmp rule's overdueIfEGFRLow threshold tightening. When the
    // numeric field is blank but a CKD stage is selected, infer the FLOOR of
    // that stage's range — same inference the HTN engine uses (mild=G3 → 30,
    // mod=G4 → 15, severe=G5 → 10) — so the tightening still applies.
    var egfr = n('egfr');
    var egfrInferred = false;
    if (egfr == null) {
      var ckdFloor = { mild: 30, mod: 15, severe: 10 };
      if (ckdFloor[ckdVal] !== undefined) { egfr = ckdFloor[ckdVal]; egfrInferred = true; }
    }
    // No dedicated "on thyroid medication" field exists — sc_thyroid
    // (secondary-cause screening: thyroid disease suspected) is the closest
    // available proxy for the tsh rule's overdueIfOnThyroidMed tightening.
    var onThyroidMed = checked('sc_thyroid');

    // Episodic-symptom flags — not currently captured as discrete fields
    // (only present as parts of pheo screening checkbox label). Treat as
    // false unless someone wires them up. Reason: Lab Gap engine should
    // not falsely auto-flag pheo workup based on a checkbox alone.
    var episodicHeadache = false;
    var episodicDiaphoresis = false;
    var episodicPalpitations = false;
    if (checked('sc_pheo')) {
      // Suspect pheo — use as proxy for episodic symptoms
      episodicHeadache = episodicDiaphoresis = episodicPalpitations = true;
    }

    // Baseline-test flags from cardioCalcContext (set by patientData.js)
    var ctx = window.cardioCalcContext || {};
    var ever = ctx.everDrawn || {};

    return {
      age: age,
      sex: sex,
      bmi: bmi,
      ldl: ldl,
      tg: tg,
      egfr: egfr,
      egfrInferred: egfrInferred,
      onThyroidMed: !!onThyroidMed,
      ascvdRisk: ascvdRisk,
      hasHTN: !!hasHTN,
      hasDM: !!hasDM,
      hasCKD: !!hasCKD,
      hasGout: !!hasGout,
      hasFamilyHTN: !!hasFamilyHTN,
      hasHyperlipidemia: !!hasHyperlipidemia,
      hasFamilyHistoryPrematureASCVD: !!hasFamilyHistoryPrematureASCVD,
      hasPrematureASCVD: !!hasPrematureASCVD,
      hasRecurrentASCVD: !!hasRecurrentASCVD,
      suspectedFH: !!suspectedFH,
      // No discrete prediabetes field — derive it from a prediabetic-range A1c
      // (5.7–6.4%) or fasting glucose (100–125 mg/dL), typed OR in FHIR history,
      // so the 3-year screening interval correctly tightens to annual (ADA 2025).
      hasPrediabetes: (function() {
        if (hasDM) return false;
        var hist = ((window.cardioCalcContext || {}).labHistory || {});
        var a1cV = n('a1c');
        if (a1cV == null && hist['4548-4'] && hist['4548-4'].value != null) { var ha = parseFloat(hist['4548-4'].value); if (isFinite(ha)) a1cV = ha; }
        var glV = n('gluc');
        if (glV == null && hist['2345-7'] && hist['2345-7'].value != null) { var hg = parseFloat(hist['2345-7'].value); if (isFinite(hg)) glV = hg; }
        return (a1cV != null && a1cV >= 5.7 && a1cV < 6.5) || (glV != null && glV >= 100 && glV < 126);
      })(),
      onACEorARB: onACEorARB,
      onDiuretic: onDiuretic,
      onMRA: onMRA,
      onThiazide: onThiazide,
      onStatin: onStatin,
      onHighDoseStatin: onHighDoseStatin,
      onFibrate: onFibrate,
      fibrateType: fibrateType,
      onGemfibrozil: onGemfibrozil,
      onStatinPlusFibrate: onStatinPlusFibrate,
      hasBaselineLFT: !!ever.baselineLFT,
      hasBaselineCK: !!ever.baselineCK,
      reportingMyalgia: reportingMyalgia,
      ldlGoal: ldlGoal,
      ldlGoalSource: ldlGoalSource,
      ldlAboveGoal: ldlAboveGoal,
      recentStatinChange: checked('lp_recent_statin_change'),
      recentMedChange: checked('recent_med_change'),
      resistantHTN: resistantHTN,
      hypokalemiaNotOnDiuretic: hypokalemiaNotOnDiuretic,
      adrenalIncidentaloma: false,
      episodicHeadache: episodicHeadache,
      episodicDiaphoresis: episodicDiaphoresis,
      episodicPalpitations: episodicPalpitations,
      dmUncontrolled: dmUncontrolled,
    };
  }

  /* ─────────────────────────────────────────────────────────────────────
   * Lab Gap section UI renderer
   *
   * Gaps are split by category and rendered into two separate cards, each
   * living next to the inputs it's about: 'htn' (renal/metabolic/thyroid/
   * secondary-HTN labs — eGFR, K+, Cr, Na, ACR, glucose, A1c, TSH, uric
   * acid, ALT/AST, ARR, metanephrines) into #cardioCalcLabGaps inside
   * CARD 4: Labs, and 'lipid' (lipid panel, Lp(a), ApoB, hs-CRP, CK) into
   * #cardioCalcLabGapsLipid inside the Lipid card's "CVD Risk & Lipid
   * Values" card. Re-rendered on each call. Idempotent.
   * ───────────────────────────────────────────────────────────────────── */
  function renderGapGroup(container, head, gaps, marked) {
    if (!container) return;
    if (!gaps.length) {
      container.innerHTML = head;
      return;
    }
    var html = head;
    gaps.forEach(function(g) {
      var isMarked = !!marked[g.id];
      var statusCls = g.neverDrawn ? 'cc-never' : 'cc-overdue';
      var statusText = g.neverDrawn
        ? 'NEVER DRAWN'
        : (g.daysSince != null
            ? 'Last drawn ' + g.daysSince + ' days ago' +
              (g.lastValue ? ' — ' + g.lastValue : '')
            : 'Overdue');
      html += '<div class="cc-labgap-card cc-pri-' + g.priority +
              (isMarked ? ' cc-marked-ordered' : '') + '" data-gap-id="' +
              esc(g.id) + '">' +
        '<div><span class="cc-prio cc-pri-' + g.priority + '">' +
        g.priority.toUpperCase() + '</span> ' +
        '<span class="cc-labgap-name">' + esc(g.name) + '</span></div>' +
        '<div class="cc-labgap-status ' + statusCls + '">Status: ' +
        esc(statusText) + '</div>' +
        '<div class="cc-labgap-reason"><strong>Action:</strong> ' +
        esc(g.reason) + '</div>' +
        '<div class="cc-labgap-guideline">Guideline: ' +
        esc(g.guideline) + '</div>' +
        '<div class="cc-labgap-actions">' +
        '<button type="button" onclick="cardioCalcCopyOrderName(\'' +
        esc(g.name) + '\')">Copy Order Name</button> ' +
        '<button type="button" onclick="cardioCalcMarkOrdered(\'' +
        esc(g.id) + '\')">' +
        (isMarked ? 'Unmark' : 'Mark as Ordered') + '</button>' +
        '</div>' +
      '</div>';
    });
    container.innerHTML = html;
  }

  /* Renders into the single #cardioCalcLabGaps box in the results column,
   * after the recommendations. The box is hidden entirely unless:
   *   - Get Recommendations has been pressed (window._submitted, when the
   *     host page defines it),
   *   - age is entered (the other patient flags can be true on a blank form —
   *     a Follow-Up visit auto-sets htn_hx='prev'), and
   *   - at least one indicated lab has NOT been entered anywhere in the app
   *     (evaluateLabGaps already drops labs with a value in the form). */
  window.renderLabGaps = function() {
    var container = document.getElementById('cardioCalcLabGaps');
    if (!container) return;

    var submitted = (typeof window._submitted === 'undefined') ? true : !!window._submitted;
    var patient = buildPatientFromForm();
    if (!submitted || patient.age == null) {
      container.style.display = 'none';
      container.innerHTML = '';
      return;
    }

    var ctx = window.cardioCalcContext || {};
    var labHistory = ctx.labHistory || {};
    var gaps = evaluateLabGaps(patient, labHistory);
    if (!gaps.length) {
      container.style.display = 'none';
      container.innerHTML = '';
      return;
    }

    var marked = JSON.parse(sessionStorage.getItem('cc_marked_ordered') || '{}');
    var head = '<h3>Guideline-Driven Lab Recommendations</h3>' +
      '<div style="font-size:11px;color:#6B7280;margin:-6px 0 8px 0">Indicated labs with no value entered in this visit</div>';
    renderGapGroup(container, head, gaps, marked);
    container.style.display = '';
  };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/'/g, '&#39;').replace(/"/g, '&quot;');
  }

  window.cardioCalcCopyOrderName = function(name) {
    try {
      var ta = document.createElement('textarea');
      ta.value = name;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      console.log('[CardioCalc] Copied order name:', name);
    } catch (e) { console.warn('Copy failed:', e && e.message); }
  };

  window.cardioCalcMarkOrdered = function(gapId) {
    var marked = JSON.parse(sessionStorage.getItem('cc_marked_ordered') || '{}');
    if (marked[gapId]) delete marked[gapId];
    else marked[gapId] = true;
    sessionStorage.setItem('cc_marked_ordered', JSON.stringify(marked));
    if (typeof window.renderLabGaps === 'function') window.renderLabGaps();
    if (typeof window.renderPreVisitBrief === 'function') window.renderPreVisitBrief();
  };

  // Public exports for other modules + future tests
  window.evaluateLabGaps = function() {
    var ctx = window.cardioCalcContext || {};
    return evaluateLabGaps(buildPatientFromForm(), ctx.labHistory || {});
  };
  window.buildPatientFromForm = buildPatientFromForm;
  window.cardioCalcLabRules = labRules; // exposed for inspection / testing

  // Manual entry never triggers a FHIR re-render, so refresh on any form edit.
  var labGapTimer = null;
  function scheduleLabGaps() {
    clearTimeout(labGapTimer);
    labGapTimer = setTimeout(function() {
      try { window.renderLabGaps(); }
      catch (e) { console.warn('[CardioCalc] renderLabGaps threw:', e && e.message); }
    }, 300);
  }
  document.addEventListener('input', scheduleLabGaps);
  document.addEventListener('change', scheduleLabGaps);
  // The box lives in the results column and only shows after Get
  // Recommendations — re-render when the submit button is pressed (the
  // host's submitAll() renders results on a 150 ms timer; our 300 ms
  // debounce lands after it).
  document.addEventListener('click', function(e) {
    var t = e && e.target;
    if (t && t.closest && t.closest('#btnSubmit')) scheduleLabGaps();
  });
  document.addEventListener('change', scheduleLabGaps);

})();
