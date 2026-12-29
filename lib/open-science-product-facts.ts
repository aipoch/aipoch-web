/** Release fallback snapshot, verified against the published v1.0.3 source on 2026-10-27.
 * https://github.com/aipoch/open-science/tree/97ba68ee315ccf760f7e44462c088856c2598a6b
 * The connector count uses the published v1.0.5 source, verified on 2026-10-29.
 * https://github.com/aipoch/open-science/tree/b664635320b595cc8624a9ddc39e608149b86141
 * Built-in Skills count excludes internal entries in v1.4.7 (verified 2026-12-25).
 * https://github.com/aipoch/open-science/blob/e7efccfbd6b505a7d5da9d72d5d1f4ab685b644e/resources/skills/manifest.json
 * Agent framework count uses the published v1.0.7 release.
 * https://github.com/aipoch/open-science/releases/tag/v1.0.7
 * Marketplace counts are dated catalog snapshots; do not add them to bundled resources.
 */
export const openScienceProductFacts = {
  releaseVersion: 'v1.0.3',
  releaseDate: '2026-10-26',
  releaseLabel: 'Oct 26, 2026',
  builtInConnectors: 48,
  builtInSkills: 27,
  marketplaceSkills: 525, // Official source, verified 2026-12-25.
  providerPresets: 25,
  agentFrameworks: 5
} as const
