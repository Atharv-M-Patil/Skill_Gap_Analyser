import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  BarChart3,
  BriefcaseBusiness,
  CheckCircle2,
  FileText,
  Search,
  Sparkles,
  Target,
} from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
import { useAuth } from "@/lib/auth";

type PlatformStats = { postings: number; companies: number; roleFamilies: number };
type StudentAnalytics = {
  hasResume: boolean;
  latestAnalysis?: { jobId: string; atsScore: number; skillMatchScore: number };
};

export default function Home() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const { data: stats } = useQuery<PlatformStats>({ queryKey: ["/api/platform/stats"] });
  const { data: analytics } = useQuery<StudentAnalytics>({
    queryKey: ["/api/student/analytics"],
    enabled: isAuthenticated,
  });

  const latestAnalysis = analytics?.latestAnalysis;
  const gettingStartedHref = !isAuthenticated
    ? "/login?next=%2Fstudent"
    : analytics?.hasResume
      ? "/jobs"
      : "/resume";
  const gettingStartedLabel = !isAuthenticated
    ? "Sign in to get started"
    : analytics?.hasResume
      ? "Choose a target role"
      : "Save your resume";

  return (
    <div className="page-shell">
      <Navbar />
      <main>
        <section className="relative isolate overflow-hidden">
          <div className="pointer-events-none absolute -right-36 -top-20 h-[32rem] w-[32rem] rounded-full bg-primary/[0.12] blur-3xl" />
          <div className="pointer-events-none absolute -bottom-28 -left-40 h-96 w-96 rounded-full bg-accent/[0.07] blur-3xl" />
          <div className="page-content relative grid items-center gap-12 py-16 sm:py-20 xl:min-h-[650px] xl:grid-cols-[1.05fr_.95fr] xl:gap-16">
            <div className="max-w-3xl">
              <div className="eyebrow mb-5 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/[0.06] px-3 py-1.5">
                <Sparkles className="h-3.5 w-3.5" />
                Career intelligence for students
              </div>
              <h1 className="text-5xl font-semibold leading-[1.04] tracking-[-0.045em] sm:text-6xl xl:text-7xl">
                Turn your <span className="gradient-text">potential</span> into placement momentum.
              </h1>
              <p className="mt-6 max-w-2xl text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">
                Build a stronger resume, find roles that fit, and see the specific skills to strengthen before your next application.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href={isAuthenticated ? "/student" : "/login?next=%2Fstudent"} className="btn-primary min-h-12 px-5">
                  {isAuthenticated ? "Open my dashboard" : "Get started"}
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
                <Link href="/jobs" className="btn-secondary min-h-12 px-5">
                  Explore opportunities
                  <BriefcaseBusiness className="h-4 w-4" />
                </Link>
              </div>
              <div className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-sm text-muted-foreground">
                {["Private resume vault", "Job-specific skill analysis", "Actionable learning plans"].map((item) => (
                  <span key={item} className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-primary" />
                    {item}
                  </span>
                ))}
              </div>
            </div>

            <section aria-label="Career workspace overview" className="relative mx-auto w-full max-w-xl xl:ml-auto">
              <div className="pointer-events-none absolute -inset-4 rounded-[2rem] bg-gradient-to-br from-primary/10 via-transparent to-accent/10 blur-xl" />
              <div className="glass relative rounded-3xl p-4 shadow-2xl shadow-black/30 sm:p-6">
                <div className="rounded-2xl border border-white/[0.08] bg-background/70 p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08] pb-5">
                    <div>
                      <p className="eyebrow">Opportunity pulse</p>
                      <h2 className="mt-2 text-xl font-semibold sm:text-2xl">Make your next move count.</h2>
                    </div>
                    <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-400/[0.06] px-2.5 py-1 text-[11px] font-medium text-emerald-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      Live data
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 py-5">
                    <Metric label="Open roles" value={stats ? String(stats.postings) : "—"} tone="text-primary" />
                    <Metric label="Companies" value={stats ? String(stats.companies) : "—"} tone="text-accent" />
                    <Metric label="Role families" value={stats ? String(stats.roleFamilies) : "—"} tone="text-emerald-300" />
                    <Metric
                      label="Your latest ATS fit"
                      value={latestAnalysis ? `${latestAnalysis.atsScore}%` : authLoading ? "…" : "—"}
                      tone={latestAnalysis ? "text-primary" : "text-muted-foreground"}
                    />
                  </div>

                  <div className="rounded-xl border border-primary/15 bg-primary/[0.045] p-4 sm:p-5">
                    {latestAnalysis ? (
                      <>
                        <div className="flex items-start gap-3">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                            <Target className="h-5 w-5" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold">Your latest job analysis</p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {latestAnalysis.jobId} · {latestAnalysis.skillMatchScore}% skill match
                            </p>
                          </div>
                        </div>
                        <Link href={`/jobs/${latestAnalysis.jobId}/analyze`} className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline">
                          Review your report <ArrowUpRight className="h-4 w-4" />
                        </Link>
                      </>
                    ) : (
                      <>
                        <div className="flex items-start gap-3">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                            <Target className="h-5 w-5" />
                          </span>
                          <div>
                            <p className="text-sm font-semibold">
                              {isAuthenticated ? "Your next step" : "A workspace built around you"}
                            </p>
                            <p className="mt-1 text-sm leading-6 text-muted-foreground">
                              {isAuthenticated
                                ? analytics?.hasResume
                                  ? "Choose a role to compare its requirements with your saved resume."
                                  : "Save your resume once to unlock private, job-specific analysis."
                                : "Sign in to save your resume and track progress across opportunities."}
                            </p>
                          </div>
                        </div>
                        <Link href={gettingStartedHref} className="btn-secondary mt-4 w-full justify-center">
                          {gettingStartedLabel} <ArrowUpRight className="h-4 w-4" />
                        </Link>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <div className="absolute -bottom-5 -right-3 hidden items-center gap-2 rounded-xl border border-white/10 bg-card/95 px-4 py-3 text-xs shadow-xl sm:flex">
                <CheckCircle2 className="h-4 w-4 text-primary" />
                <span className="text-muted-foreground">One clear next step at a time</span>
              </div>
            </section>
          </div>
        </section>

        <section className="border-y border-white/[0.07] bg-white/[0.02]">
          <div className="page-content py-14 sm:py-16">
            <div className="mb-9 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="max-w-2xl">
                <p className="eyebrow">One connected workflow</p>
                <h2 className="mt-3 text-3xl sm:text-4xl">Everything you need to move forward.</h2>
                <p className="mt-3 leading-6 text-muted-foreground">
                  Prepare with purpose, focus on roles that fit, and turn skill gaps into a practical plan.
                </p>
              </div>
              <Link href="/jobs" className="inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-primary hover:underline">
                Browse roles <ArrowUpRight className="h-4 w-4" />
              </Link>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <Feature
                href="/resume"
                icon={<FileText />}
                number="01"
                title="Prepare your story"
                text="Build or save one resume, then reuse it for every job-specific analysis."
              />
              <Feature
                href="/jobs"
                icon={<Search />}
                number="02"
                title="Find the right role"
                text="Explore individual opportunities and understand the skills each one needs."
              />
              <Feature
                href="/screener"
                icon={<BarChart3 />}
                number="03"
                title="Improve with evidence"
                text="See what already matches, what is missing, and how to build stronger proof."
              />
            </div>
          </div>
        </section>
      </main>
      <footer className="page-content flex flex-col gap-2 py-7 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <span>ResumeHub · Career intelligence for ambitious students</span>
        <span>REVA University academic project</span>
      </footer>
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.035] p-3.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`mt-2 text-2xl font-semibold tracking-tight ${tone}`}>{value}</p>
    </div>
  );
}

function Feature({ href, icon, number, title, text }: { href: string; icon: React.ReactNode; number: string; title: string; text: string }) {
  return (
    <Link href={href} className="glass glass-hover group rounded-2xl p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:p-6">
      <div className="flex items-center justify-between">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">{icon}</span>
        <span className="font-mono text-xs text-muted-foreground">{number}</span>
      </div>
      <div className="mt-5 flex items-center justify-between gap-3">
        <h3 className="text-lg font-semibold">{title}</h3>
        <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
      </div>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{text}</p>
    </Link>
  );
}
