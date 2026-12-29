'use client'

import { MousePointer2 } from 'lucide-react'
import { useInView } from 'motion/react'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'

export type PointerStep = [time: number, x: number, y: number, opacity?: number]

// Only re-render the illustrated UI when its text or controls change. The pointer
// interpolates separately so the tables don't need to render on every frame.
export function useTimeline(steps: number[], duration: number, still: number) {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref)
  const [time, setTime] = useState(0)
  const [reduced, setReduced] = useState(false)

  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduced(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  const playing = inView && !reduced
  useEffect(() => {
    if (!playing) return
    let timer: ReturnType<typeof setTimeout>
    const start = performance.now()
    function tick() {
      const elapsed = (performance.now() - start) % duration
      const next = steps.find((step) => step > elapsed) ?? duration
      setTime(elapsed)
      timer = setTimeout(tick, Math.ceil(next - elapsed))
    }
    tick()
    return () => clearTimeout(timer)
  }, [playing, steps, duration])

  return { ref, playing, reduced, duration, time: reduced ? still : time }
}

export function DemoFrame({
  label,
  width,
  height,
  children,
  pointer,
  timeline
}: {
  label: string
  width: number
  height: number
  children: ReactNode
  pointer?: PointerStep[]
  timeline: ReturnType<typeof useTimeline>
}) {
  const frame = useRef<HTMLDivElement>(null)
  const cursor = useRef<SVGSVGElement>(null)
  const { playing, duration, reduced } = timeline

  useLayoutEffect(() => {
    const canvas = frame.current
    const host = canvas?.parentElement
    if (!canvas || !host) return
    const fit = () => {
      const scale = host.clientWidth / width
      // Paint the perspective-transformed hero at twice its display resolution.
      if (width === 1440 && CSS.supports('zoom', '1')) {
        canvas.style.zoom = String(scale * 2)
        canvas.style.transform = 'scale(0.5)'
      } else {
        canvas.style.transform = `scale(${scale})`
      }
    }
    fit()
    const resize = new ResizeObserver(fit)
    resize.observe(host)
    return () => resize.disconnect()
  }, [width])

  useEffect(() => {
    if (!pointer || !playing || !cursor.current) return
    const animation = cursor.current.animate(
      pointer.map(([time, x, y, opacity = 1]) => ({
        transform: `translate(${x}px, ${y}px)`,
        opacity,
        offset: time / duration,
        easing: 'ease-in-out'
      })),
      { duration, iterations: Infinity }
    )
    return () => animation.cancel()
  }, [playing, duration, pointer])

  return (
    <div
      role="img"
      aria-label={label}
      className="relative w-full overflow-hidden text-left text-[#171717]"
      style={{ aspectRatio: `${width}/${height}` }}
    >
      <div
        ref={frame}
        inert
        className="absolute top-0 left-0 origin-top-left text-[13px] leading-5 motion-reduce:**:transition-none"
        style={{ width, height }}
      >
        {children}
        {pointer && !reduced && (
          <MousePointer2
            ref={cursor}
            className="absolute top-0 left-0 z-10 size-7 fill-[#171717] text-white opacity-0 drop-shadow-sm"
          />
        )}
      </div>
    </div>
  )
}

export function DemoAction({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-9 shrink-0 items-center justify-center gap-2 bg-[#171717] px-4 font-medium text-white">
      {children}
    </span>
  )
}
