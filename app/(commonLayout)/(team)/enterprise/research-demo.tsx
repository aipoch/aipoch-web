'use client'

import { Check, ChevronDown, Search } from 'lucide-react'
import { DemoAction, DemoFrame, type PointerStep, useTimeline } from './demo-frame'
import styles from './enterprise.module.css'

const title = 'Molecular structure literature review'
const description = 'Sample case for previewing the case list.'
const typingSteps = (value: string, start: number, interval: number) =>
  Array.from({ length: value.length + 1 }, (_, i) => start + i * interval)

const steps = [
  1500,
  ...typingSteps(title, 1800, 45),
  3900,
  5000,
  ...typingSteps(description, 5700, 35),
  7900,
  9200,
  10300,
  11300,
  ...typingSteps(title, 11600, 60),
  15300,
  15700,
  17800,
  20500,
  25800
]

const uploadPointer: PointerStep[] = [
  [0, 605, 500, 0],
  [1100, 605, 500, 0],
  [1550, 205, 190],
  [2200, 205, 190, 0],
  [4100, 135, 262, 0],
  [4700, 135, 262],
  [5000, 135, 262],
  [5600, 205, 355, 0],
  [7300, 60, 422, 0],
  [7850, 60, 422],
  [7900, 60, 422],
  [8750, 545, 492],
  [9200, 545, 492],
  [10100, 585, 500, 0],
  [27000, 585, 500, 0]
]
const searchPointer: PointerStep[] = [
  [0, 210, 152, 0],
  [10900, 210, 152, 0],
  [11300, 210, 152],
  [11600, 210, 152],
  [12100, 210, 152, 0],
  [14300, 449, 152, 0],
  [14900, 449, 152],
  [15300, 449, 152],
  [16300, 556, 238],
  [17400, 556, 238],
  [17800, 556, 238, 0],
  [19000, 235, 115, 0],
  [19900, 235, 115],
  [20500, 235, 115],
  [21300, 260, 140, 0],
  [27000, 260, 140, 0]
]

function Upload({ time }: { time: number }) {
  const ready = time >= 7900
  return (
    <>
      <div className="text-[22px] leading-[30px] font-semibold">Upload a case</div>
      <div className="mt-1.5 mb-5 text-sm text-[#61615c]">
        Share a .science case with members of this organisation. Check the contents before sharing.
      </div>
      <div className="font-medium">Case name</div>
      <div
        className={`mt-1.5 mb-3 flex h-[42px] items-center border px-3 ${time >= 1500 && time < 3900 ? 'border-black' : 'border-[#d8d5cc]'}`}
      >
        {time < 1800 ? 'Enter a name members can search for' : title.slice(0, (time - 1800) / 45)}
      </div>
      <div className="font-medium">Case file</div>
      <div className="mt-1.5 mb-3 flex items-center gap-3 text-xs">
        <span className="bg-[#ececeb] px-3 py-1.5 font-medium">Choose .science file</span>
        {time >= 5000 ? 'DEMO-101.science' : 'No file selected'}
      </div>
      <div className="font-medium">Case description (optional)</div>
      <div className="mt-1.5 mb-3.5 h-[76px] border border-[#d8d5cc] p-3 text-[#61615c]">
        {time < 5700
          ? 'Describe the case or its sharing scope'
          : description.slice(0, (time - 5700) / 35)}
      </div>
      <div className="flex gap-2.5 font-medium">
        <span className="size-4 shrink-0 rounded-xs border">
          {ready && <Check className="size-full bg-black text-white" />}
        </span>
        I’ve checked the messages, outputs, images and documents in this file and confirm they can
        be shared with this organisation.
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <span className="border border-[#d8d5cc] px-3 py-2">Cancel</span>
        <span
          className={`grid w-[137px] place-items-center ${ready ? 'bg-[#171717] text-white' : 'bg-[#ececeb] text-[#61615c]'}`}
        >
          {time >= 10300 ? 'Shared' : time >= 9200 ? 'Uploading…' : 'Upload and share'}
        </span>
      </div>
    </>
  )
}

