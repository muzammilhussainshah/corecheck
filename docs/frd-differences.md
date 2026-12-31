# Differences from the FRD

For the client's approval (REL-007). Everything else in FRD v1.0 is built as
written. Requirements the FRD itself leaves out of the first release are not
listed.

| FRD | What CoreCheck does | Why | Agreed |
| --- | --- | --- | --- |
| RPT-002 report scope by team and discipline | Reports are limited to the user's sites, and can be filtered by discipline where the report shows it | The lists and dashboard work this way, so their figures always agree | |
| NFR-007 upload scanning | Files are checked by content, size and, for PDFs, scripts and launch actions. There is no antivirus service. A password-protected PDF can only be partly checked | The FRD allows "scanned or validated" | |
| MOB offline sync | Work is sent while the app is open, not while it is closed | Reliable on both iOS and Android | |
| RPT-005 exports | At most 20,000 rows for Excel and CSV and 2,000 for PDF; longer reports ask for a filter. The Checks and Defects list exports stop at 5,000 rows, the Plant list at 10,000 | Protects the server's memory | |
| AUD-003 audit export | Excel and CSV, not PDF | Before and after values do not fit a page | |
| DFW-011 reopening a Defect | Managers and Admins only | Appendix C, which the text contradicts | |
| Appendix B plant types on a template | Left empty means every plant type | Safer than a template that silently applies to none | |
| AUD-005 retention period | Counted from when a record was finished (completed, closed, archived or replaced), not from when it was first saved | A Defect open for years would otherwise leave the lists the day it closed | |
| ADM-002 organisation settings | Admins see the organisation's details, time zone and licence; CoreCheck staff change them | IAD-002 has CoreCheck staff set them | |
| AUD-006 cold storage | Old records are marked and set aside in the same database | Keeps their history, files and links whole | |
