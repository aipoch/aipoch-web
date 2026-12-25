'use client'

import { useEffect, useRef } from 'react'
import { questions } from './faq-data'
import styles from './pricing.module.css'

export function PricingFaq() {
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = list.current
    if (!element) return
    // Reserve the tallest answer so switching questions keeps the closing section in place.
    const measure = () => {
      const closedHeight = Array.from(element.querySelectorAll('summary')).reduce(
        (height, summary) => height + summary.getBoundingClientRect().height + 1,
        1
      )
      const answerHeight = Math.max(
        ...Array.from(element.querySelectorAll('p'), (answer) => answer.offsetHeight)
      )
      element.style.minHeight = `${closedHeight + answerHeight}px`
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [])

  return (
    <section className={styles.faq}>
      <h2>
        Questions,
        <br />
        answered.
      </h2>
      <div ref={list}>
        {questions.map(({ question, answer }) => (
          <details name="pricing-faq" key={question}>
            <summary>{question}</summary>
            <p>{answer}</p>
          </details>
        ))}
      </div>
    </section>
  )
}
