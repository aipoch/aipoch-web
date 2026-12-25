'use client'

import {
  Building2,
  FolderOpen,
  House,
  KeyRound,
  Layers,
  Monitor,
  Power,
  RefreshCcw,
  UserRound
} from 'lucide-react'
import { useEffect, useRef } from 'react'
import { OpenScienceLogoIcon } from '@/components/svg-icons/open-science-logo-icon'
import { DemoAction, DemoFrame, type PointerStep, useTimeline } from './demo-frame'
import styles from './enterprise.module.css'

const members = [
  ['Alex Lee', 'AL', '#d6e3e7', 'Active'],
  ['Maya Patel', 'MP', '#e9e7df', 'Active'],
  ['Noah Chen', 'NC', '#faf1cd', 'Pending'],
  ['Eva Rossi', 'ER', '#e2eaee', 'Not provisioned']
] as const

const statusStyles = {
  Assigned: 'bg-[#e9f5ee] text-[#207a4b]',
  Unassigned: 'bg-[#ececeb] text-[#61615c]',
  Active: 'bg-[#e9f5ee] text-[#207a4b]',
  Pending: 'bg-[#fdf0e7] text-[#915600]',
  'Not provisioned': 'bg-[#ececeb] text-[#61615c]'
}

function Badge({ status }: { status: keyof typeof statusStyles }) {
  return <span className={`w-fit rounded px-2 py-0.5 ${statusStyles[status]}`}>{status}</span>
}

function MemberTable({
  assigned,
  busy,
  hero = false
}: {
  assigned: boolean
  busy: boolean
  hero?: boolean
}) {
  const row = 'grid grid-cols-[268px_139px_218px_126px_1fr] items-center px-4'
  return (
    <>
      <div className="h-[164px] rounded-lg bg-white px-6 pt-5">
        <div className="text-xl font-semibold">Seat usage</div>
        <div className="text-[#61615c]">
          Creating a member does not use a seat. Administrators also need a seat to use the client.
        </div>
        <div className="mt-6 flex justify-between text-sm font-medium">
          <span>{assigned ? 4 : 3} of 12 seats assigned</span>
          <span className="text-[#61615c]">{assigned ? 8 : 9} seats available</span>
        </div>
        <div className="mt-3 h-1.5 rounded-full bg-[#e7e5de]">
          <div
            className="h-full rounded-full bg-[#edb732] transition-[width] duration-800"
            style={{ width: assigned ? '33.33%' : '25%' }}
          />
        </div>
      </div>
      {hero && (
        <div className="my-5 ml-6 flex items-center justify-between">
          <div>
            <div className="text-xl font-semibold">Organisation members</div>
            <div className="mt-1 text-[#61615c]">4 members</div>
          </div>
          <DemoAction>Create member</DemoAction>
        </div>
      )}
      <div className="mx-6 mt-5">
        <div className={`${row} h-[38px] bg-[#f4f3ef] text-xs font-medium text-[#61615c]`}>
          <span>Member</span>
          <span>Seat</span>
          <span>Model access</span>
          <span>Inference token</span>
          <span>Actions</span>
        </div>
        {members.map(([name, initials, color, token]) => {
          const available = initials === 'ER'
          const hasSeat = !available || assigned
          return (
            <div key={name} className={`${row} h-[68px] border-b border-black/5 last:border-none`}>
              <div className="flex items-center gap-3">
                <div
                  className="grid size-[34px] place-items-center rounded-full text-[11px] font-semibold"
                  style={{ backgroundColor: color }}
                >
                  {initials}
                </div>
                <div>
                  <div className="text-sm font-semibold">{name}</div>
                  <div className="text-xs text-[#61615c]">
                    {name.toLowerCase().replace(' ', '.')} ·{' '}
                    {initials === 'AL' ? 'Organisation admin' : 'Member'}
                  </div>
                </div>
              </div>
              <Badge status={hasSeat ? 'Assigned' : 'Unassigned'} />
              {available ? (
                <span className="text-[#61615c]">No model assigned</span>
              ) : (
                <span>
                  Research Assistant A{' '}
                  <span className="ml-1 rounded-sm bg-[#e0e7ea] px-1.5 py-0.5 text-[10px]">
                    Default
                  </span>
                </span>
              )}
              <Badge status={token} />
              <div className="flex items-center justify-between text-xs font-medium [&>span]:flex [&>span]:items-center [&>span]:gap-1 [&_svg]:size-3.5">
                <span>
                  <UserRound />
                  {hasSeat ? 'Reclaim seat' : busy ? 'Assigning…' : 'Assign seat'}
                </span>
                <span>
                  <Layers />
                  Edit models
                </span>
                <span>
                  <KeyRound />
                  Token
                </span>
              </div>
            </div>
          )
        })}
      </div>
    </>
  )
}

