import { Navbar } from "@/components/layout/Navbar";
import { useEffect, useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Upload, FileText, BarChart2, CheckCircle2, AlertTriangle, Zap, RotateCcw, ExternalLink } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { extractTextFromFile } from "@/lib/pdf-reader";
import { useAuth } from "@/lib/auth";
import { normalizeSkill, skillMatchesText } from "@shared/skill-matching";

// PDF/DOCX extraction handled by shared lib/pdf-reader.ts

// ── Smart JD keyword extraction ─────────────────────────────────────────────
// Strategy: only extract things that are actually skills/tools/qualifications
// NOT random sentence fragments

// Master list of known tech/skill terms — used for exact matching
const KNOWN_TERMS: string[] = [
  // Languages
  "JavaScript","TypeScript","Python","Java","C++","C#","C","Go","Rust","PHP","Swift","Kotlin","Scala","Ruby","R","MATLAB","Dart","Perl","Haskell","Elixir","Clojure","Groovy","Lua","Julia","Bash","Shell","PowerShell","VBA","COBOL","Fortran","Assembly",
  // Frontend
  "React","Vue","Angular","Next.js","Nuxt.js","Svelte","Remix","Gatsby","jQuery","Bootstrap","Tailwind","Tailwind CSS","Material UI","Chakra UI","Ant Design","Redux","Zustand","MobX","Recoil","Webpack","Vite","Babel","Rollup","Parcel","SASS","LESS","CSS","HTML","HTML5","CSS3","XML","JSON","GraphQL","REST","REST API","SOAP","WebSocket","gRPC","tRPC",
  // Backend
  "Node.js","Express","Express.js","Django","Flask","FastAPI","Spring","Spring Boot","Laravel","Rails","Ruby on Rails","ASP.NET",".NET","NestJS","Gin","Echo","Fiber","Actix","Rocket","Hapi","Koa","Fastify","Strapi","Prisma","Sequelize","TypeORM","Hibernate","SQLAlchemy",
  // Databases
  "MySQL","PostgreSQL","MongoDB","Redis","SQLite","Oracle","SQL Server","MariaDB","Cassandra","DynamoDB","Firebase","Firestore","Supabase","CouchDB","Neo4j","InfluxDB","Elasticsearch","Solr","Snowflake","BigQuery","Redshift","Hive","HBase","Cosmos DB",
  // Cloud & DevOps
  "AWS","Azure","GCP","Google Cloud","Docker","Kubernetes","Terraform","Ansible","Jenkins","GitHub Actions","GitLab CI","CircleCI","Travis CI","ArgoCD","Helm","Prometheus","Grafana","Datadog","New Relic","Splunk","ELK","Nginx","Apache","Linux","Ubuntu","CentOS","Debian","Unix","Bash","CI/CD","DevOps","SRE","IaC",
  // Tools
  "Git","GitHub","GitLab","Bitbucket","Jira","Confluence","Notion","Slack","Figma","Sketch","Adobe XD","Postman","Swagger","OpenAPI","Insomnia","VS Code","IntelliJ","Eclipse","Xcode","Android Studio","Vim","Neovim",
  // Data & ML
  "Machine Learning","Deep Learning","NLP","Computer Vision","Data Science","Data Analysis","Data Engineering","Data Visualization","Pandas","NumPy","SciPy","Matplotlib","Seaborn","Plotly","TensorFlow","PyTorch","Keras","Scikit-Learn","XGBoost","LightGBM","Hugging Face","OpenAI","LangChain","Spark","Hadoop","Kafka","Airflow","dbt","Tableau","Power BI","Looker","Metabase","Excel","SPSS","SAS","R Studio",
  // Mobile
  "React Native","Flutter","Android","iOS","Swift","Kotlin","Ionic","Expo","Xamarin","Cordova",
  // Testing
  "Jest","Mocha","Chai","Jasmine","Cypress","Playwright","Selenium","Pytest","JUnit","TestNG","Vitest","Testing Library","Storybook",
  // Methodologies
  "Agile","Scrum","Kanban","SAFe","Waterfall","TDD","BDD","DDD","SOLID","OOP","Microservices","Serverless","Event-Driven","CQRS","Clean Architecture",
  // Soft skills / qualifications that ATS checks
  "Communication","Problem Solving","Teamwork","Leadership","Analytical","Critical Thinking","Time Management","Collaboration","Presentation","Documentation",
  // Certifications
  "AWS Certified","Azure Certified","GCP Certified","PMP","CISSP","CPA","CFA","CCNA","CCNP","CompTIA","Scrum Master","Product Owner",
];

