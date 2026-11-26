import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "wouter";
import { ArrowUpRight, BriefcaseBusiness, CheckCircle2, CircleAlert, RotateCcw, Sparkles, Target } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Navbar } from "@/components/layout/Navbar";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth";

type Readiness = {
  jobId: string; roleTitle: string; company: string;
  current: { readinessScore: number; atsScore: number; skillMatchScore: number; requiredCompletion: number; preferredCompletion: number };
  resumeCompleteness: number;
  matchedSkills: Array<{ skill: string }>; partialSkills: Array<{ skill: string }>; missingSkills: Array<{ skill: string }>;
  requiredSkills: string[]; preferredSkills: string[]; assumptions: string;
};
type Simulation = { current: Readiness["current"]; projected: Readiness["current"]; difference: number; impacts: Array<{ skill: string; proficiency: string; project: boolean; assessment: boolean; estimatedImpact: number }>; assumptions: string };
type Selection = { skill: string; proficiency: "Beginner" | "Intermediate" | "Advanced"; project: boolean; assessment: boolean };

export default function CareerReadinessPage({ embedded = false, jobId: fixedJobId }: { embedded?: boolean; jobId?: string }) {
  const params = useParams<{ jobId?: string }>();
  const [, navigate] = useLocation();
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const [selectedJob, setSelectedJob] = useState(params.jobId || fixedJobId || "");
  const [selections, setSelections] = useState<Selection[]>([]);
  const { data: jobs } = useQuery<Array<{ jobId: string; jobTitle: string; company: string }>>({ queryKey: ["/api/jobs"], enabled: !embedded });
  const { data: analytics } = useQuery<{ latestAnalysis?: { jobId: string } }>({ queryKey: ["/api/student/analytics"], enabled: isAuthenticated && !selectedJob && !embedded });

  useEffect(() => {
    if (!selectedJob && analytics?.latestAnalysis?.jobId) setSelectedJob(analytics.latestAnalysis.jobId);
  }, [analytics, selectedJob]);
  useEffect(() => setSelections([]), [selectedJob]);

  const { data, isLoading, error } = useQuery<Readiness>({
    queryKey: [`/api/jobs/${selectedJob}/readiness`],
    enabled: isAuthenticated && Boolean(selectedJob),
  });
  const readinessErrorMessage = error instanceof Error ? error.message : "";
  const resumeMissing = readinessErrorMessage.startsWith("409:");
  const simulate = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", `/api/jobs/${selectedJob}/readiness/simulate`, { skills: selections });
      return response.json() as Promise<Simulation>;
    },
  });

  useEffect(() => {
    if (selectedJob && isAuthenticated) {
      simulate.mutate();
    }
  }, [selectedJob, JSON.stringify(selections), isAuthenticated]);

  const chooseJob = (jobId: string) => {
    setSelectedJob(jobId);
    if (!embedded) navigate(`/career-readiness/${jobId}`);
  };
  const allMissing = data ? [...data.partialSkills.map((item) => item.skill), ...data.missingSkills.map((item) => item.skill)] : [];
  const uniqueMissing = Array.from(new Set(allMissing));
  const addSkill = (skill: string) => {
    if (!selections.some((item) => item.skill === skill)) setSelections((items) => [...items, { skill, proficiency: "Intermediate", project: false, assessment: false }]);
  };
  const updateSelection = (skill: string, patch: Partial<Selection>) => setSelections((items) => items.map((item) => item.skill === skill ? { ...item, ...patch } : item));
  const comparison = useMemo(() => data ? [
    { name: "Readiness", current: data.current.readinessScore, projected: simulate.data?.projected.readinessScore ?? data.current.readinessScore },
    { name: "Skill match", current: data.current.skillMatchScore, projected: simulate.data?.projected.skillMatchScore ?? data.current.skillMatchScore },
    { name: "ATS", current: data.current.atsScore, projected: simulate.data?.projected.atsScore ?? data.current.atsScore },
  ] : [], [data, simulate.data]);

  if (authLoading) return embedded ? <p className="text-sm text-muted-foreground">Loading readiness simulator...</p> : <div className="page-shell"><Navbar /><main className="page-content text-muted-foreground">Loading...</main></div>;
  if (!isAuthenticated) return embedded ? <section className="rounded-2xl border border-amber-300/20 bg-amber-300/5 p-6"><p className="font-semibold text-amber-200">Sign in to simulate your career fit.</p><Link href={`/login?next=${encodeURIComponent(`/jobs/${selectedJob}/analyze`)}`} className="btn-primary mt-4">Sign in <ArrowUpRight className="h-4 w-4" /></Link></section> : <div className="page-shell"><Navbar /><main className="page-content max-w-3xl"><section className="glass rounded-2xl p-8"><p className="eyebrow">Career readiness</p><h1 className="mt-3">Sign in to simulate your career fit.</h1><p className="mt-3 text-muted-foreground">Your selected job and profile remain private to your account.</p><Link href="/login?next=/career-readiness" className="btn-primary mt-6">Sign in <ArrowUpRight className="h-4 w-4" /></Link></section></main></div>;

  const Content = embedded ? "div" : "main";
  return <div className={embedded ? "space-y-6" : "page-shell"}>{!embedded && <Navbar />}<Content className={embedded ? "" : "page-content"}>
    {!embedded && <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end"><div><p className="eyebrow">Career Readiness Simulator</p><h1 className="mt-3 text-4xl">See what would move you closer.</h1><p className="mt-3 max-w-2xl text-muted-foreground">Explore a hypothetical improvement plan without changing your resume or profile.</p></div><select value={selectedJob} onChange={(e) => chooseJob(e.target.value)} className="input-modern w-full md:w-72"><option value="">Select a job</option>{jobs?.map((job) => <option key={job.jobId} value={job.jobId}>{job.jobTitle} · {job.company}</option>)}</select></div>}
    {!embedded && !selectedJob && <section className="glass mt-8 rounded-2xl p-8 text-center"><BriefcaseBusiness className="mx-auto h-8 w-8 text-primary" /><h2 className="mt-4">Choose a target role</h2><p className="mt-2 text-muted-foreground">Select a job from the library to calculate readiness.</p><Link href="/jobs" className="btn-primary mt-5">Browse jobs</Link></section>}
    {isLoading && <p className="mt-8 text-muted-foreground">Calculating readiness...</p>}
    {error && <section role="alert" className="glass mt-8 rounded-2xl p-6"><CircleAlert className="text-destructive" /><p className="mt-3 font-semibold">{resumeMissing ? "Upload a saved resume to calculate readiness" : "Readiness data unavailable"}</p><p className="mt-2 text-sm text-muted-foreground">{resumeMissing ? "Your job-specific simulation needs a saved resume." : readinessErrorMessage}</p>{resumeMissing && <Link href="/resume" className="btn-secondary mt-4">Upload resume</Link>}</section>}
    {data && <div className={embedded ? "space-y-6" : "mt-8 space-y-6"}>
      {embedded && <div><p className="eyebrow">Readiness simulator</p><h2 className="mt-2 text-2xl">What could improve your fit?</h2><p className="mt-2 text-sm text-muted-foreground">Explore hypothetical progress for this role. Your saved resume and profile are not changed.</p></div>}
      <div className="grid gap-4 lg:grid-cols-[1.35fr_.65fr]">
        <section className="glass rounded-2xl p-6"><div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs text-muted-foreground">{data.company}</p><h2 className="mt-2 text-2xl">{data.roleTitle}</h2></div><span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">{data.jobId}</span></div>
          <div className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Readiness" value={data.current.readinessScore} suffix="%" /><Metric label="Skill match" value={data.current.skillMatchScore} suffix="%" /><Metric label="Required skills" value={data.current.requiredCompletion} suffix="%" /><Metric label="Preferred skills" value={data.current.preferredCompletion} suffix="%" /></div>
          <div className="mt-6 h-64 rounded-xl bg-white/[0.02] p-3"><ResponsiveContainer width="100%" height="100%"><BarChart data={comparison} margin={{ left: -20 }}><CartesianGrid stroke="rgba(255,255,255,.06)" vertical={false} /><XAxis dataKey="name" tick={{ fill: "#94a3b8", fontSize: 12 }} /><YAxis tick={{ fill:"#94a3b8", fontSize:11 }} domain={[0,100]} /><Tooltip contentStyle={{ background:"#111827", border:"1px solid rgba(255,255,255,.1)", borderRadius:12 }} /><Bar dataKey="current" fill="#64748b" radius={[5,5,0,0]} /><Bar dataKey="projected" fill="#34d399" radius={[5,5,0,0]} /></BarChart></ResponsiveContainer></div>
        </section>
        <aside className="glass rounded-2xl p-6"><p className="eyebrow">Profile overview</p><div className="mt-5 space-y-5"><SkillSummary title="Strong skills" tone="text-emerald-400" icon={<CheckCircle2 />} items={data.matchedSkills.map((item) => item.skill)} /><SkillSummary title="Needs improvement" tone="text-amber-300" icon={<Sparkles />} items={data.partialSkills.map((item) => item.skill)} /><SkillSummary title="Missing skills" tone="text-destructive" icon={<CircleAlert />} items={data.missingSkills.map((item) => item.skill)} /></div><p className="mt-5 border-t border-white/[0.07] pt-4 text-xs text-muted-foreground">Resume/profile completion: {data.resumeCompleteness}%</p></aside>
      </div>
      <section className="glass rounded-2xl p-6"><div className="flex flex-wrap items-start justify-between gap-4"><div><p className="eyebrow">Hypothetical improvements</p><h2 className="mt-2 text-2xl">What-if simulation</h2></div><button className="btn-secondary" onClick={() => setSelections([])}><RotateCcw className="h-4 w-4" />Reset</button></div>
        <div className="mt-6 grid gap-6 lg:grid-cols-[.8fr_1.2fr]"><div><p className="text-sm font-semibold">Available missing skills</p><div className="mt-3 flex max-h-64 flex-wrap gap-2 overflow-y-auto">{uniqueMissing.map((skill) => <button key={skill} onClick={() => addSkill(skill)} className={`rounded-full px-3 py-1.5 text-xs transition ${selections.some((item) => item.skill === skill) ? "bg-primary text-primary-foreground" : "border border-white/10 bg-white/[0.04] hover:border-primary/40"}`}>+ {skill}</button>)}</div></div>
          <div className="grid gap-4 sm:grid-cols-3"><ScoreCard label="Current" value={data.current.readinessScore} /><ScoreCard label="Projected" value={simulate.data?.projected.readinessScore ?? data.current.readinessScore} highlight /><ScoreCard label="Difference" value={simulate.data?.difference ?? 0} suffix=" pts" /></div>
        </div>
        {selections.length > 0 && <div className="mt-6 space-y-3">{selections.map((item) => <div key={item.skill} className="grid gap-3 rounded-xl border border-white/[0.07] bg-white/[0.025] p-4 md:grid-cols-[1fr_180px_auto_auto] md:items-center"><div><p className="font-semibold">{item.skill}</p><p className="mt-1 text-xs text-muted-foreground">Estimated impact: {simulate.data?.impacts.find((impact) => impact.skill === item.skill)?.estimatedImpact ?? 0} readiness points</p></div><select value={item.proficiency} onChange={(e) => updateSelection(item.skill, { proficiency: e.target.value as Selection["proficiency"] })} className="input-modern py-2"><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select><label className="text-xs text-muted-foreground"><input type="checkbox" checked={item.project} onChange={(e) => updateSelection(item.skill, { project: e.target.checked })} className="mr-2" />Relevant project</label><label className="text-xs text-muted-foreground"><input type="checkbox" checked={item.assessment} onChange={(e) => updateSelection(item.skill, { assessment: e.target.checked })} className="mr-2" />Skill assessment</label></div>)}</div>}
        {simulate.isError && <p role="alert" className="mt-4 text-sm text-destructive">{simulate.error instanceof Error ? simulate.error.message : "The readiness simulation could not be calculated."}</p>}
        {simulate.data && <p className="mt-5 rounded-xl border border-primary/15 bg-primary/[0.04] p-4 text-xs leading-5 text-muted-foreground">{simulate.data.assumptions}</p>}
      </section>
      <div className="flex justify-end"><Link href={`/learning-roadmap/${data.jobId}`} className="btn-primary">Open learning roadmap <ArrowUpRight className="h-4 w-4" /></Link></div>
    </div>}
  </Content></div>;
}

function Metric({ label, value, suffix }: { label: string; value: number; suffix: string }) { return <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 text-3xl font-semibold text-primary">{value}{suffix}</p></div>; }
function SkillSummary({ title, tone, icon, items }: { title: string; tone: string; icon: React.ReactNode; items: string[] }) { return <div><p className={`flex items-center gap-2 text-sm font-semibold ${tone}`}>{icon}{title}</p><ul className="mt-2 space-y-1 text-xs text-muted-foreground">{items.length ? items.slice(0, 7).map((item) => <li key={item}>{item}</li>) : <li>None identified</li>}</ul></div>; }
function ScoreCard({ label, value, suffix = "%", highlight = false }: { label: string; value: number; suffix?: string; highlight?: boolean }) { return <div className={`rounded-xl border p-4 ${highlight ? "border-primary/30 bg-primary/[0.06]" : "border-white/[0.07] bg-white/[0.025]"}`}><p className="text-xs text-muted-foreground">{label}</p><p className={`mt-2 text-3xl font-semibold ${highlight ? "text-primary" : ""}`}>{value}{suffix}</p></div>; }
