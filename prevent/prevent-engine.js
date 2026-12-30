// AHA PREVENT equations (Khan et al., Circulation 2024;149:430-449), ported from preventr 0.12.1.
// Requires prevent-coefficients.js (window.PREVENT_COEFS) to be loaded first.
(function (global) {
  'use strict';

  var MMOL_PER_MGDL = 0.02586;
  var OUTCOMES = ['total_cvd', 'ascvd', 'heart_failure', 'chd', 'stroke'];
  var RANGES = {
    age: [30, 79], sbp: [90, 180], totalC: [130, 320], hdlC: [20, 100],
    bmi: [18.5, 39.9], egfr: [15, 140], hba1c: [4.5, 15], uacr: [0.1, 25000]
  };
  var LABELS = {
    age: 'Age', sbp: 'Systolic BP', totalC: 'Total cholesterol', hdlC: 'HDL cholesterol',
    bmi: 'BMI', egfr: 'eGFR', hba1c: 'HbA1c', uacr: 'UACR'
  };
  var EXTRA_TERMS = {
    sdi: ['sdi_4_to_6', 'sdi_7_to_10', 'missing_sdi'],
    uacr: ['ln_uacr', 'missing_uacr'],
    hba1c: ['hba1c_no_dm', 'hba1c_dm', 'missing_hba1c']
  };
  // Order matters: coefficient tables are applied positionally, exactly as in preventr.
  var BASE_TERMS = ['age', 'age_squared', 'non_hdl_c', 'hdl_c', 'sbp_lt_110', 'sbp_gte_110', 'dm',
    'smoking', 'bmi_lt_30', 'bmi_gte_30', 'egfr_lt_60', 'egfr_gte_60', 'bp_tx', 'statin',
    'bp_tx_sbp_gte_110', 'statin_non_hdl_c', 'age_non_hdl_c', 'age_hdl_c', 'age_sbp_gte_110',
    'age_dm', 'age_smoking', 'age_bmi_gte_30', 'age_egfr_lt_60'];

  var sdiTable = null;

  function num(v) { return v === null || v === undefined || v === '' ? NaN : Number(v); }
  function inRange(key, v) { return isFinite(v) && v >= RANGES[key][0] && v <= RANGES[key][1]; }
  function bin(v) { return v ? 1 : 0; }

  function termValues(p) {
    var age = (p.age - 55) / 10;
    var nonHdl = (p.totalC - p.hdlC) * MMOL_PER_MGDL - 3.5;
    var hdl = (p.hdlC * MMOL_PER_MGDL - 1.3) / 0.3;
    var sbpGte = (Math.max(p.sbp, 110) - 130) / 20;
    var bmiGte = (Math.max(p.bmi, 30) - 30) / 5;
    var egfrLt = (Math.min(p.egfr, 60) - 60) / -15;
    var dm = bin(p.dm), smk = bin(p.smoking), bpTx = bin(p.bpTx), statin = bin(p.statin);
    var sdi = p.sdiDecile;
    var hasSdi = isFinite(sdi);
    var hasUacr = isFinite(p.uacr);
    var hasA1c = isFinite(p.hba1c);
    return {
      age: age,
      age_squared: age * age,
      non_hdl_c: nonHdl,
      hdl_c: hdl,
      sbp_lt_110: (Math.min(p.sbp, 110) - 110) / 20,
      sbp_gte_110: sbpGte,
      dm: dm,
      smoking: smk,
      bmi_lt_30: (Math.min(p.bmi, 30) - 25) / 5,
      bmi_gte_30: bmiGte,
      egfr_lt_60: egfrLt,
      egfr_gte_60: (Math.max(p.egfr, 60) - 90) / -15,
      bp_tx: bpTx,
      statin: statin,
      bp_tx_sbp_gte_110: bpTx * sbpGte,
      statin_non_hdl_c: statin * nonHdl,
      age_non_hdl_c: age * nonHdl,
      age_hdl_c: age * hdl,
      age_sbp_gte_110: age * sbpGte,
      age_dm: age * dm,
      age_smoking: age * smk,
      age_bmi_gte_30: age * bmiGte,
      age_egfr_lt_60: age * egfrLt,
      sdi_4_to_6: hasSdi && sdi >= 4 && sdi <= 6 ? 1 : 0,
      sdi_7_to_10: hasSdi && sdi >= 7 && sdi <= 10 ? 1 : 0,
      missing_sdi: hasSdi ? 0 : 1,
      ln_uacr: hasUacr ? Math.log(p.uacr) : 0,
      missing_uacr: hasUacr ? 0 : 1,
      // Order of these two follows the 2026-10-14 erratum as implemented in preventr.
      hba1c_no_dm: hasA1c && !dm ? p.hba1c - 5.3 : 0,
      hba1c_dm: hasA1c && dm ? p.hba1c - 5.3 : 0,
      missing_hba1c: hasA1c ? 0 : 1
    };
  }

  function termOrder(model, time) {
    var t = BASE_TERMS.filter(function (n) { return time === '30yr' || n !== 'age_squared'; });
    if (model === 'full') t = t.concat(EXTRA_TERMS.sdi, EXTRA_TERMS.uacr, EXTRA_TERMS.hba1c);
    else if (model !== 'base') t = t.concat(EXTRA_TERMS[model]);
    return t;
  }

  function runModel(model, time, sex, vals) {
    var table = global.PREVENT_COEFS[model + '_' + time];
    var order = termOrder(model, time);
    if (order.length + 1 !== table.labels.length) throw new Error('PREVENT term/coefficient mismatch: ' + model + '_' + time);
    var res = {};
    OUTCOMES.forEach(function (o) {
      var b = table[sex][o], lo = b[b.length - 1];
      for (var i = 0; i < order.length; i++) lo += b[i] * vals[order[i]];
      res[o] = Math.round(1000 / (1 + Math.exp(-lo))) / 10;
    });
    return res;
  }

  function lookupSdi(zip) {
    if (!zip || !sdiTable) return NaN;
    var d = sdiTable[String(zip).trim().padStart(5, '0')];
    return d === undefined ? NaN : d;
  }

  // Returns risk as percent with 1 decimal (matches preventr's 3-dp proportion).
  function estimate(input) {
    var p = {
      age: num(input.age), sbp: num(input.sbp), totalC: num(input.totalC), hdlC: num(input.hdlC),
      bmi: num(input.bmi), egfr: num(input.egfr),
      sex: input.sex === 'male' || input.sex === 'M' ? 'male' : (input.sex === 'female' || input.sex === 'F' ? 'female' : null),
      dm: !!input.dm, smoking: !!input.smoking, bpTx: !!input.bpTx, statin: !!input.statin
    };
    var problems = [];
    if (!p.sex) problems.push('Sex is required');
    // BMI enters only the heart-failure equations. With extrapolateBmi, BMI outside the
    // derivation range (18.5–39.9) is used as entered and flagged instead of rejected.
    var bmiExtrapolated = !!input.extrapolateBmi && isFinite(p.bmi) && p.bmi >= 10 && p.bmi <= 80 && !inRange('bmi', p.bmi);
    ['age', 'sbp', 'totalC', 'hdlC', 'bmi', 'egfr'].forEach(function (k) {
      if (!isFinite(p[k])) problems.push(LABELS[k] + ' is required');
      else if (!inRange(k, p[k]) && !(k === 'bmi' && bmiExtrapolated)) problems.push(LABELS[k] + ' must be ' + RANGES[k][0] + '–' + RANGES[k][1]);
    });

    var a1c = num(input.hba1c), uacr = num(input.uacr);
    p.hba1c = inRange('hba1c', a1c) ? a1c : NaN;
    p.uacr = inRange('uacr', uacr) ? uacr : NaN;
    if (isFinite(a1c) && !isFinite(p.hba1c)) problems.push('HbA1c ignored (must be 4.5–15)');
    if (isFinite(uacr) && !isFinite(p.uacr)) problems.push('UACR ignored (must be 0.1–25000)');
    var sdi = isFinite(num(input.sdiDecile)) ? num(input.sdiDecile) : lookupSdi(input.zip);
    p.sdiDecile = sdi;
    if (input.zip && !isFinite(sdi)) problems.push(sdiTable ? 'No SDI data for this zip code' : 'SDI data not loaded');

    var required = problems.filter(function (s) { return !/ignored|SDI/.test(s); });
    if (required.length) return { valid: false, problems: problems };

    var used = [isFinite(p.hba1c) && 'hba1c', isFinite(p.uacr) && 'uacr', isFinite(p.sdiDecile) && 'sdi'].filter(Boolean);
    var model = used.length === 0 ? 'base' : used.length === 1 ? used[0] : 'full';
    var vals = termValues(p);
    return {
      valid: true,
      problems: problems,
      model: model,
      risk10: runModel(model, '10yr', p.sex, vals),
      risk30: runModel(model, '30yr', p.sex, vals),
      risk30Reliable: p.age <= 59,
      bmiExtrapolated: bmiExtrapolated,
      inputs: p
    };
  }

  // CKD-EPI 2021 (race-free), creatinine in mg/dL.
  function egfrCkdEpi2021(cr, age, sex) {
    cr = num(cr); age = num(age);
    if (!(cr > 0) || !(age > 0)) return NaN;
    var f = sex === 'female' || sex === 'F';
    var k = f ? 0.7 : 0.9, a1 = f ? -0.241 : -0.302;
    return Math.round(142 * Math.pow(Math.min(cr / k, 1), a1) * Math.pow(Math.max(cr / k, 1), -1.2) *
      Math.pow(0.9938, age) * (f ? 1.012 : 1));
  }

  function loadSdi(url) {
    return fetch(url).then(function (r) { return r.json(); }).then(function (t) { sdiTable = t; return t; });
  }

  global.PREVENT = {
    estimate: estimate, egfrCkdEpi2021: egfrCkdEpi2021, loadSdi: loadSdi,
    setSdiTable: function (t) { sdiTable = t; }, RANGES: RANGES
  };
})(typeof window !== 'undefined' ? window : globalThis);
