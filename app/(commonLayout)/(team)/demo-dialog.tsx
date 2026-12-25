'use client'

import { createContext, type FormEvent, type ReactNode, useContext, useRef, useState } from 'react'
import styles from './team.module.css'

const DemoContext = createContext<() => void>(() => {})

export function BookDemoButton() {
  const open = useContext(DemoContext)
  return (
    <button type="button" className={styles.button} onClick={open} aria-haspopup="dialog">
      Book a demo
    </button>
  )
}

export function DemoProvider({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [preview, setPreview] = useState('')

  // Keep the handoff's local preview until the booking service is available.
  function previewRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setPreview(
      [
        `${fields.get('firstName')} ${fields.get('lastName')}`,
        fields.get('email'),
        `${fields.get('organization')} · ${fields.get('teamSize')}`,
        fields.get('role'),
        fields.get('needs') && `\n${fields.get('needs')}`
      ]
        .filter(Boolean)
        .join('\n')
    )
  }

  return (
    <DemoContext.Provider value={() => dialog.current?.showModal()}>
      {children}
      <dialog
        className={styles.dialog}
        ref={dialog}
        aria-labelledby={preview ? 'preview-title' : 'demo-title'}
        onClose={() => setPreview('')}
        onPointerDown={(event) => {
          const target = event.currentTarget
          if (target === event.target) target.close()
        }}
      >
        <div className={styles.dialogBody}>
          <button
            type="button"
            className={styles.close}
            aria-label="Close demo form"
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
          <div hidden={Boolean(preview)}>
            <div className={styles.eyebrow}>Open-Science Team / Enterprise</div>
            <h2 id="demo-title">Let’s meet your team.</h2>
            <p>
              Tell us a little about your team. We’ll explore how Team can fit your research
              workflow.
            </p>
            <form className={styles.form} method="dialog" onSubmit={previewRequest}>
              <label>
                First name *
                <input
                  name="firstName"
                  autoComplete="given-name"
                  placeholder="Jane"
                  maxLength={80}
                  required
                />
              </label>
              <label>
                Last name *
                <input
                  name="lastName"
                  autoComplete="family-name"
                  placeholder="Smith"
                  maxLength={80}
                  required
                />
              </label>
              <label>
                Work email *
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="jane@institute.org"
                  maxLength={160}
                  required
                />
              </label>
              <label>
                Organization *
                <input
                  name="organization"
                  autoComplete="organization"
                  placeholder="Your team or organization"
                  maxLength={160}
                  required
                />
              </label>
              <label>
                Your role
                <input
                  name="role"
                  autoComplete="organization-title"
                  placeholder="Research lead"
                  maxLength={120}
                />
              </label>
              <label>
                Team size *
                <select name="teamSize" required>
                  <option value="">Select team size</option>
                  <option>2–10 researchers</option>
                  <option>11–50 researchers</option>
                  <option>51–200 researchers</option>
                  <option>200+ researchers</option>
                </select>
              </label>
              <label className="col-span-full">
                What would you like to explore?
                <textarea
                  name="needs"
                  placeholder="Your workflow, model setup or deployment requirements…"
                  maxLength={2000}
                />
              </label>
              <p className="col-span-full text-xs">
                Local design preview. This form does not send or save your information.
              </p>
              <button type="submit" className={styles.button}>
                Preview demo request
              </button>
            </form>
          </div>
          {preview && (
            <div className={styles.preview} tabIndex={-1} ref={(node) => node?.focus()}>
              <div
                aria-hidden="true"
                className="grid size-11 place-items-center rounded-full bg-[#e9eadf]"
              >
                ✓
              </div>
              <h2 id="preview-title">Your demo request preview.</h2>
              <p>
                Your request is ready to review. Nothing has been sent, and no appointment has been
                booked.
              </p>
              <div className="my-6 border border-[#d9d9cc] bg-[#edede6] p-5 leading-6 whitespace-pre-line wrap-anywhere">
                {preview}
              </div>
              <button
                type="button"
                className={styles.button}
                onClick={() => {
                  setPreview('')
                  requestAnimationFrame(() => dialog.current?.querySelector('input')?.focus())
                }}
              >
                Edit request
              </button>
              <p className="mt-6 border-t border-[#e7e5de] pt-4 text-xs">
                The live page will connect this step to your team’s demo booking process.
              </p>
            </div>
          )}
        </div>
      </dialog>
    </DemoContext.Provider>
  )
}
