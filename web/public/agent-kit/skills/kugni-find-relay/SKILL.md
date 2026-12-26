---
name: kugni-find-relay
description: Use KUGNI public snapshots to find AI API relay candidates by model ecosystem and payment requirements.
---

# Find API relay candidates with KUGNI

Use https://www.kugni.com/data/v1/stations.json to filter currently published directory records and https://www.kugni.com/data/v1/models.json to interpret ecosystem names. The models document also provides a catalog of published exact model profiles. These read-only documents are generated from current public data with a short cache; filter their items locally. A model ecosystem does not prove that a provider currently supports a specific model ID.

Keep the user's model, payment and budget requirements. Present matching candidates with the supplied KUGNI url, per-record sourceDate and updatedAt, document dataAsOf and source attribution. Use sourceAvailabilityPercent and sourceLatencyMs only as dated source metrics. The metadata export does not calculate a test score; null means unknown. Consult the specific HTML detail page for approved public test evidence and its actual sample scope.

When prices matter, read https://www.kugni.com/data/v1/pricing.json. Its rows preserve original text and units. Do not infer Token prices from a multiplier, invent missing currency/units, or rank incomparable prices as the cheapest. Explain missing evidence and link to the station's public pricing for confirmation.

Do not request API keys, create accounts, recharge, run paid tests or add referral parameters as part of this lookup.
