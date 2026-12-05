# Security policy

## Reporting
Email marcin.ufniarz@savvyworker.com. Do not open a public issue for a security finding.

## Scope
`firestore.rules` is the security boundary; see `tests/rules/`. v1 deliberately
collects no adopter or applicant personal data. The sole PII is photo-consent
records, stored admin-only in `catalogue_private`.
