'use client'

import {
  createContext,
  type FormEvent,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState
} from 'react'
import { bookingLimits, teamSizes } from '@/lib/team-booking'
import { submitTeamBooking, type TeamBooking } from '@/service/team-bookings'
import styles from './team.module.css'

type DemoState =
  | { step: 'form' | 'received' }
  | { step: 'preview'; booking: TeamBooking; error?: string }
  | { step: 'submitting'; booking: TeamBooking }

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
  const form = useRef<HTMLFormElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<DemoState>({ step: 'form' })
  const preview = 'booking' in state ? state.booking : null
  const sending = state.step === 'submitting'
  const received = state.step === 'received'
  const error = state.step === 'preview' ? state.error : undefined

  useLayoutEffect(() => {
    if (!dialog.current?.open) return
    if (preview || received) panel.current?.focus()
    else form.current?.querySelector('input')?.focus()
  }, [preview, received])

  function previewRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const value = (key: string) => String(fields.get(key) ?? '').trim()
    const size = teamSizes.find((size) => size === value('teamSize'))
    if (!size) return
    setState({
      step: 'preview',
      booking: {
        first_name: value('firstName'),
        last_name: value('lastName'),
        work_email: value('email'),
        organization: value('organization'),
        role: value('role') || null,
        team_size: size,
        explore: value('needs') || null
      }
    })
  }

  async function submitRequest() {
    if (state.step !== 'preview') return
    const { booking } = state
    setState({ step: 'submitting', booking })
    const result = await submitTeamBooking(booking)
    if (!result.ok) {
      setState({ step: 'preview', booking, error: result.message })
      return
    }
    form.current?.reset()
    setState({ step: 'received' })
  }

  function resetStep() {
    setState({ step: 'form' })
  }

  return (
    <DemoContext.Provider value={() => dialog.current?.showModal()}>
      {children}
      <dialog
        className={styles.dialog}
        ref={dialog}
        aria-labelledby={received ? 'received-title' : preview ? 'preview-title' : 'demo-title'}
        onClose={resetStep}
        onCancel={(event) => {
          if (sending) event.preventDefault()
        }}
        onPointerDown={(event) => {
          const target = event.currentTarget
          if (!sending && target === event.target) target.close()
        }}
      >
        <div className={styles.dialogBody}>
          <button
            type="button"
            className={styles.close}
            aria-label="Close demo form"
            disabled={sending}
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
          <div hidden={Boolean(preview) || received}>
            <div className={styles.eyebrow}>Open-Science Team / Enterprise</div>
            <h2 id="demo-title">Let’s meet your team.</h2>
            <p>
              Tell us a little about your team. We’ll explore how Team can fit your research
              workflow.
            </p>
            <form ref={form} className={styles.form} method="dialog" onSubmit={previewRequest}>
              <label>
                First name *
                <input
                  name="firstName"
                  pattern=".*\S.*"
                  autoComplete="given-name"
                  placeholder="Jane"
                  maxLength={bookingLimits.first_name}
                  required
                />
              </label>
              <label>
                Last name *
                <input
                  name="lastName"
                  pattern=".*\S.*"
                  autoComplete="family-name"
                  placeholder="Smith"
                  maxLength={bookingLimits.last_name}
                  required
                />
              </label>
              <label>
                Work email *
                <input
                  name="email"
                  type="email"
                  pattern=".+@.+\..+"
                  autoComplete="email"
                  placeholder="jane@institute.org"
                  maxLength={bookingLimits.work_email}
                  required
                />
              </label>
              <label>
                Organization *
                <input
                  name="organization"
                  pattern=".*\S.*"
                  autoComplete="organization"
                  placeholder="Your team or organization"
                  maxLength={bookingLimits.organization}
                  required
                />
              </label>
              <label>
                Your role
                <input
                  name="role"
                  autoComplete="organization-title"
                  placeholder="Research lead"
                  maxLength={bookingLimits.role}
                />
              </label>
              <label>
                Team size *
                <select name="teamSize" required>
                  <option value="">Select team size</option>
                  {teamSizes.map((size) => (
                    <option key={size} value={size}>
                      {size} researchers
                    </option>
                  ))}
                </select>
              </label>
              <label className="col-span-full">
                What would you like to explore?
                <textarea
                  name="needs"
                  placeholder="Your workflow, model setup or deployment requirements…"
                  maxLength={bookingLimits.explore}
                />
              </label>
              <p className="col-span-full text-xs">
                You can review your details before submitting.
              </p>
              <button type="submit" className={styles.button}>
                Preview demo request
              </button>
            </form>
          </div>
          {preview && (
            <div className={styles.preview} tabIndex={-1} ref={panel}>
              <h2 id="preview-title">Your demo request preview.</h2>
              <p aria-live="polite">
                {sending
                  ? 'Sending your request…'
                  : error
                    ? 'Review your details before trying again.'
                    : 'Review your details before submitting. Nothing has been sent yet.'}
              </p>
              <div className="my-6 border border-[#d9d9cc] bg-[#edede6] p-5 leading-6 whitespace-pre-line wrap-anywhere">
                <div>
                  {preview.first_name} {preview.last_name}
                </div>
                <div>{preview.work_email}</div>
                <div>
                  {preview.organization} · {preview.team_size} researchers
                </div>
                {preview.role && <div>{preview.role}</div>}
                {preview.explore && <div className="mt-4">{preview.explore}</div>}
              </div>
              {error && (
                <div role="alert" className="text-red-800">
                  {error}
                </div>
              )}
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.button}
                  disabled={sending}
                  onClick={submitRequest}
                >
                  {sending ? 'Submitting…' : 'Submit demo request'}
                </button>
                <button
                  type="button"
                  className="px-4 py-3 underline underline-offset-4"
                  disabled={sending}
                  onClick={resetStep}
                >
                  Edit request
                </button>
              </div>
            </div>
          )}
          {received && (
            <div className={styles.preview} tabIndex={-1} ref={panel}>
              <div
                aria-hidden="true"
                className="grid size-11 place-items-center rounded-full bg-[#e9eadf]"
              >
                ✓
              </div>
              <h2 id="received-title">Demo request received.</h2>
              <p>Thank you. We’ll contact you at your work email to arrange a time.</p>
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.button}
                  onClick={() => dialog.current?.close()}
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </div>
      </dialog>
    </DemoContext.Provider>
  )
}
