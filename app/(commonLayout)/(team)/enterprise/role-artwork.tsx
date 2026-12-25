'use client'

import { type ReactNode, useState } from 'react'
import styles from './enterprise.module.css'

export function RoleArtwork({ title, children }: { title: string; children: ReactNode }) {
  const [inspect, setInspect] = useState(false)
  return (
    <button
      type="button"
      aria-label={`Inspect illustration for ${title}`}
      aria-pressed={inspect}
      className={styles.art}
      onClick={() => setInspect(!inspect)}
      onBlur={() => setInspect(false)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setInspect(false)
      }}
    >
      {children}
    </button>
  )
}
