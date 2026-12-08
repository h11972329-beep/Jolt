export function LegalPage({ title, sections }: { title: string; sections: { heading: string; body: string[] }[] }) {
  return (
    <article className="mx-auto max-w-3xl px-4 py-16 sm:px-6 sm:py-24">
      <h1 className="text-4xl font-bold text-ink">{title}</h1>
      <p className="mt-3 rounded-control bg-warning/10 px-4 py-2 text-sm text-warning">نص أولي — يُراجع قانونياً قبل الإطلاق.</p>
      {sections.map((s) => (
        <section key={s.heading} className="mt-10">
          <h2 className="text-xl font-semibold text-ink">{s.heading}</h2>
          {s.body.map((p) => (
            <p key={p} className="mt-3 text-[15px] leading-8 text-ink/85">{p}</p>
          ))}
        </section>
      ))}
    </article>
  );
}