function Library({ time }: { time: number }) {
  const found = time >= 15700
  return (
    <>
      <div className="text-xl font-semibold">Cases in this organisation</div>
      <div className="mt-1 text-[#61615c]">
        Search matches case names and codes. Only the author or an organisation administrator can
        delete a case.
      </div>
      <div className="mt-3.5 flex gap-3">
        <div
          className={`flex w-[344px] items-center gap-2 border px-3 ${time >= 11300 && time < 15300 ? 'border-black' : 'border-[#d8d5cc]'}`}
        >
          <Search size={14} />
          {time < 11600 ? 'Search by name or code' : title.slice(0, (time - 11600) / 60)}
        </div>
        <DemoAction>
          <Search size={14} />
          Search
        </DemoAction>
      </div>
      <div
        className={`mt-9 flex items-center justify-between border-b border-[#e7e5de] py-2 transition-opacity duration-450 ${found ? 'opacity-100' : 'opacity-0'}`}
      >
        <div>
          <strong>{title}</strong>
          <br />
          DEMO-101 · Demo organisation admin
        </div>
        <span className="border border-[#d8d5cc] px-3 py-1">Details</span>
      </div>
      <div className="absolute bottom-6 flex items-center gap-4 text-xs text-[#61615c]">
        {found ? 1 : 0} total
        <span className="flex items-center gap-3 border border-[#d8d5cc] px-3 py-1">
          20 per page <ChevronDown size={14} />
        </span>
        ‹ <span className="bg-[#ececeb] px-3 py-1">1</span> ›
      </div>
    </>
  )
}

function Details({ copied }: { copied: boolean }) {
  return (
    <>
      <div className="text-xs text-[#61615c]">Case details</div>
      <div className="my-2 text-[22px] leading-8 font-semibold">{title}</div>
      <div className="mb-4 flex items-center gap-3">
        Case code <span className="font-mono">DEMO-101</span>
        <span className="bg-[#ececeb] px-2 py-1 text-xs">{copied ? 'Copied' : 'Copy code'}</span>
      </div>
      <div className="grid grid-cols-[164px_1fr] gap-y-2.5 font-medium [&>span]:font-normal [&>span]:text-[#61615c]">
        <span>Author</span>Demo organisation admin
        <span>Uploaded</span>21 Nov 2026, 17:00
        <span>File size</span>20.0 KiB
        <span>Original filename</span>DEMO-101.science
      </div>
      <div className="mt-4 font-semibold">Case description</div>
      {description}
      <div className="my-3 rounded-lg bg-[#ececeb] p-3 text-xs leading-5 text-[#61615c]">
        <strong className="block text-black">Package summary</strong>4 files · 20.0 KiB total · 0
        excluded · 0 omitted
        <br />
        This summary does not confirm anonymisation. Check the files before sharing.
      </div>
      <div className="font-semibold">Download in the Open-Science client</div>
      Search by name or case code to download and import it.
    </>
  )
}

export function ResearchDemo() {
  // Both illustrations share the same clock so the upload precedes the search.
  const timeline = useTimeline(steps, 27000, 24000)
  const { time } = timeline
  const reset = time >= 25800
  const panel = 'absolute inset-x-[23px] inset-y-6 rounded-lg bg-white p-6'
  return (
    <div ref={timeline.ref} className={styles.pair}>
      <article className={styles.card}>
        <DemoFrame
          label="Demonstration: name a research package, select a .science file and confirm sharing"
          width={650}
          height={550}
          timeline={timeline}
          pointer={uploadPointer}
        >
          <div className={panel}>
            <Upload time={time} />
          </div>
          <div
            className={`${panel} ${reset ? 'opacity-100 transition-opacity duration-1200' : 'opacity-0'}`}
          >
            <Upload time={0} />
          </div>
        </DemoFrame>
        <div className={styles.caption}>
          <h3>Export a .science package with the work behind your finding.</h3>
          <p>
            Share it in your organization’s library so colleagues can inspect the same research
            record.
          </p>
        </div>
      </article>
      <article className={styles.card}>
        <DemoFrame
          label="Animated demonstration: Research library"
          width={650}
          height={550}
          timeline={timeline}
          pointer={searchPointer}
        >
          <div className={panel}>
            <Library time={reset ? 0 : time} />
          </div>
          <div
            className={`${panel} transition-opacity ${reset ? 'duration-1200' : 'duration-450'} ${time >= 17800 && !reset ? 'opacity-100' : 'opacity-0'}`}
          >
            <Details copied={time >= 20500} />
          </div>
        </DemoFrame>
        <div className={styles.caption}>
          <h3>Research library</h3>
          <p>
            Share research packages within your organization. Search, inspect and import them into
            Open-Science.
          </p>
          <p>
            Review the imported session as a read-only record, or create a copy to continue the
            investigation.
          </p>
        </div>
      </article>
    </div>
  )
}
