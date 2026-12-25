'use client'

import { Check } from 'lucide-react'
import { DemoAction, DemoFrame, type PointerStep, useTimeline } from './demo-frame'

const steps = [
  2400,
  4200,
  5400,
  6900,
  8600,
  9800,
  ...Array.from({ length: 8 }, (_, index) => 10300 + index * 110),
  11900,
  12800,
  ...Array.from({ length: 23 }, (_, index) => 14100 + index * 50),
  16700
]

const pointer: PointerStep[] = [
  [0, 300, 386, 0],
  [900, 300, 430, 0],
  [1850, 72, 298],
  [2400, 72, 298],
  [3400, 960, 444],
  [4200, 960, 444],
  [5700, 1000, 470, 0],
  [8600, 950, 430, 0],
  [9800, 760, 214],
  [10500, 760, 214, 0],
  [11700, 930, 408, 0],
  [12500, 930, 408],
  [12800, 930, 408],
  [14100, 970, 470, 0],
  [18500, 970, 470, 0]
]

function ModelList({ selected, saving }: { selected: boolean; saving: boolean }) {
  const row = 'grid grid-cols-[30px_244px_178px_212px_132px_1fr] items-center px-3.5'
  return (
    <div className="relative h-[452px] rounded-lg bg-white px-6 py-5">
      <div className="absolute top-6 right-6 w-[220px] text-[17px] font-medium">
        {selected ? 2 : 1} of 3 allowed
        <div className="mt-3 h-1.5 bg-[#e5e7eb]">
          <div
            className="h-full bg-[#edb732] transition-[width] duration-900"
            style={{ width: selected ? '66.66%' : '33.33%' }}
          />
        </div>
      </div>
      <div className="text-xl font-semibold">Allowed models</div>
      <div className="mt-2 text-[#61615c]">
        Organisation administrators can assign only the models selected here.
      </div>
      <div className="mt-5 mb-2 text-xs font-semibold">Models available to this organisation</div>
      <div className={`${row} h-8 bg-[#f4f3ef] text-xs font-medium text-[#61615c]`}>
        <span />
        <span>Model</span>
        <span>Model ID</span>
        <span>Upstream ID</span>
        <span>Status</span>
        <span>Upstream status</span>
      </div>
      {['Research Assistant A', 'Research Assistant B', 'Reasoning Model C'].map((name, index) => {
        const disabled = index === 2
        const checked = index === 0 || (index === 1 && selected)
        return (
          <div
            key={name}
            className={`${row} h-[68px] border-b border-black/5 text-xs last:border-none`}
          >
            <span className="grid size-4 place-items-center rounded-xs border">
              {checked && <Check className="size-full bg-[#171717] text-white" />}
            </span>
            <span className={`text-sm font-medium ${disabled ? 'text-[#61615c]' : ''}`}>
              {name}
            </span>
            <span className="font-mono text-[#61615c]">demo-model-{index + 1}</span>
            <span className="font-mono text-[#61615c]">demo-upstream-{index + 1}</span>
            <span className="w-fit rounded bg-[#ececeb] px-3 py-1">
              {disabled ? 'Disabled' : 'Enabled'}
            </span>
            <span
              className={`w-fit rounded px-3 py-1 ${disabled ? 'bg-[#fdf0e7] text-[#915600]' : 'bg-[#e9f5ee] text-[#207a4b]'}`}
            >
              {disabled ? 'Removed upstream' : 'Upstream available'}
            </span>
          </div>
        )
      })}
      <div className="mt-6 flex justify-between">
        <div className="max-w-[765px] text-[#61615c]">
          Saving replaces the allowed list and removes deleted models from all members. If a default
          is removed, the first remaining allowed model becomes the default, or it is cleared if
          none remain.
        </div>
        <DemoAction>{saving ? 'Saving…' : 'Save allowed models'}</DemoAction>
      </div>
    </div>
  )
}

function Wallet({ time }: { time: number }) {
  const value = time < 10300 ? '1200000' : '1500000'.slice(0, Math.floor((time - 10300) / 110))
  const progress = Math.min(1, Math.max(0, (time - 14100) / 1100))
  const balance = Math.round(1200000 + 300000 * progress)
  return (
    <div className="mt-[158px] h-[412px] rounded-lg bg-white p-6">
      <span className="float-right rounded bg-[#e9f5ee] px-3 py-1 text-xs text-[#207a4b]">
        Active
      </span>
      <div className="text-xl font-semibold">New API organisation account</div>
      <div className="mt-2 text-[#61615c]">
        Each organisation has one New API service account. It creates member tokens. Neither its
        password nor token keys are shared.
      </div>
      <div className="mt-7 grid grid-cols-[490px_1fr] gap-6">
        <div className="h-[162px] rounded-lg bg-[#ececeb] p-5 text-[#61615c]">
          Organisation wallet (live)
          <div className="my-3 text-4xl font-semibold text-black tabular-nums">
            {balance.toLocaleString('en-US')}
          </div>
          Synced 21 Nov 2026, 17:00
        </div>
        <div className="pt-4">
          <div className="text-sm font-semibold">Set organisation wallet balance</div>
          <div
            className={`my-3 flex h-11 items-center justify-between border px-3 ${time >= 9800 && time < 11900 ? 'border-black' : 'border-[#d8d5cc]'}`}
          >
            <span className="font-mono text-base">{value}</span>
            <span>units　▴ ▾</span>
          </div>
          <div className="text-[#61615c]">
            Saving replaces the current New API balance (500,000 units = 1 USD). Usage reduces it.
            Zero stops spending. Changing member token limits does not top up the organisation
            wallet.
          </div>
        </div>
      </div>
      <div className="mt-12 flex justify-between border-t border-black/5 pt-5">
        <span>
          Service account
          <br />
          <strong>demo_team</strong>
        </span>
        <span>
          Upstream user ID
          <br />—
        </span>
        <span>
          Last updated
          <br />
          <strong>21 Nov 2026, 17:00</strong>
        </span>
        <div className="flex gap-3">
          <DemoAction>Retry account provisioning</DemoAction>
          <DemoAction>
            {time >= 12800 && time < 14100 ? 'Saving…' : 'Save organisation quota'}
          </DemoAction>
        </div>
      </div>
    </div>
  )
}

export function ModelDemo() {
  const timeline = useTimeline(steps, 18500, 15200)
  const { time } = timeline
  return (
    <div ref={timeline.ref}>
      <DemoFrame
        label="Animated demonstration: Models & usage"
        width={1140}
        height={510}
        timeline={timeline}
        pointer={pointer}
      >
        <div
          className="mx-6 mt-10 transition-transform duration-1600 ease-in-out"
          style={{ transform: time >= 6900 && time < 16700 ? 'translateY(-610px)' : 'none' }}
        >
          <ModelList selected={time >= 2400 && time < 8600} saving={time >= 4200 && time < 5400} />
          <Wallet time={time} />
        </div>
      </DemoFrame>
    </div>
  )
}
