import React from 'react';
import { ArrowRight, BusFront, CarFront, MapPin, ShieldCheck } from 'lucide-react';

const transport = [
  { icon: CarFront, title: 'Private rides', copy: 'Book a direct trip when you need a vehicle for yourself or your group.' },
  { icon: BusFront, title: 'Shared transport', copy: 'Find seat-based journeys on participating taxi and shuttle routes.' },
  { icon: MapPin, title: 'Rank-to-rank', copy: 'Discover transport connections between registered pickup and drop-off points.' },
];

const steps = [
  ['01', 'Choose your journey', 'Enter where you are going and explore compatible transport options.'],
  ['02', 'Review the details', 'Check the route, available seats, fare information and transport provider.'],
  ['03', 'Travel with clarity', 'Follow your booking status and verify your assigned driver and vehicle before boarding.'],
];

export function PublicSite() {
  return (
    <main className="min-h-screen bg-white text-zinc-950">
      <header className="sticky top-0 z-40 border-b border-zinc-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 lg:px-8">
          <a href="/" className="flex items-center gap-2.5" aria-label="DrixGO home">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-zinc-950 text-sm font-black text-lime-300">D</span>
            <span className="text-xl font-black tracking-tight">DrixGO</span>
          </a>
          <nav className="hidden items-center gap-8 text-sm font-semibold text-zinc-600 md:flex">
            <a className="transition hover:text-zinc-950" href="#transport">Transport</a>
            <a className="transition hover:text-zinc-950" href="#how-it-works">How it works</a>
            <a className="transition hover:text-zinc-950" href="#providers">For providers</a>
          </nav>
          <a href="/control" className="inline-flex items-center gap-2 rounded-lg bg-zinc-950 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-zinc-800">
            Admin Control <ArrowRight size={15} />
          </a>
        </div>
      </header>

      <section className="relative overflow-hidden bg-zinc-950 text-white">
        <div className="absolute inset-0 opacity-20" style={{ backgroundImage: 'radial-gradient(#a3e635 1px, transparent 1px)', backgroundSize: '28px 28px' }} />
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-5 py-20 lg:grid-cols-[1.1fr_.9fr] lg:px-8 lg:py-28">
          <div>
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold uppercase tracking-[.16em] text-lime-300">
              <span className="h-2 w-2 rounded-full bg-lime-400" /> Moving people. Connecting transport.
            </div>
            <h1 className="max-w-3xl text-5xl font-black leading-[1.04] tracking-[-.055em] sm:text-6xl lg:text-7xl">
              Your journey.<br /><span className="text-lime-300">More connected.</span>
            </h1>
            <p className="mt-7 max-w-xl text-lg leading-8 text-zinc-300">
              DrixGO brings passengers and transport providers together across private rides, shared taxis, shuttles and longer-distance journeys.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <a href="#transport" className="inline-flex items-center gap-2 rounded-xl bg-lime-300 px-6 py-3.5 text-sm font-extrabold text-zinc-950 transition hover:bg-lime-200">
                Explore transport <ArrowRight size={17} />
              </a>
              <a href="#providers" className="rounded-xl border border-white/20 px-6 py-3.5 text-sm font-bold text-white transition hover:bg-white/10">
                Become a provider
              </a>
            </div>
            <div className="mt-12 flex flex-wrap gap-x-7 gap-y-3 text-sm text-zinc-400">
              <span className="inline-flex items-center gap-2"><ShieldCheck size={16} className="text-lime-300" /> Verified-provider workflows</span>
              <span className="inline-flex items-center gap-2"><MapPin size={16} className="text-lime-300" /> Route-aware discovery</span>
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-xl">
            <div className="absolute -inset-5 rounded-[2rem] bg-lime-300/10 blur-3xl" />
            <div className="relative overflow-hidden rounded-[2rem] border border-white/10 bg-zinc-900 p-5 shadow-2xl sm:p-7">
              <div className="flex items-center justify-between border-b border-white/10 pb-5">
                <div><p className="text-xs font-semibold uppercase tracking-widest text-zinc-500">Journey flow preview</p><p className="mt-1 text-lg font-bold">Where to today?</p></div>
                <span className="rounded-lg bg-lime-300/10 px-3 py-1.5 text-xs font-bold text-lime-300">DRIXGO</span>
              </div>
              <div className="mt-6 space-y-4">
                <div className="flex items-center gap-4 rounded-xl border border-white/10 bg-white/5 p-4">
                  <span className="h-3 w-3 rounded-full border-2 border-lime-300" />
                  <div><p className="text-[11px] uppercase tracking-wider text-zinc-500">Pickup</p><p className="mt-1 font-semibold">Choose your pickup point</p></div>
                </div>
                <div className="ml-5 h-5 border-l border-dashed border-zinc-600" />
                <div className="flex items-center gap-4 rounded-xl border border-white/10 bg-white/5 p-4">
                  <span className="h-3 w-3 rounded-sm bg-lime-300" />
                  <div><p className="text-[11px] uppercase tracking-wider text-zinc-500">Destination</p><p className="mt-1 font-semibold">Where are you going?</p></div>
                </div>
              </div>
              <div className="mt-6 grid grid-cols-3 gap-2">
                {['Private ride', 'Shared seat', 'Shuttle'].map((item) => <div key={item} className="rounded-lg border border-white/10 bg-white/[.04] px-2 py-3 text-center text-xs font-semibold text-zinc-300">{item}</div>)}
              </div>
              <div className="mt-6 rounded-xl bg-lime-300 px-4 py-3.5 text-center text-sm font-black text-zinc-950">Plan a journey <ArrowRight size={15} className="ml-1 inline" /></div>
              <p className="mt-3 text-center text-[11px] text-zinc-500">Preview only. Live bookings are handled in the DrixGO Passenger app and depend on provider availability.</p>
            </div>
          </div>
        </div>
      </section>

      <section id="transport" className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-24">
        <div className="max-w-2xl"><p className="text-xs font-black uppercase tracking-[.2em] text-lime-700">One connected marketplace</p><h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">Transport that fits the way people move.</h2><p className="mt-4 leading-7 text-zinc-600">Different journeys need different transport. DrixGO is designed to bring multiple transport services into one clear experience.</p></div>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {transport.map(({ icon: Icon, title, copy }) => <article key={title} className="rounded-2xl border border-zinc-200 p-6 transition hover:-translate-y-1 hover:shadow-lg"><span className="grid h-12 w-12 place-items-center rounded-xl bg-zinc-950 text-lime-300"><Icon size={22} /></span><h3 className="mt-6 text-xl font-extrabold">{title}</h3><p className="mt-3 text-sm leading-6 text-zinc-600">{copy}</p></article>)}
        </div>
      </section>

      <section id="how-it-works" className="bg-zinc-50 py-20 lg:py-24">
        <div className="mx-auto max-w-7xl px-5 lg:px-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-xs font-black uppercase tracking-[.2em] text-lime-700">Simple by design</p><h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">A clearer way to get there.</h2></div><p className="max-w-md text-sm leading-6 text-zinc-600">From choosing a route to confirming your ride, the experience is built around useful information at every step.</p></div>
          <div className="mt-12 grid gap-8 md:grid-cols-3">{steps.map(([number, title, copy]) => <div key={number} className="border-t-2 border-zinc-200 pt-5"><p className="font-mono text-sm font-bold text-lime-700">{number}</p><h3 className="mt-5 text-xl font-extrabold">{title}</h3><p className="mt-3 text-sm leading-6 text-zinc-600">{copy}</p></div>)}</div>
        </div>
      </section>

      <section id="providers" className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-24">
        <div className="grid gap-10 rounded-3xl bg-lime-300 p-8 sm:p-12 lg:grid-cols-[1fr_auto] lg:items-center">
          <div><p className="text-xs font-black uppercase tracking-[.2em] text-zinc-700">For drivers, operators and fleets</p><h2 className="mt-3 max-w-2xl text-3xl font-black tracking-tight sm:text-4xl">Bring your transport business onto one platform.</h2><p className="mt-4 max-w-2xl text-sm leading-7 text-zinc-800">Drivers and operators use the DrixGO Driver app for vehicle onboarding and fleet tools. The Control dashboard is reserved for authorised administrators.</p></div>
          <a href="/control" className="inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-950 px-6 py-4 text-sm font-extrabold text-white transition hover:bg-zinc-800">Open Admin Control <ArrowRight size={17} /></a>
        </div>
      </section>

      <footer className="border-t border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-5 py-8 text-sm text-zinc-500 sm:flex-row sm:items-center sm:justify-between lg:px-8">
          <div className="font-black tracking-tight text-zinc-950">DrixGO <span className="font-normal text-zinc-500">— Moving People. Connecting Transport.</span></div>
          <div className="flex items-center gap-5"><a href="#transport" className="hover:text-zinc-950">Transport</a><a href="#providers" className="hover:text-zinc-950">Providers</a><a href="/control" className="hover:text-zinc-950">Control</a></div>
        </div>
      </footer>
    </main>
  );
}
