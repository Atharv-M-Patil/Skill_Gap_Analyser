import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { Check, ChevronDown, ExternalLink, Flame, Gauge, NotebookPen, Target } from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth";

type ChecklistItem = { id: string; title: string; completed: boolean };
type Lesson = { id: string; title: string; description: string; difficulty: string; durationMinutes: number; skill: string; objective: string; checklist: ChecklistItem[]; completed: boolean; notes: string; resources: Array<{ platform: string; title: string; type: string; url: string }>; practiceTask: string };
type Module = { id: string; title: string; skill: string; lessons: Lesson[] };
type Phase = { id: string; title: string; description: string; modules: Module[] };
type Roadmap = {
  jobId: string; roleTitle: string; phases: Phase[]; skillStates: Record<string, string>; evidence: Array<{ skill: string; state: string; description: string; createdAt: string }>;
  progress: { completedLessons: number; totalLessons: number; percentage: number; completedModules: number; totalModules: number; estimatedMinutes: number; phaseProgress: Array<{ id: string; title: string; completed: number; total: number; percentage: number }> };
  nextLesson: Lesson | null; activity: { dates: string[]; currentStreak: number; longestStreak: number };
};

export default function LearningRoadmapPage() {
  const params = useParams<{ jobId?: string }>();
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const queryClient = useQueryClient();
  const [jobId, setJobId] = useState(params.jobId || "");
  const [openLesson, setOpenLesson] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [evidenceSkill, setEvidenceSkill] = useState("");
  const [evidenceType, setEvidenceType] = useState("project");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [evidenceScore, setEvidenceScore] = useState("");
  const [evidenceDescription, setEvidenceDescription] = useState("");
  const { data: jobs } = useQuery<Array<{ jobId: string; jobTitle: string; company: string }>>({ queryKey: ["/api/jobs"] });
  const { data: analytics } = useQuery<{ latestAnalysis?: { jobId: string } }>({ queryKey: ["/api/student/analytics"], enabled: isAuthenticated });
  useEffect(() => { if (!jobId && analytics?.latestAnalysis?.jobId) setJobId(analytics.latestAnalysis.jobId); }, [analytics, jobId]);

  const { data, isLoading, error } = useQuery<Roadmap>({
    queryKey: [`/api/jobs/${jobId}/roadmap`],
    enabled: isAuthenticated && Boolean(jobId),
  });
  useEffect(() => {
    if (data?.nextLesson) setOpenLesson((current) => current || data.nextLesson?.id || null);
  }, [data?.nextLesson?.id]);

  const updateLesson = useMutation({
    mutationFn: async ({ lessonId, patch }: { lessonId: string; patch: { checklist?: ChecklistItem[]; completed?: boolean; notes?: string } }) => {
      await apiRequest("PATCH", `/api/jobs/${jobId}/roadmap/lessons/${lessonId}`, patch);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [`/api/jobs/${jobId}/roadmap`] }),
  });
  const submitEvidence = useMutation({
    mutationFn: async () => apiRequest("POST", `/api/jobs/${jobId}/roadmap/evidence`, { skill: evidenceSkill, type: evidenceType, url: evidenceUrl || undefined, score: evidenceType === "assessment" ? Number(evidenceScore) : undefined, description: evidenceDescription }),
    onSuccess: () => {
      setEvidenceDescription("");
      setEvidenceUrl("");
      setEvidenceScore("");
      queryClient.invalidateQueries({ queryKey: [`/api/jobs/${jobId}/roadmap`] });
    },
  });

  if (authLoading) return <div className="page-shell"><Navbar /><main className="page-content">Loading...</main></div>;
  if (!isAuthenticated) return <div className="page-shell"><Navbar /><main className="page-content max-w-3xl"><section className="glass rounded-2xl p-8"><p className="eyebrow">Learning roadmap</p><h1 className="mt-3">Sign in to track your progress.</h1><p className="mt-3 text-muted-foreground">Lessons, notes, and proof are private to your account.</p><Link href="/login?next=/learning-roadmap" className="btn-primary mt-6">Sign in</Link></section></main></div>;

  return <div className="page-shell"><Navbar /><main className="page-content">
    <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end"><div><p className="eyebrow">Personalized learning tracker</p><h1 className="mt-3 text-4xl">{data ? `${data.roleTitle} roadmap` : "Learning roadmap"}</h1></div><select value={jobId} onChange={(e) => setJobId(e.target.value)} className="input-modern w-full md:w-72"><option value="">Select a job</option>{jobs?.map((job) => <option key={job.jobId} value={job.jobId}>{job.jobTitle} · {job.company}</option>)}</select></div>
    {!jobId && <section className="glass mt-8 rounded-2xl p-8 text-center"><Target className="mx-auto h-8 w-8 text-primary" /><h2 className="mt-4">Choose a target role</h2><Link href="/jobs" className="btn-primary mt-5">Browse jobs</Link></section>}
    {isLoading && <p className="mt-8 text-muted-foreground">Building your roadmap...</p>}
    {error && <section className="glass mt-8 rounded-2xl p-6 text-destructive">Unable to load the roadmap.</section>}
    {data && <div className="mt-8 space-y-6">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4"><Stat label="Overall completion" value={`${data.progress.percentage}%`} detail={`${data.progress.completedLessons} of ${data.progress.totalLessons} lessons`} /><Stat label="Modules" value={`${data.progress.completedModules}/${data.progress.totalModules}`} detail="completed" /><Stat label="Estimated time" value={`${Math.ceil(data.progress.estimatedMinutes / 60)}h`} detail="remaining roadmap" /><Stat label="Learning streak" value={`${data.activity.currentStreak} days`} detail={`Longest: ${data.activity.longestStreak} days`} /></div>
      <div className="h-2 overflow-hidden rounded-full bg-white/[0.07]"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${data.progress.percentage}%` }} /></div>
      <div className="grid gap-6 lg:grid-cols-[1.45fr_.55fr]">
        <div className="space-y-5">{data.phases.map((phase) => {
          const phaseProgress = data.progress.phaseProgress.find((item) => item.id === phase.id);
          return <section key={phase.id} className="glass rounded-2xl p-5"><div className="flex items-start justify-between gap-4"><div><p className="eyebrow">{phase.title}</p><p className="mt-2 text-xs text-muted-foreground">{phase.description}</p></div><span className="text-sm font-semibold text-primary">{phaseProgress?.percentage ?? 0}%</span></div><div className="mt-4 h-1.5 rounded-full bg-white/[0.07]"><div className="h-full rounded-full bg-primary" style={{ width: `${phaseProgress?.percentage ?? 0}%` }} /></div>
            <div className="mt-4 space-y-3">{phase.modules.map((module) => <ModuleCard key={module.id} module={module} openLesson={openLesson} setOpenLesson={setOpenLesson} notes={notes} setNotes={setNotes} onUpdate={(lessonId, patch) => updateLesson.mutate({ lessonId, patch })} />)}</div>
          </section>;
        })}</div>
        <aside className="space-y-4">
          {data.nextLesson && <div className="glass rounded-2xl p-5"><p className="eyebrow">Continue learning</p><h2 className="mt-2">{data.nextLesson.title}</h2><p className="mt-2 text-xs leading-5 text-muted-foreground">{data.nextLesson.description}</p><button className="btn-primary mt-4" onClick={() => setOpenLesson(data.nextLesson?.id || null)}>Continue lesson</button></div>}
          <div className="glass rounded-2xl p-5"><p className="text-sm font-semibold">Skill states</p><div className="mt-4 space-y-2">{Object.entries(data.skillStates).map(([skill, state]) => <div key={skill} className="flex items-center justify-between gap-3 rounded-lg bg-white/[0.025] px-3 py-2"><span className="text-xs">{skill}</span><span className={`text-[10px] ${state === "Evidence submitted" ? "text-primary" : state === "Practiced" ? "text-emerald-400" : "text-muted-foreground"}`}>{state}</span></div>)}</div></div>
          <div className="glass rounded-2xl p-5"><p className="flex items-center gap-2 text-sm font-semibold"><Gauge className="h-4 w-4 text-primary" />Submit skill evidence</p><label className="mt-4 block text-xs text-muted-foreground">Skill<select value={evidenceSkill} onChange={(e) => setEvidenceSkill(e.target.value)} className="input-modern mt-2"><option value="">Select skill</option>{Object.keys(data.skillStates).map((skill) => <option key={skill}>{skill}</option>)}</select></label><label className="mt-3 block text-xs text-muted-foreground">Evidence type<select value={evidenceType} onChange={(e) => setEvidenceType(e.target.value)} className="input-modern mt-2"><option value="github">GitHub repository</option><option value="project">Project URL</option><option value="assessment">Assessment score</option><option value="task">Practical task</option></select></label>{evidenceType === "assessment" ? <label className="mt-3 block text-xs text-muted-foreground">Score (0-100)<input type="number" min="0" max="100" value={evidenceScore} onChange={(e) => setEvidenceScore(e.target.value)} className="input-modern mt-2" /></label> : <label className="mt-3 block text-xs text-muted-foreground">URL<input value={evidenceUrl} onChange={(e) => setEvidenceUrl(e.target.value)} placeholder="https://" className="input-modern mt-2" /></label>}<label className="mt-3 block text-xs text-muted-foreground">Description<textarea value={evidenceDescription} onChange={(e) => setEvidenceDescription(e.target.value)} placeholder="What did you build or complete?" className="input-modern mt-2 min-h-20" /></label><button disabled={!evidenceSkill || !evidenceDescription || (evidenceType === "assessment" && (evidenceScore === "" || Number(evidenceScore) < 0 || Number(evidenceScore) > 100)) || submitEvidence.isPending} onClick={() => submitEvidence.mutate()} className="btn-primary mt-4 w-full">{submitEvidence.isPending ? "Submitting..." : "Submit evidence"}</button>{submitEvidence.isSuccess && <p className="mt-3 text-xs text-primary">Evidence submitted as self-reported. It is not automatically verified.</p>}</div>
        </aside>
      </div>
    </div>}
  </main></div>;
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) { return <div className="glass rounded-2xl p-5"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 text-3xl font-semibold">{value}</p><p className="mt-1 text-xs text-muted-foreground">{detail}</p></div>; }

function ModuleCard({ module, openLesson, setOpenLesson, notes, setNotes, onUpdate }: { module: Module; openLesson: string | null; setOpenLesson: (id: string | null) => void; notes: Record<string, string>; setNotes: React.Dispatch<React.SetStateAction<Record<string, string>>>; onUpdate: (lessonId: string, patch: { checklist?: ChecklistItem[]; completed?: boolean; notes?: string }) => void }) {
  const completed = module.lessons.filter((lesson) => lesson.completed).length;
  const percentage = module.lessons.length ? Math.round((completed / module.lessons.length) * 100) : 0;
  return <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4"><div className="flex items-center justify-between"><div><p className="font-semibold">{module.title}</p><p className="mt-1 text-xs text-muted-foreground">{completed}/{module.lessons.length} lessons · {percentage}%</p></div><div className="h-10 w-10 rounded-full border-4 border-primary/20 text-center text-[10px] leading-8">{percentage}%</div></div><div className="mt-3 h-1 rounded-full bg-white/[0.07]"><div className="h-full rounded-full bg-primary" style={{ width: `${percentage}%` }} /></div>
    <div className="mt-3 space-y-2">{module.lessons.map((lesson) => {
      const checkedCount = lesson.checklist.filter((item) => item.completed).length;
      const checklistProgress = lesson.checklist.length ? Math.round((checkedCount / lesson.checklist.length) * 100) : 0;
      return <div key={lesson.id} className="rounded-lg border border-white/[0.06]"><button onClick={() => setOpenLesson(openLesson === lesson.id ? null : lesson.id)} className="flex w-full items-center gap-3 px-3 py-3 text-left"><span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${lesson.completed ? "border-primary bg-primary text-primary-foreground" : "border-white/20"}`}>{lesson.completed && <Check className="h-3 w-3" />}</span><span className="flex-1"><span className="block text-sm font-medium">{lesson.title}</span><span className="mt-1 block text-[10px] text-muted-foreground">{lesson.difficulty} · {lesson.durationMinutes} min · {lesson.skill}</span></span><ChevronDown className={`h-4 w-4 transition ${openLesson === lesson.id ? "rotate-180" : ""}`} /></button>{openLesson === lesson.id && <div className="border-t border-white/[0.06] p-4 sm:p-5"><p className="text-sm leading-6 text-muted-foreground">{lesson.description}</p><p className="mt-4 text-sm leading-6"><span className="font-semibold">Learning objective:</span> <span className="text-muted-foreground">{lesson.objective}</span></p><p className="mt-4 rounded-lg bg-primary/[0.04] p-4 text-sm leading-6"><span className="font-semibold text-primary">Practice:</span> {lesson.practiceTask}</p>
      <div className="mt-5 rounded-xl border border-white/[0.08] bg-black/10 p-4 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-base font-semibold">Lesson checklist</p><span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">{checkedCount} of {lesson.checklist.length} complete</span></div><div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/[0.08]"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${checklistProgress}%` }} /></div><div className="mt-4 space-y-2">{lesson.checklist.map((item) => <label key={item.id} className={`flex min-h-14 cursor-pointer items-center gap-4 rounded-lg border px-4 py-3 transition-colors ${item.completed ? "border-primary/20 bg-primary/[0.05]" : "border-white/[0.06] bg-white/[0.025] hover:border-white/15"}`}><input type="checkbox" checked={item.completed} onChange={(e) => onUpdate(lesson.id, { checklist: lesson.checklist.map((check) => check.id === item.id ? { ...check, completed: e.target.checked } : check) })} className="h-5 w-5 shrink-0 accent-primary" /><span className={`text-sm leading-6 ${item.completed ? "text-foreground" : "text-muted-foreground"}`}>{item.title}</span></label>)}</div></div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">{lesson.resources.map((resource) => <a key={`${resource.platform}-${resource.url}`} href={resource.url} target="_blank" rel="noreferrer" className="rounded-lg border border-white/[0.07] p-3 hover:border-primary/40"><p className="text-xs font-semibold">{resource.platform}</p><p className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground">{resource.title}<ExternalLink className="h-3 w-3" /></p><p className="mt-1 text-[9px] text-primary">{resource.type}</p></a>)}</div>
      <div className="mt-4"><p className="flex items-center gap-2 text-xs font-semibold"><NotebookPen className="h-3.5 w-3.5 text-primary" />Personal notes</p><textarea value={notes[lesson.id] ?? lesson.notes} onChange={(e) => setNotes((current) => ({ ...current, [lesson.id]: e.target.value }))} onBlur={() => onUpdate(lesson.id, { notes: notes[lesson.id] ?? lesson.notes })} className="input-modern mt-2 min-h-24" placeholder="Write what you learned..." /></div>
      <button onClick={() => onUpdate(lesson.id, { completed: !lesson.completed })} className={lesson.completed ? "btn-secondary mt-4" : "btn-primary mt-4"}>{lesson.completed ? "Undo completion" : "Mark lesson complete"}</button>
    </div>}</div>;
    })}</div></div>;
}
