# PreventCVD

A lipid and blood pressure decision support tool for primary care. It runs in a browser on its own, or launches inside an EHR through SMART on FHIR.

Built by Fardows Salim, MD, a family and obesity medicine physician and Epic Physician Builder, using Claude Code.

## The problem

Deciding on a statin means pulling together the lipid panel, PREVENT risk, ASCVD history, diabetes, kidney function, calcium score and current medications. That information sits in different parts of the chart, and visits are short. This tool puts it in one place and drafts the plan.

## What the lipid module does

- Sorts the patient into a management group from the 2026 ACC/AHA dyslipidemia guideline
- Sets LDL-C, non-HDL-C and ApoB goals for that group
- Recommends statin intensity, then add-on therapy if LDL-C stays above goal
- Handles statin intolerance, high triglycerides and calcium score results
- Lists labs that were not entered, such as Lp(a)
- Drafts an assessment and plan, and a plain-language summary for the patient

The hypertension module covers staging, drug selection and lab safety checks before a dose increase.

## Try it

Serve the folder and open it in a browser:

    python3 -m http.server 8000

Then go to http://localhost:8000. Use made-up patients only.

To launch from an EHR sandbox, register your own app with the vendor and set `clientId` in `index.html`. No client ID is included here.

## A bug worth describing

Clicking directly on the "Prior MI" checkbox toggled it twice, so it ended up unchecked. A patient with a past heart attack was then treated as primary prevention. Clicking the label worked, which is why it went unnoticed.

The fix handles both kinds of click. It was tested on every row checkbox in the tool, by box and by label. A related fix stops a blank PREVENT score from being read as low risk.

## Still working on

- Lipid-only visits still print an empty hypertension section in the note
- The lipid and hypertension modules share one large HTML file and should be split
- Automated tests need to be added to this repository

## Not for clinical use as is

This is a demonstration. It has not been cleared by the FDA and does not replace clinical judgment.

## License

Personal, non-commercial use only. For commercial or organizational use, contact me first by opening an issue on this repository. See [LICENSE](LICENSE). Third-party files keep their own licenses, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Copyright (c) 2026 Fardows Salim, MD / Sparx Foundation.
