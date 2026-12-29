'use client'

import Link from 'next/link'
import { useState } from 'react'
import styles from './pricing.module.css'

const groups = [
  {
    name: 'Your research workspace',
    features: [
      ['Open-Science desktop', true, true],
      ['Agents, Skills & Connectors', true, true],
      ['Python & R execution', true, true],
      ['.science package import & export', true, true]
    ]
  },
  {
    name: 'Your organization',
    features: [
      ['Model configuration', 'Self-managed', 'Managed by your Team'],
      ['Member & seat management', false, true],
      ['Device authorization', false, true],
      ['Organization & member quotas', false, true],
      ['Organization research library', false, true],
      ['Deployment & technical support', 'Documentation & community', 'Scoped to your agreement']
    ]
  }
] as const

function FeatureValue({ value }: { value: boolean | string }) {
  if (typeof value === 'string') return <td>{value}</td>
  return (
    <td>
      <span className="sr-only">{value ? 'Included' : 'Not included'}</span>
      <span aria-hidden="true" className={value ? styles.check : undefined}>
        {value ? '✓' : '—'}
      </span>
    </td>
  )
}

export function Comparison() {
  const [differences, setDifferences] = useState(false)
  const tables = groups.map(({ name, features }) => ({
    name,
    rows: features.filter(([, individual, enterprise]) => !differences || individual !== enterprise)
  }))
  const count = tables.reduce((total, { rows }) => total + rows.length, 0)

  return (
    <section id="compare" className={styles.compare} aria-labelledby="compare-title">
      <div className={styles.heading}>
        <h2 id="compare-title">Compare Individual and Enterprise plans</h2>
        <p>
          The same Open-Science workbench.
          <br />A different way to organize your team.
        </p>
      </div>
      <button
        className={styles.filter}
        type="button"
        aria-pressed={differences}
        aria-controls="plan-comparison"
        onClick={() => setDifferences(!differences)}
      >
        <span aria-hidden="true" />
        Show differences only
      </button>
      <div id="plan-comparison" className="col-span-full">
        <div className="sr-only" role="status">
          {differences ? `Showing ${count} differences.` : `Showing all ${count} features.`}
        </div>
        <p className="mb-[13px] text-xs leading-[18px] font-medium text-[#6b6b66]">
          What’s included
        </p>
        {tables.map(
          ({ name, rows }) =>
            rows.length > 0 && (
              <table key={name} aria-label={name}>
                <thead>
                  <tr>
                    <th scope="col">{name}</th>
                    <th scope="col">Individual</th>
                    <th scope="col">Enterprise</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([label, individual, enterprise]) => (
                    <tr key={label}>
                      <th scope="row">{label}</th>
                      <FeatureValue value={individual} />
                      <FeatureValue value={enterprise} />
                    </tr>
                  ))}
                </tbody>
              </table>
            )
        )}
        <p className="mt-[26px] text-xs text-[#6b6b66]">
          Team Skill and Specialist markets, managed MCP services and expanded notebook features are
          planned.{' '}
          <Link
            href="/enterprise#workspace"
            className="underline underline-offset-4 hover:text-black"
          >
            Explore the current Team capabilities
          </Link>
          .
        </p>
      </div>
    </section>
  )
}
