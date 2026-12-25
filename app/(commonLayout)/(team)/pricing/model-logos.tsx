'use client'

import { Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { providers } from '../../components/model-providers'
import styles from './pricing.module.css'

export function ModelLogos() {
  const viewport = useRef<HTMLDivElement>(null)
  const [paused, setPaused] = useState(false)
  const [copies, setCopies] = useState(2)

  useEffect(() => {
    const container = viewport.current
    const group = container?.querySelector('ul')
    if (!container || !group) return
    const fit = () => {
      const width = group.getBoundingClientRect().width
      if (!width) return
      setCopies(1 + Math.ceil(container.clientWidth / width))
      container.style.setProperty('--distance', `-${width}px`)
      container.style.setProperty('--duration', `${width / 17.4}s`)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(container)
    observer.observe(group)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={viewport} className={styles.logos}>
      <button
        type="button"
        aria-label={paused ? 'Resume model logos' : 'Pause model logos'}
        onClick={() => setPaused(!paused)}
      >
        {paused ? <Play size={16} /> : <Pause size={16} />}
      </button>
      <div className={styles.track} style={{ animationPlayState: paused ? 'paused' : 'running' }}>
        {Array.from({ length: copies }, (_, copy) => (
          <ul
            key={copy}
            aria-label={copy === 0 ? 'Model providers' : undefined}
            aria-hidden={copy > 0}
          >
            {providers.map(([name, icon]) => (
              <li key={icon}>
                {/* biome-ignore lint/performance/noImgElement: Reuse the homepage's monochrome SVG marks. */}
                <img
                  src={`/figma/landing/provider-${icon}.svg`}
                  alt={name}
                  width={44}
                  height={44}
                  draggable={false}
                />
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  )
}