export function extractJDKeywords(jd: string): string[] {
  const found = new Map<string, string>();
  const terms = [...KNOWN_TERMS].sort((a, b) => b.length - a.length);
  for (const term of terms) {
    if (term === "C" && !/\bC\s+(?:programming|language)\b/i.test(jd)) continue;
    if (term === "R" && !/\bR\s+(?:programming|language)\b/i.test(jd)) continue;
    if (skillMatchesText(jd, term)) {
      const canonical = normalizeSkill(term);
      if (!found.has(canonical)) found.set(canonical, term);
    }
  }
  return Array.from(found.values());
}

export function runATS(resume: string, jd: string) {
  const jdKeywords = extractJDKeywords(jd);
  const matched = jdKeywords.filter((keyword) => skillMatchesText(resume, keyword));
  const missing = jdKeywords.filter((keyword) => !skillMatchesText(resume, keyword));
  const skillScore = jdKeywords.length ? Math.round((matched.length / jdKeywords.length) * 100) : 0;

  const sec = {
    contact:    /\b(email|phone|linkedin|github|@)\b/i.test(resume),
    summary:    /\b(summary|objective|profile|about)\b/i.test(resume),
    experience: /\b(experience|work|employment|internship)\b/i.test(resume),
    education:  /\b(education|university|college|degree|b\.?tech|bachelor|master|bca|mca)\b/i.test(resume),
    skills:     /\b(skills|technologies|tech stack|proficient)\b/i.test(resume),
  };
  const sectionScore = Math.round((Object.values(sec).filter(Boolean).length / 5) * 100);

  const verbs = ["developed","implemented","built","designed","led","optimized","delivered","engineered","created","managed","architected","deployed","automated","reduced","increased","improved","launched","integrated","migrated","collaborated","maintained","refactored","tested","documented"];
  const verbsFound = verbs.filter((verb) => new RegExp(`\\b${verb}\\b`, "i").test(resume));
  const verbScore = Math.min(100, Math.round((verbsFound.length / 8) * 100));

  const qm = resume.match(/\d+\s*(%|percent|x\b|users|customers|engineers|team members|projects|services|ms\b|seconds|hours|days|weeks|months)/gi) ?? [];
  const impactScore = Math.min(100, qm.length * 15);

  const titleM = jd.match(/\b(software engineer|frontend developer|backend developer|full.?stack|data scientist|data analyst|devops engineer|machine learning engineer|android developer|ios developer|product manager|ui.?ux designer|cloud engineer|security engineer)\b/i);
  const roleScore = titleM ? (new RegExp(`\\b${titleM[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(resume) ? 100 : 40) : 60;

  const jdDeg = /\b(b\.?tech|bachelor|degree|engineering|computer science)\b/i.test(jd);
  const resDeg = /\b(b\.?tech|bachelor|degree|engineering|computer science|bca|mca)\b/i.test(resume);
  const eduScore = jdDeg ? (resDeg ? 100 : 30) : 80;

  const overall = Math.round(skillScore * 0.55 + sectionScore * 0.15 + verbScore * 0.10 + impactScore * 0.10 + roleScore * 0.05 + eduScore * 0.05);

  const col = (n:number,hi:number,mid:number) => n>=hi?"#22c55e":n>=mid?"#eab308":"#ef4444";
  const breakdown = [
    { label:"Job-skill Match",       score:skillScore,   weight:"55%", color:col(skillScore,70,40) },
    { label:"Section Completeness",  score:sectionScore, weight:"15%", color:col(sectionScore,80,50) },
    { label:"Action Verbs",          score:verbScore,    weight:"10%", color:col(verbScore,60,30) },
    { label:"Quantified Impact",     score:impactScore,  weight:"10%", color:col(impactScore,40,20) },
    { label:"Role Alignment",        score:roleScore,    weight:"5%", color:col(roleScore,70,40) },
    { label:"Education Match",       score:eduScore,     weight:"5%", color:col(eduScore,80,50) },
  ];

  const tips: string[] = [];
  if (!jdKeywords.length) tips.push("No supported skills were recognized in this job description. Add clearer technical requirements to get a job-specific match.");
  if (skillScore < 60 && missing.length) tips.push("If you have relevant experience, describe it using precise terms from the job description: " + missing.slice(0,5).join(", "));
  if (!sec.summary)     tips.push("Add a Professional Summary section — ATS systems specifically look for it.");
  if (!sec.contact)     tips.push("Ensure email, phone, and LinkedIn are clearly listed.");
  if (verbScore < 50)   tips.push("Use more action verbs: Developed, Built, Optimized, Led, Delivered...");
  if (impactScore < 30) tips.push("Add metrics to bullets — e.g. Reduced load time by 40% or Led team of 5.");
  if (!sec.skills)      tips.push("Add a dedicated Skills section — ATS parsers look for it explicitly.");

  return { overall, breakdown, matched, missing, sec, tips, jdKeywords };
}

const LEARN: Record<string,{url:string;tip:string}> = {
  "Docker":          {url:"https://docs.docker.com/get-started/",                    tip:"Containerize a small web app to add to your projects."},
  "AWS":             {url:"https://aws.amazon.com/training/",                        tip:"Start with EC2, S3, and RDS basics."},
  "Azure":           {url:"https://learn.microsoft.com/en-us/azure/",               tip:"Great for enterprise and Microsoft-stack roles."},
  "GCP":             {url:"https://cloud.google.com/training",                       tip:"Strong for ML and data engineering roles."},
  "GraphQL":         {url:"https://graphql.org/learn/",                              tip:"Modern API query language — increasingly required."},
  "TypeScript":      {url:"https://www.typescriptlang.org/docs/",                   tip:"Now expected in most frontend and Node.js roles."},
  "Machine Learning":{url:"https://www.coursera.org/learn/machine-learning",        tip:"Andrew Ng course is the gold standard."},
  "PostgreSQL":      {url:"https://www.postgresql.org/docs/",                       tip:"Most popular open-source relational database."},
  "Redis":           {url:"https://redis.io/docs/",                                  tip:"In-memory caching — key for performance-critical apps."},
  "TensorFlow":      {url:"https://www.tensorflow.org/learn",                       tip:"Google ML framework — widely used in industry."},
  "Django":          {url:"https://docs.djangoproject.com/",                        tip:"Python web framework — popular for backend roles."},
  "Next.js":         {url:"https://nextjs.org/docs",                                tip:"React framework for production — very in demand."},
  "Kubernetes":      {url:"https://kubernetes.io/docs/tutorials/kubernetes-basics/", tip:"Container orchestration — highly sought after."},
};

type ATSResult = ReturnType<typeof runATS>;

export default function ScreenerPage() {
  const { toast } = useToast();
  const { isAuthenticated } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const resumeEdited = useRef(false);
  const [fileName, setFileName] = useState<string|null>(null);
  const [resumeText, setResumeText] = useState("");
  const [jdText, setJdText] = useState("");
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<ATSResult|null>(null);
  const { data: savedResume } = useQuery<{ name: string; extractedText: string } | null>({
    queryKey: ["/api/student/resume"],
    enabled: isAuthenticated,
    retry: false,
  });

  useEffect(() => {
    if (savedResume?.extractedText && !resumeEdited.current) {
      setResumeText(savedResume.extractedText);
      setFileName(savedResume.name);
    }
  }, [savedResume]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    setUploading(true);
    setFileName(file.name);
    resumeEdited.current = true;
    try {
      const text = await extractTextFromFile(file);
      setResumeText(text);
      if (!text.trim()) toast({ title:"Could not read file", description:"File may be image-based. Paste resume text below.", variant:"destructive" });
      else toast({ title:"Resume loaded", description:text.split(/\s+/).filter(Boolean).length + " words extracted" });
    } catch (error) {
      toast({ title:"Resume extraction failed", description:error instanceof Error ? error.message : "Try another file or paste the resume text.", variant:"destructive" });
    } finally {
      setUploading(false);
    }
  };

  const handleAnalyze = () => {
    if (!resumeText.trim()) { toast({ title:"Resume is empty", description:"Upload a file or paste your resume text.", variant:"destructive" }); return; }
    if (!jdText.trim()) { toast({ title:"Job description missing", variant:"destructive" }); return; }
    setResult(runATS(resumeText, jdText));
  };

  const reset = () => { setResult(null); setFileName(null); setResumeText(""); setJdText(""); if (fileRef.current) fileRef.current.value = ""; };
  const canAnalyze = resumeText.trim().length > 10 && jdText.trim().length > 10;

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Navbar />
      <div className="flex-1 max-w-6xl mx-auto w-full px-4 py-10">
        <div className="flex items-center justify-between mb-8">
          <div>
            <p className="eyebrow">Resume analysis</p>
            <h1 className="mt-2 text-4xl font-semibold">ATS Screener</h1>
            <p className="mt-3 max-w-2xl text-sm text-muted-foreground">Compare supported job skills against your resume. Scores are rule-based estimates, not predictions from a specific employer’s ATS.</p>
          </div>
          {result && <button onClick={reset} className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium hover:bg-white/10 transition-colors"><RotateCcw className="h-4 w-4" /> New Analysis</button>}
        </div>

        {!result ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="glass rounded-2xl p-6 flex flex-col gap-4">
              <div className="flex items-center gap-2"><FileText className="w-4 h-4 text-primary" /><span className="text-sm font-medium">Your Resume</span></div>
              <input type="file" accept=".pdf,.docx,.doc,.txt" className="hidden" ref={fileRef} onChange={handleUpload} />
              <button type="button" onClick={() => fileRef.current?.click()} className={"border-2 border-dashed rounded-xl p-8 flex flex-col items-center justify-center text-center transition-colors " + (fileName && resumeText ? "border-primary/40 bg-primary/5" : fileName && !resumeText ? "border-yellow-500/40 bg-yellow-500/5" : "border-white/10 hover:border-white/20")}>
                {uploading ? <div className="w-5 h-5 border-2 border-primary/30 border-t-primary rounded-full animate-spin mb-2" />
                  : fileName && resumeText ? <CheckCircle2 className="w-6 h-6 text-primary mb-1" />
                  : <Upload className="w-6 h-6 text-muted-foreground mb-1" />}
                <p className="text-sm font-medium">{uploading ? "Reading..." : fileName ?? "Click to upload"}</p>
                <p className="text-sm text-muted-foreground mt-1">{fileName && resumeText ? resumeText.split(/\s+/).filter(Boolean).length + " words read" : fileName && !resumeText ? "No text found — paste below" : savedResume?.extractedText ? "Loaded from your saved resume · upload to replace" : "PDF, DOCX, or TXT"}</p>
              </button>
              <div className="space-y-1">
                <label className="text-sm text-muted-foreground">Or paste resume text</label>
                <textarea value={resumeText} onChange={e=>{ resumeEdited.current = true; setResumeText(e.target.value); }} placeholder="Paste resume here if file upload did not work..." rows={9} className="w-full px-3 py-2 rounded-lg bg-input border border-white/[0.08] text-sm placeholder:text-muted-foreground/40 focus:outline-none focus:ring-1 focus:ring-primary/50 resize-y font-mono leading-relaxed" />
              </div>
            </div>
            <div className="glass rounded-2xl p-6 flex flex-col gap-4">
              <div><div className="flex items-center gap-2"><BarChart2 className="w-5 h-5 text-accent" /><span className="text-base font-medium">Job Description</span></div><p className="mt-2 text-sm text-muted-foreground">Paste the complete description so relevant skills can be identified.</p></div>
              <textarea value={jdText} onChange={e=>setJdText(e.target.value)} placeholder="Paste the full job description here..." className="flex-1 min-h-[300px] px-3 py-2 rounded-lg bg-input border border-white/[0.08] text-sm placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary/50 resize-y font-mono leading-relaxed" />
              <button onClick={handleAnalyze} disabled={!canAnalyze || uploading} className="flex items-center justify-center gap-2 py-3 rounded-lg text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-40">
                <Zap className="w-4 h-4" /> Run ATS Analysis
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-400">
            <div className="grid gap-5 md:grid-cols-3">
              <div className="glass rounded-2xl p-7 flex flex-col items-center justify-center text-center">
                <p className="text-xs text-muted-foreground uppercase tracking-wider mb-2">Estimated ATS Fit</p>
                <div className={"text-6xl font-bold font-mono tracking-tighter mb-2 " + (result.overall>=75?"text-emerald-400":result.overall>=50?"text-yellow-400":"text-red-400")}>
                  {result.overall}<span className="text-2xl text-muted-foreground">%</span>
                </div>
                <span className={"text-xs px-2.5 py-0.5 rounded-full border font-medium " + (result.overall>=75?"bg-emerald-500/10 text-emerald-400 border-emerald-500/20":result.overall>=50?"bg-yellow-500/10 text-yellow-400 border-yellow-500/20":"bg-red-500/10 text-red-400 border-red-500/20")}>
                  {result.overall>=75?"Strong Match":result.overall>=50?"Needs Improvement":"Low Match"}
                </span>
                <p className="text-sm text-muted-foreground mt-3">{result.jdKeywords.length} supported skills found in the job description</p>
              </div>
              <div className="glass rounded-2xl p-6 md:col-span-2">
                <p className="text-base font-medium mb-4">Score Breakdown</p>
                <div className="space-y-2.5">
                  {result.breakdown.map(item => (
                    <div key={item.label}>
                      <div className="flex justify-between text-sm mb-1">
                        <span className="text-muted-foreground">{item.label} <span className="text-muted-foreground/40">({item.weight})</span></span>
                        <span className="font-mono font-medium">{item.score}%</span>
                      </div>
                      <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                        <div className="h-full rounded-full transition-all duration-700" style={{width:item.score+"%",background:item.color}} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <div className="glass rounded-2xl p-6">
                <div className="flex items-center gap-2 mb-4"><AlertTriangle className="w-4 h-4 text-red-400" /><span className="text-sm font-semibold text-red-400">Missing Skills ({result.missing.length})</span></div>
                <div className="flex flex-wrap gap-1.5 mb-3">
                  {result.jdKeywords.length === 0 ? <span className="text-sm text-muted-foreground">No supported skills were recognized in the job description.</span> : result.missing.length===0 ? <span className="text-sm text-muted-foreground">All recognized skills matched.</span>
                    : result.missing.map(s=><span key={s} className="px-3 py-1.5 rounded-md bg-red-500/10 border border-red-500/20 text-red-300 text-sm">{s}</span>)}
                </div>
                {result.missing.filter(s=>LEARN[s]).length>0 && (
                  <div className="space-y-2">
                    <p className="text-xs text-muted-foreground font-medium">Learning Resources</p>
                    {result.missing.filter(s=>LEARN[s]).slice(0,3).map(s=>(
                      <div key={s} className="bg-white/[0.03] border border-white/[0.06] rounded-md p-2.5">
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="text-xs font-medium text-primary">{s}</span>
                          <a href={LEARN[s].url} target="_blank" rel="noopener noreferrer" className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1">Docs <ExternalLink className="w-3 h-3" /></a>
                        </div>
                        <p className="text-xs text-muted-foreground">{LEARN[s].tip}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="glass rounded-2xl p-6">
                <div className="flex items-center gap-2 mb-4"><CheckCircle2 className="w-4 h-4 text-emerald-400" /><span className="text-sm font-semibold text-emerald-400">Matched Skills ({result.matched.length})</span></div>
                <div className="flex flex-wrap gap-1.5">
                  {result.matched.length===0 ? <span className="text-xs text-muted-foreground">No matches found.</span>
                    : result.matched.map(s=><span key={s} className="px-3 py-1.5 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-sm">{s}</span>)}
                </div>
              </div>
            </div>

            {result.tips.length>0 && (
              <div className="glass rounded-2xl p-6">
                <p className="text-base font-semibold mb-4">How to Improve Your Score</p>
                <div className="space-y-2">
                  {result.tips.map((t,i)=>(
                    <div key={i} className="flex items-start gap-3 text-sm leading-6 text-muted-foreground">
                      <span className="text-primary mt-0.5 shrink-0">→</span><span>{t}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      <footer className="border-t border-white/[0.06] py-3 text-center mt-6">
        <p className="text-xs text-muted-foreground">Developed as an academic mini project under <span className="text-foreground/60 font-medium">REVA University</span>.</p>
      </footer>
    </div>
  );
}