function Sidebar() {
  return (
    <div className="flex h-full flex-col bg-[#eeede9] px-6 pt-6 pb-10 text-[#61615c] [&>div]:flex [&>div]:items-center [&>div]:gap-2 [&>div]:py-2 [&_svg]:size-4">
      <div className="font-mono text-[16px] text-black">
        <OpenScienceLogoIcon />
        Open-Science
      </div>
      <span className="ml-6">Team</span>
      <span className="mb-1 mt-7 font-mono text-[10px] tracking-widest">ORGANISATION</span>
      <div>
        <Building2 />
        Organisation licence
      </div>
      <div className="-mx-1 rounded bg-[#f7f7f5] px-1 font-semibold text-black">
        <UserRound />
        Members &amp; seats
      </div>
      <div>
        <FolderOpen />
        Organisation cases
      </div>
      <span className="mb-1 mt-7 font-mono text-[10px] tracking-widest">ACCOUNT</span>
      <div>
        <Monitor />
        Personal devices
      </div>
      <div className="mt-auto">
        <span className="grid size-9 place-items-center rounded bg-[#d8d5cc] text-base font-bold">
          A
        </span>
        <span className="text-[11px]">
          <strong className="block text-sm text-black">Admin</strong>Organisation administrator
        </span>
      </div>
      <div className="mt-2 font-semibold text-black">
        <Power />
        Sign out
      </div>
    </div>
  )
}

const heroSteps = [2400, 3500, 10600]
const seatSteps = [4000, 5050]
const seatPointer: PointerStep[] = [
  [0, 1030, 490, 0],
  [1700, 1030, 490, 0],
  [2600, 860, 496],
  [4700, 860, 496],
  [5400, 940, 510, 0],
  [11500, 940, 510, 0]
]

export function HeroDemo() {
  const timeline = useTimeline(heroSteps, 12000, 6500)
  const screen = useRef<HTMLDivElement>(null)
  const { time, reduced, ref } = timeline
  useEffect(() => {
    const stage = ref.current
    const card = screen.current
    if (!stage || !card || reduced) return
    let x = 0
    let y = 0
    const draw = () => {
      const progress = Math.min(
        1,
        Math.max(0, (innerHeight - stage.getBoundingClientRect().top) / (innerHeight * 0.82))
      )
      const angle = 32 * (1 - progress * progress * (3 - 2 * progress))
      card.style.transform = `rotateX(${angle - y * 10}deg) rotateY(${x * 14}deg)`
    }
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      const bounds = stage.getBoundingClientRect()
      x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1
      y = ((event.clientY - bounds.top) / bounds.height) * 2 - 1
      draw()
    }
    const reset = () => {
      x = y = 0
      draw()
    }
    draw()
    stage.addEventListener('pointermove', move)
    stage.addEventListener('pointerleave', reset)
    window.addEventListener('resize', draw)
    window.addEventListener('scroll', draw, { passive: true })
    return () => {
      stage.removeEventListener('pointermove', move)
      stage.removeEventListener('pointerleave', reset)
      window.removeEventListener('resize', draw)
      window.removeEventListener('scroll', draw)
      card.style.transform = ''
    }
  }, [reduced, ref])

  return (
    <div className={styles.stage} ref={ref}>
      <div ref={screen} className={styles.screen}>
        <DemoFrame
          label="Open-Science Team: assigning a member seat in the admin interface"
          width={1440}
          height={780}
          timeline={timeline}
        >
          <div className="grid h-full grid-cols-[224px_1fr]">
            <Sidebar />
            <div className="pt-5 pl-9 pr-16">
              <div className="mb-12 flex items-center gap-4 font-medium">
                <span className="text-[#61615c]">Organisation</span> / Members &amp; seats
                <span className="ml-auto flex items-center gap-2">
                  <House size={16} />
                  Back to home
                </span>
              </div>
              <div className="flex items-center justify-between">
                <div className="text-[30px] leading-9 font-semibold tracking-tight">
                  Members &amp; seats
                </div>
                <DemoAction>
                  <RefreshCcw size={14} />
                  Refresh
                </DemoAction>
              </div>
              <div className="my-4 text-sm text-[#61615c]">
                Create members and manage seats, model access and inference tokens.
              </div>
              <div className="w-[1089px]">
                <MemberTable
                  hero
                  assigned={time >= 3500 && time < 10600}
                  busy={time >= 2400 && time < 3500}
                />
              </div>
            </div>
          </div>
        </DemoFrame>
      </div>
    </div>
  )
}

export function SeatDemo() {
  const timeline = useTimeline(seatSteps, 11500, 7200)
  return (
    <div ref={timeline.ref}>
      <DemoFrame
        label="Animated demonstration: Members & seats"
        width={1140}
        height={554}
        timeline={timeline}
        pointer={seatPointer}
      >
        <div className="mx-6 mt-9 h-[510px] rounded-lg bg-white">
          <MemberTable assigned={timeline.time >= 5050} busy={timeline.time >= 4000} />
        </div>
      </DemoFrame>
    </div>
  )
}
