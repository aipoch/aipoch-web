import type { ReactNode } from 'react'
import { DemoProvider } from './demo-dialog'
import styles from './team.module.css'

export function TeamPage({ children }: { children: ReactNode }) {
  return (
    <main id="main" className={styles.page}>
      <DemoProvider>{children}</DemoProvider>
    </main>
  )
}

export function Closing({
  label,
  title,
  description,
  children
}: {
  label: string
  title: ReactNode
  description: string
  children: ReactNode
}) {
  return (
    <section className={styles.closing}>
      <div className={styles.eyebrow}>{label}</div>
      <h2>{title}</h2>
      <p>{description}</p>
      <div className={styles.actions}>{children}</div>
    </section>
  )
}
