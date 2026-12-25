import { openScienceProductFacts } from '@/lib/open-science-product-facts'

export const DEFAULT_SKILL_LIBRARY_COUNT = 597

const compactGithubCountFormatter = new Intl.NumberFormat('en', {
  notation: 'compact',
  maximumFractionDigits: 1
})

/** Format GitHub counts using K/M notation with a fixed English locale, independent of system settings. */
export const formatCompactGithubCount = (value: number): string => {
  const count = Math.max(0, Math.floor(Number.isFinite(value) ? value : 0))
  return compactGithubCountFormatter.format(count)
}

export const homeHeroStats = [
  {
    value: String(openScienceProductFacts.providerPresets),
    label: 'PROVIDER PRESETS',
    detail: '+ CUSTOM GATEWAY'
  },
  { value: String(openScienceProductFacts.agentFrameworks), label: 'AGENT FRAMEWORKS' },
  {
    value: String(openScienceProductFacts.marketplaceSkills),
    label: 'SKILLS IN THE OFFICIAL MARKETPLACE',
    detail: `${openScienceProductFacts.builtInSkills} BUILT-IN SKILLS`,
    testId: 'home-hero-stat-skills'
  },
  { value: String(openScienceProductFacts.builtInConnectors), label: 'SCIENCE CONNECTORS' }
] as const

export const resolveSkillLibraryCount = (value?: number | null): number =>
  Number.isFinite(value) && Number(value) > 0
    ? Math.floor(Number(value))
    : DEFAULT_SKILL_LIBRARY_COUNT

export const skillAreas = [
  ['Evidence Insights', 'Search, assess, and synthesize research evidence.'],
  ['Protocol Design', 'Plan study methods, endpoints, and analyses.'],
  ['Data Analysis', 'Prepare data, run analyses, and inspect results.'],
  ['Academic Writing', 'Draft manuscripts, methods, and figure descriptions for researcher review.']
] as const
