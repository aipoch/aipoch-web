'use client'

import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { Separator } from '@/components/ui/separator'
import styles from './case-detail-attachments.module.css'

const minHeight = 48
const maxHeight = () => Math.max(minHeight, Math.floor(window.innerHeight * 0.75))

export function ResizableAttachmentList({ children }: { children: ReactNode }) {
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  const drag = useRef<{ pointerId: number; y: number; height: number } | null>(null)
  const [height, setHeight] = useState<number>()
  const [range, setRange] = useState({ current: minHeight, max: minHeight })

  useEffect(() => {
    const element = list.current
    if (!element) return
    const measure = () => setRange({ current: element.offsetHeight, max: maxHeight() })
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])

  const resize = (next: number) => setHeight(Math.max(minHeight, Math.min(next, maxHeight())))

  return (
    <>
      <div
        ref={list}
        id={id}
        className={styles.list}
        data-auto-size={height === undefined}
        style={{ height }}
      >
        {children}
      </div>
      <Separator
        decorative={false}
        tabIndex={0}
        aria-label="Resize attachment list height"
        aria-orientation="horizontal"
        aria-controls={id}
        aria-valuemin={minHeight}
        aria-valuemax={range.max}
        aria-valuenow={range.current}
        aria-valuetext={`${range.current} pixels`}
        className={styles.heightHandle}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0 || !list.current) return
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = {
            pointerId: event.pointerId,
            y: event.clientY,
            height: list.current.offsetHeight
          }
        }}
        onPointerMove={(event) => {
          const start = drag.current
          if (start?.pointerId === event.pointerId) resize(start.height + event.clientY - start.y)
        }}
        onLostPointerCapture={() => {
          drag.current = null
        }}
        onKeyDown={(event) => {
          const current = list.current?.offsetHeight
          if (current === undefined) return
          switch (event.key) {
            case 'ArrowUp':
              resize(current - 24)
              break
            case 'ArrowDown':
              resize(current + 24)
              break
            case 'Home':
              resize(minHeight)
              break
            case 'End':
              resize(maxHeight())
              break
            default:
              return
          }
          event.preventDefault()
        }}
      />
    </>
  )
}
