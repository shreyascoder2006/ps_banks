import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { useDashboardLink } from "./dashboardLink";
import { BadgeCheck, CircleAlert, FileText, Gauge, ScrollText, ArrowUpRight } from "lucide-react";
import TiltedCard from "./reactbits/TiltedCard";
import ShinyText from "./reactbits/ShinyText";
const PROMISES = [
  {
    icon: FileText,
    title: "The model ranks, people decide",
    desc: "Scores are a ranking, not a probability. Every outreach is drafted, edited and approved by a person before it is recorded.",
  },
  {
    icon: Gauge,
    title: "Protect before you contact",
    desc: "Consent, a 7-day cooldown, a 3-contact cap and duplicate checks run before any recommendation can go ahead.",
  },
  {
    icon: BadgeCheck,
    title: "Every score is a door",
    desc: "Open a customer to see the drivers, what would move the score, and the stored history behind it. Nothing is back-filled.",
  },
  {
    icon: ScrollText,
    title: "Simulated stays simulated",
    desc: "No delivery channel is connected, so delivery and its outcomes are labelled simulated and never counted as results.",
  },
];
// Illustrative case: the kinds of evidence the Customer 360 page shows, not a live customer.
const POSITIVES = [
  "Holds more than one product, which pulls the score down",
  "Has a credit card on the account",
  "Balance still above the book median",
  "No contact in the last 7 days, so outreach is allowed",
];
const RISKS = [
  "No recent digital or branch activity",
  "Two complaints logged, a service-friction signal",
];
function ScoreRing() {
  const r = 58;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-36 w-36 shrink-0">
      <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
        <circle
          cx="70"
          cy="70"
          r={r}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="10"
        />
        <motion.circle
          cx="70"
          cy="70"
          r={r}
          fill="none"
          stroke="#f43f5e"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          whileInView={{ strokeDashoffset: c * (1 - 0.97) }}
          viewport={{ once: true }}
          transition={{ duration: 1.4, ease: [0.16, 1, 0.3, 1], delay: 0.3 }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <p className="text-4xl font-black tracking-tight text-white">97</p>
        <p className="text-[10px] font-semibold tracking-[0.18em] text-zinc-500">/ 100</p>
      </div>
    </div>
  );
}
function DashboardMock() {
  const { link } = useDashboardLink();
  return (
    <div className="relative">
      {/* warm ambience behind panel */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-8 rounded-[48px] bg-orange-500/20 blur-[70px]"
      />

      <motion.div
        initial={{ opacity: 0, y: 40 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: "-80px" }}
        transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
        className="relative"
      >
        <TiltedCard rotateAmplitude={5} glareOpacity={0.1} className="overflow-hidden rounded-3xl">
          <div className="relative overflow-hidden rounded-3xl border border-white/12 bg-[#141619] shadow-2xl shadow-black/70">
            {/* window chrome */}
            <div className="flex items-center gap-2 border-b border-white/8 px-5 py-3.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
              <p className="ml-3 text-xs font-medium text-zinc-500">
                Bank Pulse · Customer 360
              </p>
              <span className="ml-auto rounded-full bg-volt/15 px-2.5 py-1 text-[10px] font-bold text-volt">
                ILLUSTRATIVE CASE
              </span>
            </div>

            <div className="p-5 sm:p-6">
              {/* customer header */}
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                <ScoreRing />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-volt to-volt-deep text-xs font-bold text-[#101502]">
                      CC
                    </span>
                    <div>
                      <p className="text-sm font-bold text-white">Critical case · mass affluent</p>
                      <p className="text-[11px] text-zinc-500">
                        Example values, not a real customer
                      </p>
                    </div>
                  </div>
                  <div className="mt-3.5 flex flex-wrap gap-1.5">
                    {["Inactive", "2 complaints", "Phone preferred"].map((chip) => (
                      <span
                        key={chip}
                        className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] font-medium text-zinc-300"
                      >
                        {chip}
                      </span>
                    ))}
                    <span className="rounded-full bg-red-500/90 px-2.5 py-1 text-[10px] font-bold text-white">
                      CRITICAL
                    </span>
                  </div>
                </div>
              </div>

              {/* signals */}
              <div className="mt-6 grid gap-4 md:grid-cols-2">
                <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-4">
                  <p className="text-[10px] font-bold tracking-[0.2em] text-volt">
                    PULLING THE SCORE DOWN
                  </p>
                  <ul className="mt-3 space-y-2.5">
                    {POSITIVES.map((s) => (
                      <li key={s} className="flex items-start gap-2">
                        <BadgeCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-volt" />
                        <span className="text-[11px] leading-relaxed text-zinc-300">{s}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-4">
                  <p className="text-[10px] font-bold tracking-[0.2em] text-amber-400">
                    PUSHING THE SCORE UP
                  </p>
                  <ul className="mt-3 space-y-2.5">
                    {RISKS.map((s) => (
                      <li key={s} className="flex items-start gap-2">
                        <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                        <span className="text-[11px] leading-relaxed text-zinc-300">{s}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-4 rounded-xl bg-white/[0.04] px-3 py-2 text-[10px] leading-relaxed text-zinc-400">
                    Why this matters: these are plain-language reasons for one customer. The Churn
                    Pulse page shows what the model leans on across everyone.
                  </p>
                </div>
              </div>

              {/* recommendation footer */}
              <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-volt/20 bg-volt/[0.06] p-4 sm:flex-row sm:items-center">
                <div className="flex-1">
                  <p className="text-[10px] font-bold tracking-[0.2em] text-volt">
                    HUMAN APPROVAL REQUIRED
                  </p>
                  <p className="mt-1 text-sm font-bold text-white">
                    Recommended: a phone call, drafted for review
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-400">
                    Open complaint first, so a human channel handles service recovery. Nothing is sent until a person approves.
                  </p>
                </div>
                <Link
                  {...link("/pulse")}
                  className="group flex items-center justify-center gap-1.5 rounded-full bg-volt px-5 py-2.5 text-xs font-bold text-[#101502] transition hover:bg-volt-soft"
                >
                  See the evidence
                  <ArrowUpRight className="h-3.5 w-3.5 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </Link>
              </div>
            </div>
          </div>
        </TiltedCard>
      </motion.div>
    </div>
  );
}
/* ------------------------------------------------------------------ */
export default function Explainable() {
  return (
    <section
      id="explainable"
      className="relative flex min-h-[100svh] items-center overflow-hidden bg-coal"
    >
      <div className="relative z-10 mx-auto grid max-w-7xl items-center gap-10 px-5 py-16 sm:px-8 lg:grid-cols-2 lg:gap-12 xl:gap-16">
        <div>
          <motion.p
            initial={{ opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            className="text-xs font-bold tracking-[0.3em]"
          >
            <ShinyText
              text="THE PRINCIPLES"
              className="font-bold text-orange-400/85"
              speed={4}
            />
          </motion.p>
          <motion.h2
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, delay: 0.06 }}
            className="mt-4 text-3xl font-black tracking-tight text-white sm:text-4xl"
          >
            Detect. Explain.
            <br />
            Stay{" "}
            <span className="bg-gradient-to-b from-orange-300 to-orange-600 bg-clip-text text-transparent">
              honest.
            </span>
          </motion.h2>
          <motion.p
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, delay: 0.12 }}
            className="mt-5 text-sm leading-relaxed text-zinc-400 sm:text-base"
          >
            Bank Pulse scores every customer with a Random Forest trained on the bank-churn dataset,
            and says plainly what that score is: a ranking, not a probability. Outcomes are labelled
            observed or simulated, and only observed results feed training and effectiveness
            reports. Nothing is sent without a person's approval.
          </motion.p>

          <div className="mt-7 grid grid-cols-2 gap-x-4 gap-y-5">
            {PROMISES.map((p, i) => (
              <motion.div
                key={p.title}
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: 0.1 + i * 0.06 }}
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-orange-500/25 bg-orange-500/10 text-orange-400">
                  <p.icon className="h-4 w-4" />
                </div>
                <h3 className="mt-2.5 text-[13px] font-bold leading-snug text-white">{p.title}</h3>
                <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">{p.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>

        <DashboardMock />
      </div>
    </section>
  );
}
