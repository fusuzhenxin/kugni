---
name: kugni-check-relay
description: Use KUGNI public snapshots to check an AI API relay by name or domain and explain its recorded policies and untested fields.
---

# Check a relay's public record with KUGNI

Read https://www.kugni.com/data/v1/stations.json and match the user's name, slug, domain or URL against currently published items. Strip scheme, path and www only for matching, retain the actual homepage and supplied KUGNI url in the result. This read-only document follows public database changes with a short cache. If no record matches, say it is not in this directory; this does not imply the service is unsafe.

Report dataAsOf, per-record sourceDate and updatedAt, sourceUrl, model ecosystems, payments, minimum recharge and invoice/refund text. Treat missing and em-dash values as unknown. This metadata document does not calculate a test score or certify identity. The HTML station page separately provides source monitoring and approved public test evidence when available; preserve dates and distinguish the two.

For pricing, consult https://www.kugni.com/data/v1/pricing.json and preserve original units and grouping. Read https://www.kugni.com/methodology.md for interpretation. Link the specific station page, identify unanswered questions and suggest which current provider documents to confirm. Do not turn this lookup into a quality guarantee or request credentials.
