import Link from 'next/link'
import { SITE_DOMAIN } from '@/lib/config'
import { createPageMetadata } from '@/lib/page-metadata'
import { BookDemoButton } from '../demo-dialog'
import team from '../team.module.css'
import { Closing, TeamPage } from '../team-page'
import { Comparison } from './comparison'
import { ModelLogos } from './model-logos'
import styles from './pricing.module.css'
import { PricingFaq } from './pricing-faq'

export const metadata = createPageMetadata({
  title: 'AIPOCH Open-Science Pricing – Individual and Enterprise Plans',
  description:
    'Compare the free AIPOCH Open-Science desktop app with the Enterprise plan for research teams. Model provider fees may apply. Enterprise pricing is custom.',
  canonical: `${SITE_DOMAIN}/pricing`
})

function DownloadButton() {
  return (
    <Link className={team.button} href="/open-science/download">
      Download for free
    </Link>
  )
}

export default function PricingPage() {
  return (
    <TeamPage>
      <div className={styles.pricing}>
        <section className={styles.hero}>
          <div className={team.eyebrow}>AIPOCH Open-Science</div>
          <h1>Plans and pricing</h1>
          <p>Compare the free desktop app with Open-Science Team for research teams.</p>
        </section>
        <section aria-label="Pricing plans">
          <div className={styles.cards}>
            <article className={styles.plan}>
              <div className={styles.tag}>
                <h2>Individual</h2>
                <span className={team.eyebrow}>Open-Science</span>
              </div>
              <p>
                Your own AI research workbench.
                <br />
                The desktop app is free. Model provider usage is billed separately.
              </p>
              <p className={styles.price}>Free</p>
              <DownloadButton />
              <h3>Everything you need to get started:</h3>
              <ul>
                <li>Open-source, local-first desktop workspace</li>
                <li>Bring your own model provider and API key</li>
                <li>Scientific agents, Skills and Connectors</li>
                <li>Python &amp; R analysis, files and traceable outputs</li>
                <li>Import and export .science research packages</li>
                <li>Available on macOS, Windows and Linux</li>
              </ul>
            </article>
            <article className={styles.plan}>
              <div className={styles.tag}>
                <h2>Enterprise</h2>
                <span className={team.eyebrow}>Open-Science Team</span>
              </div>
              <p>Manage team seats, model access, and a shared library of .science packages.</p>
              <p className={styles.price}>Custom pricing</p>
              <BookDemoButton />
              <p className={styles.note}>No payment details are needed to book a demo.</p>
              <h3>Open-Science, plus a Team for your team:</h3>
              <ul>
                <li>Central organization and license management</li>
                <li>Member accounts, seats and device authorization</li>
                <li>Shared model catalog and individual permissions</li>
                <li>Organization wallet and member usage quotas</li>
                <li>Private organization .science research library</li>
                <li>Deployment and support scoped with your team</li>
              </ul>
            </article>
          </div>
          <ModelLogos />
        </section>
        <Comparison />
        <PricingFaq />
        <Closing
          label="From your first question to your next discovery"
          title={
            <>
              Start exploring. <span>Or bring the whole team.</span>
            </>
          }
          description="Download Open-Science for your own research, or see what a shared Team could look like for your team."
        >
          <DownloadButton />
        </Closing>
      </div>
    </TeamPage>
  )
}
