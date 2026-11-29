'use client'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
const presentations = [
  { name: 'Towers', title: 'TOWERS', cover: 'towers-cover.jpg', file: 'towers.pdf', pages: '17 страниц', format: 'Горизонтальный формат' },
  { name: 'Империал', title: 'ИМПЕРИАЛ', cover: 'imperial-cover.jpg', file: 'imperial.pdf', pages: '16 страниц', format: 'Вертикальный формат' },
]

export default function ProjectPresentations() {
  return (
    <section className="min-h-full bg-imperial-beige px-4 py-4 sm:py-12">
      <div className="mx-auto max-w-5xl">
        <div className="mb-4 sm:mb-8">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-imperial-bronze">iWEL · МАТЕРИАЛЫ ПРОЕКТОВ</p>
          <h1 className="mt-2 font-display text-2xl text-imperial-navy sm:mt-3 sm:text-4xl">Презентации проектов</h1>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:mt-6 sm:gap-7">
            {presentations.map((item) => (
              <a key={item.file} href={`${base}/presentations/${item.file}`} target="_blank" rel="noopener noreferrer" aria-label={`Открыть презентацию ${item.name}`} className="flex min-h-[48px] items-center justify-center rounded bg-imperial-navy px-2 py-3 text-center text-sm font-semibold text-white transition-opacity hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-imperial-bronze focus:ring-offset-2">{item.file === 'imperial.pdf' ? 'IMPERIAL' : 'TOWERS'}</a>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-7">
          {presentations.map((item) => (
            <article key={item.file} className="overflow-hidden rounded-lg border border-imperial-greige bg-white shadow-sm">
              <a href={`${base}/presentations/${item.file}`} target="_blank" rel="noopener noreferrer" aria-label={`Открыть презентацию ${item.name}`} className="flex h-52 items-center justify-center overflow-hidden bg-imperial-navy sm:h-60">
                <img src={`${base}/presentations/${item.cover}`} alt={`Обложка презентации ${item.name}`} className="h-full w-full object-contain" />
              </a>
              <div className="p-5 sm:p-6">
                <p className="text-xs font-semibold uppercase tracking-[0.17em] text-imperial-bronze">ПРЕЗЕНТАЦИЯ ПРОЕКТА</p>
                <h2 className="mt-2 font-display text-2xl tracking-wide text-imperial-navy">{item.title}</h2>
                <p className="mt-2 text-sm text-imperial-navy/65">{item.pages} · {item.format}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
