/**
 * CardioCalc Pro — A&P generator
 *
 * Generates a copy-pasteable Assessment & Plan note from current form
 * state + Lab Gap engine output. No em dashes, formal clinical language.
 *
 * Author: Dr. Fardows Salim, MD
 * Spec: CardioCalc Pro v2.0 — Section 6
 */

(function() {
  'use strict';

  function $(id) { return document.getElementById(id); }
  function val(id) { var el = $(id); return el ? el.value : ''; }
  function num(id) { var v = parseFloat(val(id)); return isFinite(v) ? v : null; }
  function checked(id) { var el = $(id); return el ? !!el.checked : false; }

  function stageBP(sbp, dbp) {
    if (sbp == null && dbp == null) return 'Unknown';
    var s = sbp || 0, d = dbp || 0;
    if (s >= 180 || d >= 120) return 'Crisis';
    if (s >= 140 || d >= 90)  return '2';
    if (s >= 130 || d >= 80)  return '1';
    if (s >= 120 && d < 80)   return 'Elevated';
    return 'Normal';
  }

  /* ─────────────────────────────────────────────────────────────────────
   * Compile current antihypertensive regimen as a list of strings
   * "drug X mg" or "ACEi (unspecified drug)"
   * ───────────────────────────────────────────────────────────────────── */
  function regimenLines() {
    var classes = [
      { id: 'on_acei',   label: 'ACEi',         drugId: 'drug_raas',   doseId: 'dose_raas',   unit: 'mg' },
      { id: 'on_arb',    label: 'ARB',          drugId: 'drug_raas',   doseId: 'dose_raas',   unit: 'mg' },
      { id: 'on_ccb',    label: 'CCB-DHP',      drugId: 'drug_ccb',    doseId: 'dose_ccb',    unit: 'mg' },
      { id: 'on_ccb_nd', label: 'CCB-nonDHP',   drugId: 'drug_ccb_nd', doseId: 'dose_ccb_nd', unit: 'mg' },
      { id: 'on_thiaz',  label: 'Thiazide',     drugId: 'drug_thiaz',  doseId: 'dose_thiaz',  unit: 'mg' },
      { id: 'on_loop',   label: 'Loop',         drugId: 'drug_loop',   doseId: 'dose_loop',   unit: 'mg' },
      { id: 'on_aldo',   label: 'MRA',          drugId: 'drug_mra',    doseId: 'dose_mra',    unit: 'mg' },
      { id: 'on_bb',     label: 'Beta-blocker', drugId: 'drug_bb',     doseId: 'dose_bb',     unit: 'mg' },
      { id: 'on_alpha',  label: 'Alpha-blocker',drugId: 'drug_alpha',  doseId: 'dose_alpha',  unit: 'mg' },
      { id: 'on_centr',  label: 'Central',      drugId: 'drug_centr',  doseId: 'dose_centr',  unit: 'mg' },
      { id: 'on_hydral', label: 'Hydralazine',  drugId: 'drug_hydral', doseId: 'dose_hydral', unit: 'mg' },
      { id: 'on_minox',  label: 'Minoxidil',    drugId: 'drug_minox',  doseId: 'dose_minox',  unit: 'mg' },
      { id: 'on_sglt2',  label: 'SGLT2i',       drugId: 'drug_sglt2',  doseId: 'dose_sglt2',  unit: 'mg' },
    ];
    var out = [];
    classes.forEach(function(c) {
      if (!checked(c.id)) return;
      var drug = val(c.drugId);
      var dose = val(c.doseId);
      out.push((drug || c.label) + (dose ? ' ' + dose + c.unit : ''));
    });
    return out;
  }

  /* ─────────────────────────────────────────────────────────────────────
   * Statin assessment — drug, dose, intensity, adequacy for risk
   * ───────────────────────────────────────────────────────────────────── */
  function statinDetail(ldlGoal, currentLdl) {
    var drug = val('lp_statin_drug');
    var dose = parseFloat(val('lp_statin_dose')) || null;
    if (!drug) {
      return { drug: null, dose: null, intensity: 'Not on statin', adequate: false };
    }
    var d = drug.toLowerCase();
    var intensity = 'Low';
    if (dose) {
      // Prefer the app's own classifier so the A&P never disagrees with the Lipid tab.
      var eng = null;
      try { if (typeof window.calcStatinIntensity === 'function') eng = window.calcStatinIntensity(d, dose); } catch (e) { eng = null; }
      if (eng === 'high' || eng === 'moderate' || eng === 'low') {
        intensity = eng.charAt(0).toUpperCase() + eng.slice(1);
      } else {
        var hi  = { atorvastatin: 40, rosuvastatin: 20, simvastatin: 80 };
        var mod = { atorvastatin: 10, rosuvastatin: 5, simvastatin: 20, pravastatin: 40,
                    lovastatin: 40, fluvastatin: 80, pitavastatin: 1 };
        if (hi[d] && dose >= hi[d]) intensity = 'High';
        else if (mod[d] && dose >= mod[d]) intensity = 'Moderate';
      }
    } else {
      intensity = 'Unspecified dose';
    }
    var adequate = (currentLdl == null || ldlGoal == null) ? null : (currentLdl <= ldlGoal);
    return { drug: drug, dose: dose, intensity: intensity, adequate: adequate };
  }

  /* ─────────────────────────────────────────────────────────────────────
   * Comorbidity narrative
   * ───────────────────────────────────────────────────────────────────── */
  function comorbidityNarrative() {
    var parts = [];
    if (val('dm') === 'Y') parts.push('diabetes');
    var ckd = { mild: 'CKD G3', mod: 'CKD G4', severe: 'CKD G5/dialysis' }[val('ckd')];
    if (ckd) parts.push(ckd);
    var hf = { hfref: 'HFrEF', hfpef: 'HFpEF' }[val('hf')];
    if (hf) parts.push('heart failure (' + hf + ')');
    if (val('cad') === 'Y') parts.push('CAD');
    if (val('stroke') === 'Y') parts.push('prior stroke/TIA');
    if (val('afib') === 'Y') parts.push('atrial fibrillation');
    if (val('pad') === 'Y') parts.push('PAD');
    if (val('asthma') === 'Y') parts.push('asthma');
    var copd = val('copd');
    if (copd && copd !== 'N' && copd !== '' && copd !== 'asthma') parts.push('COPD');
    if (val('gout') === 'Y') parts.push('gout');
    if (val('aorta') === 'Y') parts.push('aortic disease');
    if (val('preg') === 'Y') parts.push('pregnancy');
    return parts;
  }

  /* Risk tier label. 'lp_tier' was never a real form field — the active tier
   * lives in the global LP.tier ('LOW'|'BORDER'|'INT'|'HIGH', set by
   * setLipidTier()). Very-high-risk ASCVD comes from the engine, not the tier
   * buttons, so ask isVeryHighRiskASCVD() when the engine is available. */
  function lipidEngineCtx() {
    try {
      if (typeof window.collectLipidData !== 'function' || typeof window.buildLipidCtx !== 'function') return null;
      var ld = window.collectLipidData({
        cad: val('cad') === 'Y', stroke: val('stroke') === 'Y', pad: val('pad') === 'Y'
      });
      return window.buildLipidCtx(ld);
    } catch (e) { return null; }
  }
  /* Engine-derived lipid classification: { group, riskTier, vhr, ldlGoal, label }.
   * Uses the app's own pipeline so the A&P never disagrees with the Lipid tab.
   * calcLdlGoal() reads ctx._bgResult.riskTier, so it is set here exactly as the
   * app's own callers do — without it a PREVENT ≥10% / CAC patient got 100 instead
   * of 70 (or 55). Returns null when the engine is unavailable. */
  function lipidEngineClass() {
    var ctx = lipidEngineCtx();
    if (!ctx || typeof window.calcLipidBenefitGroup !== 'function' ||
        typeof window.isVeryHighRiskASCVD !== 'function' || typeof window.calcLdlGoal !== 'function') return null;
    try {
      var bg = window.calcLipidBenefitGroup(ctx);
      if (!bg || !(bg.group > 0)) return null;
      ctx._bgResult = bg;
      var vhr = !!window.isVeryHighRiskASCVD(ctx);
      var g = window.calcLdlGoal(bg.group, vhr, ctx);
      return { group: bg.group, riskTier: bg.riskTier || '', vhr: vhr, ldlGoal: (g > 0 ? g : null), label: bg.label || '' };
    } catch (e) { return null; }
  }
  function lipidTierLabel() {
    // The tier must reflect the engine's BENEFIT GROUP, not just the primary-
    // prevention tier buttons: a post-MI, LDL ≥190, diabetic or CAC ≥100 patient
    // is a statin-indicated group regardless of what LP.tier says.
    var ec = lipidEngineClass();
    if (ec) {
      if (ec.group === 4) return ec.vhr ? 'very high risk (clinical ASCVD)' : 'high risk (clinical ASCVD — secondary prevention)';
      if (ec.group === 2) return 'high risk (LDL ≥190 — severe hypercholesterolemia / possible FH)';
      if (ec.group === 5) return (ec.riskTier === 'cac_vhigh') ? 'very high risk (CAC ≥1000)' : (ec.riskTier === 'cac_high') ? 'high risk (CAC 100–999)' : 'intermediate risk (CAC 1–99 — subclinical atherosclerosis)';
      if (ec.group === 3) return (ec.riskTier === 'high' ? 'high risk (diabetes + PREVENT ≥10%)' : 'intermediate risk (diabetes — statin indicated)');
      if (ec.group === 1) {
        return { high: 'high risk', intermediate: 'intermediate risk', borderline: 'borderline risk', low_high_ldl: 'low risk, LDL ≥160', low: 'low risk' }[ec.riskTier] || '';
      }
      if (ec.group === 6) return 'hypertriglyceridemia';
    }
    var t = (window.LP && window.LP.tier) ? String(window.LP.tier).toUpperCase() : '';
    return { LOW: 'low risk', BORDER: 'borderline risk', INT: 'intermediate risk', HIGH: 'high risk' }[t] || '';
  }
  function ldlGoalForTier() {
    var ec = lipidEngineClass();
    if (ec && ec.ldlGoal) return ec.ldlGoal;
    var tier = lipidTierLabel();
    if (/very.?high|vhr/.test(tier)) return 55;
    if (/^hi|high/.test(tier))       return 70;
    if (/intermediate/.test(tier))   return 100;
    if (/borderline/.test(tier))     return 130;
    return 100;
  }

  /* Non-statin lipid-lowering agents currently on board (checkbox ids in the
   * Lipid "Current Lipid-Lowering Therapy" card). */
  function lipidAddOns() {
    var fibType = val('lp_fibrate_type');
    return {
      ezetimibe:  checked('lp_on_ezetimibe'),
      pcsk9:      checked('lp_on_pcsk9'),
      inclisiran: checked('lp_on_inclisiran'),
      bempedoic:  checked('lp_on_bempedoic'),
      fibrate:    checked('lp_on_fibrate'),
      fibrateType: fibType || 'fibrate',
      icosapent:  checked('lp_on_icosapent'),
    };
  }
  function lipidAddOnLines() {
    var a = lipidAddOns(), out = [];
    if (a.ezetimibe)  out.push('ezetimibe 10mg');
    if (a.pcsk9)      out.push('PCSK9 inhibitor (alirocumab/evolocumab)');
    if (a.inclisiran) out.push('inclisiran');
    if (a.bempedoic)  out.push('bempedoic acid 180mg');
    if (a.fibrate)    out.push(a.fibrateType);
    if (a.icosapent)  out.push('icosapent ethyl 2g BID');
    return out;
  }

  /* ─────────────────────────────────────────────────────────────────────
   * Build Assessment block
   * ───────────────────────────────────────────────────────────────────── */
  function buildAssessment() {
    var sbp = num('sbp'), dbp = num('dbp');
    var ctx = window.cardioCalcContext || {};
    var avg14 = ctx.bpStats && ctx.bpStats.avg14;
    var stage = stageBP(sbp, dbp);
    var bpDisplay = (avg14 && avg14.sbp)
      ? (avg14.sbp + '/' + avg14.dbp + ' mmHg (14-day avg, n=' + avg14.n + ')')
      : ((sbp != null ? sbp : '?') + '/' + (dbp != null ? dbp : '?') + ' mmHg (single reading)');
    var visit = val('visit_type') === 'followup' ? 'Follow-up' : 'New diagnosis';
    var control = (function() {
      var goalSbp = (ctx.targets && ctx.targets.bpSystolic)  || 130;
      var goalDbp = (ctx.targets && ctx.targets.bpDiastolic) || 80;
      var s = avg14 && avg14.sbp ? avg14.sbp : sbp;
      var d = avg14 && avg14.dbp ? avg14.dbp : dbp;
      if (s == null || d == null) return 'Unknown';
      return (s < goalSbp && d < goalDbp) ? 'controlled' : 'uncontrolled';
    })();

    var regimen = regimenLines();
    var comorbids = comorbidityNarrative();

    var ldl = num('lp_ldl');
    var hdl = num('lp_hdl') != null ? num('lp_hdl') : num('hdl');
    var tc  = num('lp_tc')  != null ? num('lp_tc')  : num('tchol');
    var tg  = num('lp_trig');
    var nonHdl = (tc != null && hdl != null) ? (tc - hdl) : null;
    var apoB = num('lp_apob');
    var lpa  = num('lp_lpa');
    var risk = num('htn_prevent_input') != null ? num('htn_prevent_input') : num('lp_pce');
    var ldlGoal = ldlGoalForTier();
    var statin = statinDetail(ldlGoal, ldl);
    var tier = lipidTierLabel();
    var nonStatin = lipidAddOnLines();

    // Build flags
    var flags = [];
    if (checked('drug_nsaid'))     flags.push('NSAID on board');
    if (checked('drug_ocp'))       flags.push('OCP/HRT on board');
    if (checked('drug_stimulant')) flags.push('Stimulant on board');
    if (checked('drug_snri'))      flags.push('SNRI/TCA on board');
    if (checked('drug_steroid'))   flags.push('Corticosteroid on board');
    if (checked('drug_cni'))       flags.push('Calcineurin inhibitor on board');
    if (val('resist') === 'Y')     flags.push('Resistant HTN');
    if (checked('sc_aldo'))        flags.push('Primary aldosteronism workup indicated');
    if (checked('sc_pheo'))        flags.push('Pheochromocytoma workup indicated');
    if (checked('sc_renal'))       flags.push('Bilateral RAS suspected (ACE/ARB contraindicated)');
    if (checked('sc_thyroid'))     flags.push('Thyroid workup indicated');

    var lines = [];
    lines.push('CARDIOVASCULAR ASSESSMENT');
    lines.push((new Date()).toLocaleDateString('en-US',
      { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }));
    lines.push('');
    lines.push('1. Hypertension, Stage ' + stage + ', ' + control);
    lines.push('   Visit: ' + visit);
    lines.push('   BP: ' + bpDisplay);
    if (regimen.length) {
      lines.push('   Current regimen: ' + regimen.join(' + '));
    } else {
      lines.push('   Current regimen: none on file');
    }
    if (comorbids.length) {
      lines.push('   Comorbidities: ' + comorbids.join(', '));
    }
    flags.forEach(function(f) { lines.push('   Flag: ' + f); });
    lines.push('');

    lines.push('2. Hyperlipidemia, ' + (tier || 'risk tier not yet set'));
    if (risk != null) lines.push('   PREVENT 10-yr Total CVD risk: ' + risk + '%');
    if (ldl != null) {
      var diff = ldl - ldlGoal;
      var goalStatus = diff <= 0 ? 'at or below goal' : (diff + ' mg/dL above goal');
      lines.push('   LDL-C: ' + ldl + ' mg/dL (goal <' + ldlGoal + ', ' + goalStatus + ')');
    }
    if (hdl != null || tg != null || nonHdl != null) {
      var lipidBits = [];
      if (hdl != null)    lipidBits.push('HDL ' + hdl);
      if (tg != null)     lipidBits.push('TG ' + tg);
      if (nonHdl != null) lipidBits.push('Non-HDL ' + Math.round(nonHdl));
      lines.push('   ' + lipidBits.join(' | ') + ' mg/dL');
    }
    if (apoB != null) lines.push('   ApoB: ' + apoB + ' mg/dL (goal <80 high risk, <65 very-high risk)');
    if (lpa != null) {
      // lp_lpa is entered in mg/dL (>=50 mg/dL is the risk-enhancer threshold
      // used throughout the lipid plan) — not nmol/L.
      var lpaInterp = lpa >= 50 ? 'elevated, ASCVD risk enhancer'
                    : lpa >= 30 ? 'borderline elevated'
                    : 'normal';
      lines.push('   Lp(a): ' + lpa + ' mg/dL (' + lpaInterp + ')');
    }
    if (statin.drug) {
      var adq = statin.adequate === null ? 'adequacy unknown'
              : statin.adequate ? 'LDL at goal' : 'INSUFFICIENT for risk tier';
      lines.push('   Statin: ' + statin.drug + (statin.dose ? ' ' + statin.dose + 'mg' : '') +
                 ' (' + statin.intensity + ' intensity), ' + adq);
    } else {
      lines.push('   Statin: not on therapy');
    }
    lines.push('   Non-statin lipid therapy: ' + (nonStatin.length ? nonStatin.join(' + ') : 'none'));
    if (tg != null && tg >= 500) {
      lines.push('   Severe hypertriglyceridemia (TG >=500): pancreatitis risk; fenofibrate first-line');
    } else if (tg != null && tg >= 150) {
      lines.push('   Hypertriglyceridemia (TG >=150): lifestyle counseling, optimize statin first');
    }
    lines.push('');

    lines.push('3. Cardiovascular Risk Profile');
    if (tier) lines.push('   Risk category: ' + tier);
    var enhancers = [];
    [['re_fh','family hx premature ASCVD'],['re_metabolic','metabolic syndrome'],
     ['re_inflam','chronic inflammation'],['re_pcos','PCOS'],
     ['re_early_meno','early menopause'],['re_preeclampsia','hx preeclampsia'],
     ['re_gest_dm','hx gestational DM'],['re_abi','ABI <0.9'],
     ['re_south_asian','South Asian ancestry'],['re_filipino','Filipino ancestry'],
     ['re_ckm','CKM syndrome']].forEach(function(p) {
       if (checked(p[0])) enhancers.push(p[1]);
     });
    if (enhancers.length) lines.push('   Risk enhancers: ' + enhancers.join('; '));
    var cac = val('lp_cac_val');
    if (cac) lines.push('   CAC score: ' + cac + (val('lp_cac_pct') ? ' (' + val('lp_cac_pct') + 'th %ile)' : ''));
    return lines.join('\n');
  }

  /* ─────────────────────────────────────────────────────────────────────
   * Build Plan block
   * ───────────────────────────────────────────────────────────────────── */
  function buildPlan() {
    var sbp = num('sbp'), dbp = num('dbp');
    var ctx = window.cardioCalcContext || {};
    var avg14 = ctx.bpStats && ctx.bpStats.avg14;
    var stage = stageBP(sbp, dbp);
    var ldl  = num('lp_ldl');
    var ldlGoal = ldlGoalForTier();
    var statin = statinDetail(ldlGoal, ldl);
    var tg = num('lp_trig');
    var tier = lipidTierLabel();
    var addOns = lipidAddOns();
    var hasASCVD = ['lp_mi','lp_revasc','lp_cva','lp_pad_hx','lp_carotid','lp_aortic']
      .some(function(id) { return checked(id); });
    var sec = function(num, head) { return num + '. ' + head; };
    var L = [];

    L.push('PLAN');
    L.push('');

    // 1. HTN
    L.push(sec(1, 'Hypertension'));
    if (stage === 'Crisis') {
      L.push('   a. Emergent BP management. Evaluate for end-organ damage. ED transfer if hypertensive emergency.');
    } else if (stage === '2') {
      L.push('   a. Initiate or up-titrate antihypertensive therapy to two-agent regimen at adequate doses.');
    } else if (stage === '1') {
      var hasComp = ['dm','cad','stroke','afib','pad'].some(function(id) {
        var v = val(id); return v && v !== 'N' && v !== '';
      });
      if (hasComp) L.push('   a. Pharmacotherapy indicated by compelling indication (DM, CAD, stroke, etc.). Initiate or optimize.');
      else L.push('   a. Lifestyle modification trial vs initiation of pharmacotherapy based on PREVENT 10-yr risk.');
    }
    if (checked('drug_nsaid'))   L.push('   b. Discontinue or minimize NSAID use; counsel on BP elevation and renal effects.');
    if (checked('drug_ocp'))     L.push('   b. Discuss OCP/HRT alternatives if BP elevated; consider non-estrogen options.');
    if (checked('drug_stimulant')) L.push('   b. Review stimulant indication; minimize dose where possible.');
    L.push('   c. Home BP monitoring per AHA/AMA SMBP protocol. Goal <130/80.');
    L.push('   d. Recheck if >=160/100 on two readings -- call the clinic.');
    if (val('resist') === 'Y') {
      L.push('   e. Resistant HTN workup: confirm adherence, consider 24-hour ABPM, screen for primary aldosteronism (ARR), OSA, renal artery stenosis.');
    }
    var followup = stage === '2' ? '4 weeks' : (val('visit_type') === 'followup' ? '3 months' : '4-6 weeks');
    L.push('   f. Follow-up: ' + followup + '.');
    L.push('');

    // 2. Lipids
    L.push(sec(2, 'Hyperlipidemia'));
    var onPcsk9Class = addOns.pcsk9 || addOns.inclisiran;
    var curNonStatin = lipidAddOnLines();
    if (statin.drug) {
      if (statin.adequate === false) {
        L.push('   a. Up-titrate ' + statin.drug + ' (current ' + statin.intensity +
               ' intensity) toward goal LDL <' + ldlGoal + ' mg/dL.' +
               (curNonStatin.length ? ' Currently also on ' + curNonStatin.join(' + ') + '.' : ''));
        if (!addOns.ezetimibe) {
          L.push('   b. If LDL remains above goal on maximally tolerated statin, add ezetimibe 10mg daily.');
        } else {
          L.push('   b. Already on ezetimibe; LDL still above goal on statin + ezetimibe.');
        }
        if (/very.?high|vhr/.test(tier) || hasASCVD) {
          if (!onPcsk9Class) {
            L.push('   c. PCSK9 inhibitor (evolocumab or alirocumab) or inclisiran discussion if LDL remains above goal on statin' + (addOns.ezetimibe ? ' + ezetimibe' : ' + ezetimibe') + '.');
          } else {
            L.push('   c. Already on ' + (addOns.inclisiran ? 'inclisiran' : 'PCSK9 inhibitor') + '; LDL still above goal — confirm adherence/injection timing' + (!addOns.bempedoic ? ', consider adding bempedoic acid 180mg' : '') + ', and refer to lipid specialist if persistently above goal.');
          }
        }
      } else if (statin.adequate === true) {
        L.push('   a. Continue ' + statin.drug + ' (' + statin.intensity + ' intensity)' +
               (curNonStatin.length ? ' + ' + curNonStatin.join(' + ') : '') + '; LDL at goal.');
      } else {
        L.push('   a. Continue current statin therapy' +
               (curNonStatin.length ? ' + ' + curNonStatin.join(' + ') : '') + '. Recheck lipid panel to confirm adequacy.');
      }
    } else if (curNonStatin.length) {
      L.push('   a. Not on a statin; currently on ' + curNonStatin.join(' + ') + '. ' +
             (ldl != null && ldl > ldlGoal ? 'LDL above goal <' + ldlGoal + ' — reassess statin candidacy/intolerance history and escalate non-statin therapy.' : 'Continue and recheck lipid panel.'));
    } else {
      // Not on a statin: decide from the engine's BENEFIT GROUP (not a regex on the
      // tier label) so post-MI, LDL ≥190, diabetic and CAC ≥100 patients are never
      // told "lifestyle / re-evaluate in 5 years".
      var ec = lipidEngineClass();
      var g = ec ? ec.group : 0, rt = ec ? ec.riskTier : '';
      if (g === 4 || g === 2 || (g === 5 && (rt === 'cac_vhigh' || rt === 'cac_high')) || (g === 1 && rt === 'high') || /very.?high|vhr/.test(tier)) {
        L.push('   a. Initiate high-intensity statin (atorvastatin 40-80mg or rosuvastatin 20-40mg) — ' +
          (g === 4 ? 'clinical ASCVD, secondary prevention' : g === 2 ? 'LDL ≥190 mg/dL (severe hypercholesterolemia; evaluate for FH)' : g === 5 ? 'CAC ' + (rt === 'cac_vhigh' ? '≥1000' : '100-999') : 'PREVENT 10-yr risk ≥10%') +
          ' (Class 1, 2026 ACC/AHA). LDL goal <' + ldlGoal + '.');
      } else if (g === 3) {
        L.push('   a. Initiate ' + (rt === 'high' ? 'moderate-to-high' : 'moderate') + '-intensity statin (atorvastatin 10-20mg or rosuvastatin 5-10mg) — diabetes, age 40-75 (Class 1, 2026 ACC/AHA)' + (rt === 'high' ? '; high intensity reasonable with PREVENT ≥10% / multiple risk factors' : '') + '. LDL goal <' + ldlGoal + '.');
      } else if (g === 5) {
        L.push('   a. Initiate moderate-intensity statin — CAC 1-99 (subclinical atherosclerosis supports statin initiation; Class 1, 2026 ACC/AHA). LDL goal <' + ldlGoal + '.');
      } else if (g === 1 && rt === 'low_high_ldl') {
        L.push('   a. Moderate-intensity statin reasonable — LDL ≥160 mg/dL despite low 10-yr risk (Class 2a, 2026 ACC/AHA). LDL goal <' + ldlGoal + '.');
      } else if (/^hi|high/.test(tier)) {
        L.push('   a. Initiate moderate-to-high-intensity statin. LDL goal <' + ldlGoal + '.');
      } else if (/intermediate/.test(tier)) {
        L.push('   a. Shared decision-making for statin initiation (moderate intensity reasonable); consider risk-enhancing factors and CAC if available.');
      } else if (/borderline/.test(tier)) {
        L.push('   a. Statin deferred pending risk reclassification (Lp(a), hsCRP, CAC). Document shared decision-making.');
      } else if (g === 1 && rt === 'unknown') {
        L.push('   a. 10-yr PREVENT risk not calculated. Calculate before deciding on statin therapy.');
      } else {
        L.push('   a. Lifestyle modification. Re-evaluate risk in 5 years or sooner if status changes.');
      }
    }
    if (tg != null && tg >= 500) {
      L.push(addOns.fibrate
        ? '   d. Continue ' + addOns.fibrateType + ' for severe hypertriglyceridemia (TG >=500); recheck TG in 4-8 weeks. Pancreatitis risk persists until TG <500.'
        : '   d. Fenofibrate first-line for severe hypertriglyceridemia (TG >=500). Pancreatitis risk.');
    } else if (tg != null && tg >= 150 && tg < 500 && hasASCVD) {
      L.push(addOns.icosapent
        ? '   d. Continue icosapent ethyl 2g BID (REDUCE-IT eligible: TG 150-499 + established ASCVD).'
        : '   d. Icosapent ethyl 2g BID for residual ASCVD risk reduction (TG 150-499 on statin + established ASCVD, REDUCE-IT; 2026 ACC/AHA Class 2b).');
    }
    var lipidRecheck = (statin.drug && statin.adequate === false) ? '6-8 weeks' : '3-6 months';
    L.push('   e. Repeat lipid panel: ' + lipidRecheck + '.');
    L.push('');

    // 3. Lab orders today (from Lab Gap engine)
    L.push(sec(3, 'Laboratory Orders Today'));
    var gaps = [];
    if (typeof window.evaluateLabGaps === 'function') {
      try { gaps = window.evaluateLabGaps() || []; } catch (e) { gaps = []; }
    }
    if (gaps.length === 0) {
      L.push('   No lab gaps detected.');
    } else {
      var letters = 'abcdefghijklmnop';
      gaps.forEach(function(g, i) {
        var status = g.neverDrawn ? '(never drawn)' :
                     (g.daysSince != null ? '(last ' + g.daysSince + 'd ago)' : '(overdue)');
        L.push('   ' + letters[i] + '. ' + g.name + ' ' + status + ' -- ' + g.reason);
      });
    }
    L.push('');

    // 4. CV risk
    L.push(sec(4, 'Cardiovascular Risk'));
    var ctxLast = ctx.everDrawn || {};
    // A value typed into the form counts as drawn — consistent with the
    // "Laboratory Orders Today" section and the results-column lab box.
    if (!ctxLast.lpa && !val('lp_lpa')) {
      L.push('   a. Lp(a) once-in-lifetime per 2026 ACC/AHA. Order today.');
    }
    if (!ctxLast.hsCRP && !val('lp_hscrp') && /borderline|intermediate/.test(tier)) {
      L.push('   b. hsCRP for borderline/intermediate-risk reclassification.');
    }
    if (/borderline|intermediate/.test(tier) && !val('lp_cac_val')) {
      L.push('   c. CAC score referral for risk reclassification (decision uncertain).');
    }
    var risk = num('htn_prevent_input') != null ? num('htn_prevent_input') : num('lp_pce');
    if (risk != null) {
      L.push('   d. Document PREVENT 10-yr risk ' + risk + '% in problem list.');
    }
    L.push('');

    // 5. Referrals
    var refs = [];
    var egfr = num('egfr');
    if (egfr != null && egfr < 30) refs.push('Nephrology -- eGFR ' + egfr);
    if (checked('sc_aldo') || checked('sc_pheo')) refs.push('Endocrinology -- secondary HTN workup');
    if (val('resist') === 'Y') refs.push('Cardiology -- resistant HTN');
    if (val('osa') === 'N' && val('resist') === 'Y') refs.push('Sleep medicine -- OSA suspected');
    if (refs.length) {
      L.push(sec(5, 'Referrals'));
      refs.forEach(function(r) { L.push('   - ' + r); });
      L.push('');
    }

    // 6. Follow-up
    L.push(sec(refs.length ? 6 : 5, 'Follow-Up'));
    L.push('   Interval: ' + followup + '.');
    L.push('   After-visit MyChart summary: see attached.');

    return L.join('\n');
  }

  /* ─────────────────────────────────────────────────────────────────────
   * Public API
   * ───────────────────────────────────────────────────────────────────── */
  window.generateAP = function() {
    var assessment = buildAssessment();
    var plan = buildPlan();
    var labOrdersOnly = (function() {
      // The split drops the leading "3." but keeps " Laboratory Orders Today\n…",
      // so re-adding the full heading duplicated it. Restore only the number.
      var section = plan.split(/\n3\./)[1] || '';
      var trimmed = section.split(/\n4\./)[0] || section;
      return ('3.' + trimmed).trim();
    })();
    return {
      assessment: assessment,
      plan: plan,
      full: assessment + '\n\n' + plan,
      labOrdersOnly: labOrdersOnly,
    };
  };

  function copyToClipboard(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      return true;
    } catch (e) {
      console.warn('Copy failed:', e && e.message);
      return false;
    }
  }
  window.cardioCalcCopy = copyToClipboard;

  /* ─────────────────────────────────────────────────────────────────────
   * Render the A&P UI section + buttons
   * ───────────────────────────────────────────────────────────────────── */
  window.renderAPSection = function() {
    var container = document.getElementById('cardioCalcAPSection');
    if (!container) return;
    container.innerHTML =
      '<h3>Assessment &amp; Plan Generator</h3>' +
      '<div class="cc-ap-buttons">' +
        '<button type="button" onclick="cardioCalcGenerateAP()">Generate A&amp;P Note</button>' +
        '<button type="button" class="cc-secondary" onclick="cardioCalcCopyAP(\'full\')">Copy Full A&amp;P</button>' +
        '<button type="button" class="cc-secondary" onclick="cardioCalcCopyAP(\'assessment\')">Copy Assessment Only</button>' +
        '<button type="button" class="cc-secondary" onclick="cardioCalcCopyAP(\'plan\')">Copy Plan Only</button>' +
        '<button type="button" class="cc-secondary" onclick="cardioCalcCopyAP(\'labOrdersOnly\')">Copy Lab Orders Only</button>' +
      '</div>' +
      '<pre class="cc-ap-output" id="cardioCalcAPOutput">Click "Generate A&amp;P Note" to render the assessment and plan.</pre>';
  };

  window.cardioCalcGenerateAP = function() {
    var ap = window.generateAP();
    window._cardioCalcLastAP = ap;
    var out = document.getElementById('cardioCalcAPOutput');
    if (out) out.textContent = ap.full;
  };

  window.cardioCalcCopyAP = function(which) {
    var ap = window._cardioCalcLastAP || window.generateAP();
    window._cardioCalcLastAP = ap;
    var text = ap[which] || ap.full;
    if (copyToClipboard(text)) {
      var out = document.getElementById('cardioCalcAPOutput');
      if (out) {
        var prior = out.style.borderColor;
        out.style.borderColor = '#10B981';
        setTimeout(function() { out.style.borderColor = prior; }, 600);
      }
    }
  };

})();
