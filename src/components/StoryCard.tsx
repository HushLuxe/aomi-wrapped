import type { ReactNode } from 'react'

export default function StoryCard({
  eyebrow, title, accent, children,
}: { eyebrow: string; title: string; accent?: string; children: ReactNode }) {
  return (
    <section className="story-card" style={accent ? { ['--accent' as string]: accent } : undefined}>
      <p className="eyebrow">{eyebrow}</p>
      <h2>{title}</h2>
      {children}
    </section>
  )
}
