import Image from 'next/image'
import Link from 'next/link'
import { SITE_DOMAIN } from '@/lib/config'
import { createPageMetadata } from '@/lib/page-metadata'
import { BookDemoButton } from '../demo-dialog'
import team from '../team.module.css'
import { Closing, TeamPage } from '../team-page'
import styles from './enterprise.module.css'
import { HeroDemo, SeatDemo } from './member-demo'
import { ModelDemo } from './model-demo'
import { ResearchDemo } from './research-demo'
import { RoleArtwork } from './role-artwork'
import {
  OrganisationIllustration,
  PlatformIllustration,
  ResearchIllustration
} from './role-illustrations'

export const metadata = createPageMetadata({
  title: 'AIPOCH Open-Science Team – AI Model Access for Research Teams',
  description:
    'Manage team seats, AI model access, and usage quotas in one place. Share .science packages in a team-wide library so researchers can find and review each other’s work.',
  canonical: `${SITE_DOMAIN}/enterprise`
})

const roles = [
  {
    title: 'Platform administrators',
    description:
      'Manage organizations and licenses. Maintain the model catalog, choose each organization’s available models and set its wallet balance.',
    Illustration: PlatformIllustration
  },
  {
    title: 'Organization administrators',
    description:
      'Create members, assign seats and set model permissions and quotas. Manage the research packages shared within your organization.',
    Illustration: OrganisationIllustration
  },
  {
    title: 'Researchers',
    description:
      'Authorize your desktop, use your assigned models and work in Open-Science. Share and discover research packages with your colleagues.',
    Illustration: ResearchIllustration
  }
]

const roadmap = [
  {
    art: 'team-skills',
    title: 'Team Skills & Specialists',
    description:
      'Private team collections for reusable Skills and complete Specialist configurations.'
  },
  {
    art: 'connectors',
    title: 'Managed Connectors & MCP',
    description:
      'Central configuration for internal services, with credentials managed by the Team server.'
  },
  {
    art: 'notebook',
    title: 'A richer research notebook',
    description:
      'Project organization, tags and publication markers for a more navigable team research record.'
  }
]

export default function EnterprisePage() {
  return (
    <TeamPage>
      <section className={styles.hero}>
        <div className={team.eyebrow}>AIPOCH / Open-Science Team</div>
        <h1>
          Open-Science Team
          <br />
          for research teams
        </h1>
        <p className={styles.lead}>
          Manage seats, model access, and usage quotas in one place. Give your team a shared library
          of .science packages.
        </p>
        <div className={styles.actions}>
          <BookDemoButton />
          <a href="#workspace">Explore Team</a>
        </div>
        <p className={styles.note}>For academic teams, research institutes and R&amp;D teams.</p>
        <HeroDemo />
      </section>

      <section className={styles.section}>
        <div className={team.eyebrow}>Access &amp; responsibilities</div>
        <h2 className="mt-5">One Team.</h2>
        <p className={styles.intro}>The right access for every role.</p>
        <div className={styles.roles}>
          {roles.map(({ title, description, Illustration }) => (
            <article key={title} className={styles.card}>
              <RoleArtwork title={title}>
                <Illustration />
              </RoleArtwork>
              <div className={styles.roleCopy}>
                <h3>{title}</h3>
                <p>{description}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className={styles.section} id="workspace">
        <h2>Manage your team.</h2>
        <p className={styles.intro}>Keep your team’s research connected.</p>
        <div className="mt-9 grid gap-12">
          <article className={styles.card}>
            <SeatDemo />
            <div className={styles.caption}>
              <h3>Members &amp; seats</h3>
              <p>
                Create member accounts, assign seats and manage authorized devices. Keep access
                aligned with your team.
              </p>
            </div>
          </article>
          <article className={styles.card}>
            <ModelDemo />
            <div className={styles.caption}>
              <h3>Models &amp; usage</h3>
              <p>
                Choose available models, set defaults and allocate member quotas, with visibility
                into organization usage.
              </p>
            </div>
          </article>
        </div>
      </section>

      <section className={styles.section} id="shared-research">
        <div className={team.eyebrow}>Shared research</div>
        <h2 className="mt-4 mb-9">
          Share .science packages
          <br />
          in a <span className="whitespace-nowrap">team-wide</span> library
        </h2>
        <ResearchDemo />
      </section>

      <section className={styles.roadmap} id="looking-ahead">
        <div className="flex items-center gap-3.5">
          <div className={team.eyebrow}>Looking ahead</div>
          <span className="bg-[#eeede8] px-2 py-1 font-mono text-[10px] leading-[13px] text-[#73736a]">
            PLANNED
          </span>
        </div>
        <h2>A foundation your team can build on.</h2>
        <p>
          We’re extending Team to help teams share more of the expertise, tools and context behind
          their research.
        </p>
        <div className={styles.roadmapGrid}>
          {roadmap.map(({ art, title, description }) => (
            <article key={art}>
              <Image src={`/enterprise/${art}.png`} width={112} height={112} alt="" />
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </section>

      <Closing
        label="Let’s meet your team"
        title={
          <>
            Your next discovery
            <br />
            starts with your team.
          </>
        }
        description="See how Open-Science Team can fit your researchers, your models and your way of working."
      >
        <BookDemoButton />
        <Link className={team.button} href="/pricing#compare">
          Compare plans
        </Link>
      </Closing>
    </TeamPage>
  )
}
