import type { Express, Request, Response } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import session from "express-session";
import { FileSessionStore } from "./file-session-store";
import passport from "passport";
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "crypto";
import { normalizeSkill, skillMatchesText } from "@shared/skill-matching";

type AuthUser = {
  id: string;
  displayName: string;
  email: string;
  photo?: string;
  role: "student" | "officer";
};

function isValidSkill(skill: string) {
  const normalized = normalizeSkill(skill);
  return normalized.length > 1
    && !["not identified", "not identified yet", "n/a", "na", "none", "null", "undefined"].includes(normalized);
}

function skillsFromJobDescription(description: string) {
  const required: string[] = [];
  const requiredPattern = /(?:Hands-on with|Strong knowledge of)\s+([^\n]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = requiredPattern.exec(description))) {
    const skill = match[1].trim().replace(/[.]$/, "");
    if (isValidSkill(skill)) required.push(skill);
  }
  const preferred = description.split(/Good to Have:/i)[1]?.split("\n")
    .map((line) => line.replace(/^- /, "").trim())
    .filter(isValidSkill) || [];
  const unique = (skills: string[]) => Array.from(new Map(skills.map((skill) => [normalizeSkill(skill), skill])).values());
  const requiredSkills = unique(required);
  const requiredNames = new Set(requiredSkills.map(normalizeSkill));
  return {
    required: requiredSkills,
    preferred: unique(preferred).filter((skill) => !requiredNames.has(normalizeSkill(skill))),
  };
}

function profileSkills(data: Record<string, unknown>) {
  const values: string[] = [];
  const collect = (value: unknown) => {
    if (typeof value === "string") values.push(value);
    if (Array.isArray(value)) value.forEach(collect);
    if (value && typeof value === "object") Object.values(value).forEach(collect);
  };
  collect(data.skills);
  collect(data.projects);
  collect(data.certifications);
  collect(data.internships);
  return new Set(values.flatMap((value) => value.split(/[,;|]/).map(normalizeSkill)));
}

function resumeContent(data: Record<string, unknown>) {
  const excludedKeys = new Set(["id", "filename", "filetype", "uploadedat", "updatedat", "createdat", "template", "templateid", "templatename"]);
  const values: string[] = [];
  const collect = (value: unknown, key = "") => {
    if (excludedKeys.has(key.toLowerCase())) return;
    if (typeof value === "string") {
      if (value.trim()) values.push(value);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item) => collect(item));
      return;
    }
    if (value && typeof value === "object") {
      Object.entries(value).forEach(([childKey, childValue]) => collect(childValue, childKey));
    }
  };
  collect(data);
  return values.join(" ");
}

const learningResources: Record<string, { resource: string; url: string; project: string }> = {
  aws: { resource: "AWS Skill Builder", url: "https://skillbuilder.aws/", project: "Deploy a containerized API with IAM and CloudWatch." },
  kubernetes: { resource: "Kubernetes Basics", url: "https://kubernetes.io/docs/tutorials/kubernetes-basics/", project: "Deploy a multi-service app with a local Kubernetes cluster." },
  java: { resource: "Dev.java Learning", url: "https://dev.java/learn/", project: "Build a REST service with validation and tests." },
  "spring boot": { resource: "Spring Guides", url: "https://spring.io/guides", project: "Create a Spring Boot CRUD API backed by PostgreSQL." },
  sql: { resource: "SQLBolt", url: "https://sqlbolt.com/", project: "Model and query an analytics dataset with joins and indexes." },
  react: { resource: "React Learn", url: "https://react.dev/learn", project: "Build a data-driven dashboard with loading and error states." },
  typescript: { resource: "TypeScript Handbook", url: "https://www.typescriptlang.org/docs/handbook/intro.html", project: "Convert a small JavaScript app to strict TypeScript." },
};

function buildAnalysis(job: Awaited<ReturnType<typeof storage.getJobPosting>>, resume: Awaited<ReturnType<typeof storage.getLatestResume>>, profile: Awaited<ReturnType<typeof storage.getStudentProfile>>) {
  if (!job || !resume) return undefined;
  const { required, preferred } = skillsFromJobDescription(job.jobDescription);
  const resumeData = (resume.data || {}) as Record<string, unknown>;
  const resumeText = resumeContent(resumeData);
  const explicitSkills = profileSkills((profile?.data || {}) as Record<string, unknown>);
  const profileText = Array.from(explicitSkills).join(" ");
  const hasProfileSkill = (skill: string) => skillMatchesText(profileText, skill);
  const hasResumeSkill = (skill: string) => skillMatchesText(resumeText, skill);
  const evidenceFor = (skill: string) => {
    if (hasProfileSkill(skill)) return "Recorded in your profile.";
    if (hasResumeSkill(skill)) return "Found in the saved resume.";
    return "";
  };
  const classified = [...required.map((skill) => ({ skill, type: "required" })), ...preferred.map((skill) => ({ skill, type: "preferred" }))].map((item) => {
    const evidence = evidenceFor(item.skill);
    if (hasProfileSkill(item.skill)) return { kind: "matched" as const, item: { ...item, evidence, reason: "The skill is recorded in your profile." } };
    if (evidence) return { kind: "partial" as const, item: { ...item, evidence, reason: "The keyword appears in the resume, but no structured project or experience evidence is recorded." } };
    return { kind: "missing" as const, item: { ...item, nextStep: learningResources[normalizeSkill(item.skill)]?.project || `Add a project or experience example demonstrating ${item.skill}.` } };
  });
  const matchedSkills = classified.filter((item) => item.kind === "matched").map((item) => item.item);
  const partialSkills = classified.filter((item) => item.kind === "partial").map((item) => item.item);
  const missingSkills = classified.filter((item) => item.kind === "missing").map((item) => item.item);
  const requiredScore = required.length ? (required.filter(hasProfileSkill).length + required.filter((skill) => !hasProfileSkill(skill) && hasResumeSkill(skill)).length * 0.5) / required.length : 0;
  const preferredScore = preferred.length ? (preferred.filter(hasProfileSkill).length + preferred.filter((skill) => !hasProfileSkill(skill) && hasResumeSkill(skill)).length * 0.5) / preferred.length : requiredScore;
  const keywordList = [...required, ...preferred];
  const keywordMatches = keywordList.filter((skill) => hasResumeSkill(skill) || hasProfileSkill(skill));
  const keywordCoverage = keywordList.length ? Math.round((keywordMatches.length / keywordList.length) * 100) : 0;
  const skillMatchScore = Math.round((requiredScore * 80 + preferredScore * 20) * 100) / 100;
  const atsScore = Math.round((keywordCoverage * 0.6) + (skillMatchScore * 0.4));
  const profileData = (profile?.data || {}) as Record<string, any>;
  const educationText = `${profileData.education?.degree || ""} ${profileData.education?.branch || ""}`.toLowerCase();
  return {
    atsScore, skillMatchScore, matchedSkills, partialSkills, missingSkills, keywordCoverage,
    keywordMatches,
    missingKeywords: keywordList.filter((skill) => !hasResumeSkill(skill) && !hasProfileSkill(skill)),
    eligibility: {
      degree: educationText ? (job.education.toLowerCase().includes("b.tech") && /b\.?tech|b\.?e|mca/.test(educationText) ? "Potentially eligible" : "Unknown / verify degree") : "Unknown / insufficient information",
      branch: educationText ? (/computer|software|information|it/.test(educationText) ? "Potentially eligible" : "Unknown / verify branch") : "Unknown / insufficient information",
      experience: "Unknown / insufficient information",
    },
    suggestions: [
      ...(missingSkills.length ? [`Add evidence for ${missingSkills.slice(0, 3).map((item) => item.skill).join(", ")} through a project or experience.`] : []),
      ...(keywordCoverage < 70 ? ["Use the selected job's language naturally in relevant resume bullets."] : []),
      ...(resumeText.length < 400 ? ["Add measurable outcomes and context to your resume sections."] : []),
    ],
    learningRecommendations: missingSkills.map((item) => ({ skill: item.skill, ...(learningResources[normalizeSkill(item.skill)] || { resource: "Practice project", url: "https://roadmap.sh/", project: item.nextStep }) })),
  };
}

function projectCompletion(job: Awaited<ReturnType<typeof storage.getJobPosting>>, report: any) {
  const required = job ? skillsFromJobDescription(job.jobDescription).required : [];
  const preferred = job ? skillsFromJobDescription(job.jobDescription).preferred : [];
  const requiredCompletion = required.length
    ? Math.round(((report.matchedSkills.filter((item: any) => item.type === "required").length + report.partialSkills.filter((item: any) => item.type === "required").length * 0.5) / required.length) * 100)
    : 0;
  const preferredCompletion = preferred.length
    ? Math.round(((report.matchedSkills.filter((item: any) => item.type === "preferred").length + report.partialSkills.filter((item: any) => item.type === "preferred").length * 0.5) / preferred.length) * 100)
    : 0;
  return { requiredCompletion, preferredCompletion };
}

function roadmapResources(skill: string) {
  const normalized = normalizeSkill(skill);
  const known: Record<string, { title: string; url: string }> = {
    react: { title: "React - Learn", url: "https://react.dev/learn" },
    typescript: { title: "TypeScript Handbook", url: "https://www.typescriptlang.org/docs/handbook/intro.html" },
    aws: { title: "AWS Skill Builder", url: "https://skillbuilder.aws/" },
    sql: { title: "SQLBolt", url: "https://sqlbolt.com/" },
    java: { title: "Dev.java Learn", url: "https://dev.java/learn/" },
    "spring boot": { title: "Spring Guides", url: "https://spring.io/guides" },
    kubernetes: { title: "Kubernetes Tutorials", url: "https://kubernetes.io/docs/tutorials/" },
  };
  const official = known[normalized];
  return [
    ...(official ? [{ platform: "Official documentation", title: official.title, type: "Documentation", url: official.url }] : []),
    { platform: "YouTube", title: `Search: ${skill} tutorial`, type: "Search for resources", url: `https://www.youtube.com/results?search_query=${encodeURIComponent(skill + " tutorial")}` },
  ];
}

function buildRoadmap(job: NonNullable<Awaited<ReturnType<typeof storage.getJobPosting>>>, report: any, existing: any) {
  const skills = Array.from(new Map([...skillsFromJobDescription(job.jobDescription).required, ...skillsFromJobDescription(job.jobDescription).preferred].map((skill) => [normalizeSkill(skill), skill])).values());
  const matched = new Set(report?.matchedSkills?.map((item: any) => normalizeSkill(item.skill)) || []);
  const partial = new Set(report?.partialSkills?.map((item: any) => normalizeSkill(item.skill)) || []);
  const missing = new Set(report?.missingSkills?.map((item: any) => normalizeSkill(item.skill)) || []);
  const explicit = existing ? profileSkills(existing.data || {}) : new Set<string>();
  const skillStates: Record<string, "Missing" | "Learning" | "Practiced" | "Evidence submitted"> = {};
  for (const skill of skills) {
    const normalized = normalizeSkill(skill);
    skillStates[skill] = matched.has(normalized) || explicit.has(normalized) ? "Practiced" : partial.has(normalized) ? "Learning" : missing.has(normalized) ? "Missing" : "Missing";
  }

  const groups: Array<{ title: string; description: string; predicate: (skill: string) => boolean }> = [
    { title: "Foundations", description: "Core computer science and engineering fundamentals.", predicate: (s) => /data structure|algorithm|object|git|testing|debugging/i.test(s) },
    { title: "Language and Framework Core", description: "Build fluency in the role's primary languages and frameworks.", predicate: (s) => /java|javascript|typescript|python|go|react|spring|node|express|graphql|rest/i.test(s) },
    { title: "Data and API Engineering", description: "Work confidently with APIs and persistent data.", predicate: (s) => /sql|postgres|redis|database|api/i.test(s) },
    { title: "Cloud and Delivery", description: "Deploy, automate, and operate software reliably.", predicate: (s) => /aws|azure|kubernetes|docker|jenkins|ci|cd|cloud/i.test(s) },
  ];
  const assigned = new Set<string>();
  const phases = groups.map((group) => {
    const groupSkills = skills.filter((skill) => {
      const normalized = normalizeSkill(skill);
      if (assigned.has(normalized) || !group.predicate(normalized)) return false;
      assigned.add(normalized);
      return true;
    });
    if (!groupSkills.length) return null;
    const modules = groupSkills.map((skill) => {
      const normalized = normalizeSkill(skill);
      const lessonTitles = [`${skill} fundamentals`, `${skill} practical patterns`, `${skill} project implementation`];
      const lessons = lessonTitles.map((title, index) => {
        const id = `${randomUUID()}`;
        const difficulty = index === 0 ? "Beginner" : index === 1 ? "Intermediate" : "Advanced";
        const checklist = [
          "Read an official or recognized reference",
          "Understand the core concept",
          "Complete a guided example",
          "Solve a short practical task",
        ].map((item) => ({ id: `${randomUUID()}`, title: item, completed: false }));
        return {
          id,
          title,
          description: `${difficulty} learning and practice for ${skill}.`,
          difficulty: difficulty as "Beginner" | "Intermediate" | "Advanced",
          durationMinutes: [45, 60, 90][index],
          skill,
          objective: `Demonstrate practical understanding of ${skill} through a focused implementation.`,
          checklist,
          completed: false,
          notes: "",
          resources: roadmapResources(skill),
          practiceTask: index === 2
            ? `Build or extend a small project that uses ${skill} and document the evidence.`
            : `Complete a focused ${skill} exercise and summarize what you learned.`,
        };
      });
      return { id: randomUUID(), title: skill, skill, lessons };
    });
    return { id: randomUUID(), title: group.title, description: group.description, modules };
  }).filter(Boolean) as Array<{ id: string; title: string; description: string; modules: any[] }>;

  const remaining = skills.filter((skill) => !assigned.has(normalizeSkill(skill)));
  if (remaining.length) {
    phases.push({
      id: randomUUID(),
      title: "Role-Specific Skills",
      description: "Additional skills extracted from the selected job requirements.",
      modules: remaining.map((skill) => ({
        id: randomUUID(),
        title: skill,
        skill,
        lessons: [{
          id: randomUUID(),
          title: `${skill} fundamentals`,
          description: `Build and demonstrate the ${skill} skill needed for this role.`,
          difficulty: "Beginner",
          durationMinutes: 60,
          skill,
          objective: `Apply ${skill} to a small, explainable task.`,
          checklist: ["Review a relevant resource", "Understand the concept", "Complete a practical example", "Record a summary"].map((title) => ({ id: randomUUID(), title, completed: false })),
          completed: false,
          notes: "",
          resources: roadmapResources(skill),
          practiceTask: `Create a practical ${skill} example and capture the result.`,
        }],
      })),
    });
  }
  const roadmap = {
    id: randomUUID(),
    userId: "",
    jobId: job.jobId,
    roleTitle: job.jobTitle,
    phases,
    skillStates,
    evidence: [],
    activityDates: [],
    updatedAt: new Date(),
  };
  return roadmap;
}

function requireAuth(req: Request, res: Response) {
  if (!req.isAuthenticated?.()) {
    res.status(401).json({ message: "Not authenticated" });
    return false;
  }
  return true;
}

function requireOfficer(req: Request, res: Response) {
  if (!requireAuth(req, res)) return false;
  if (req.user?.role !== "officer") {
    res.status(403).json({ message: "Placement officer access required" });
    return false;
  }
  return true;
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, savedHash] = stored.split(":");
  if (!salt || !savedHash) {
    return false;
  }

  const computedHash = scryptSync(password, salt, 64).toString("hex");
  const savedHashBuffer = Buffer.from(savedHash, "hex");
  const computedHashBuffer = Buffer.from(computedHash, "hex");
  if (savedHashBuffer.length !== computedHashBuffer.length) {
    return false;
  }

  return timingSafeEqual(savedHashBuffer, computedHashBuffer);
}

declare global {
  namespace Express {
    interface User extends AuthUser {}
  }
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  const demoAuthEnabled = process.env.NODE_ENV !== "production";
  const localAuthEnabled = true;
  const secureCookies = process.env.COOKIE_SECURE === "true";

  const sessionSecret = process.env.SESSION_SECRET || "dev-session-secret-change-me";

  app.set("trust proxy", 1);
  app.use(
    session({
      store: new FileSessionStore(),
      secret: sessionSecret,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: "lax",
        secure: secureCookies,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      },
    }),
  );

  app.use(passport.initialize());
  app.use(passport.session());

  passport.serializeUser((user, done) => {
    done(null, user);
  });

  passport.deserializeUser((user: AuthUser, done) => {
    done(null, user);
  });

  app.get("/api/auth/me", (req, res) => {
    if (!req.isAuthenticated || !req.isAuthenticated()) {
      return res.status(200).json({ authenticated: false });
    }

    return res.status(200).json({
      authenticated: true,
      user: req.user,
    });
  });

  app.get("/api/auth/config", (_req, res) => {
    res.status(200).json({
      demoAuthEnabled,
      localAuthEnabled,
    });
  });

  app.post("/api/auth/register", async (req, res, next) => {
    try {
      if (!localAuthEnabled) {
        return res.status(403).json({ message: "Email/password sign-up is disabled." });
      }

      const email = String(req.body?.email || "").trim().toLowerCase();
      const password = String(req.body?.password || "");
      const displayName = String(req.body?.displayName || "").trim();

      if (!email || !password) {
        return res.status(400).json({ message: "Email and password are required." });
      }

      if (password.length < 8) {
        return res.status(400).json({ message: "Password must be at least 8 characters." });
      }

      const existing = await storage.getUserByUsername(email);
      if (existing) {
        return res.status(409).json({ message: "An account with this email already exists." });
      }

      const created = await storage.createUser({
        username: email,
        password: hashPassword(password),
      });

      const authUser: AuthUser = {
        id: created.id,
        displayName: displayName || email.split("@")[0],
        email,
        role: "student",
      };

      req.logIn(authUser, (err) => {
        if (err) {
          return next(err);
        }
        return res.status(201).json({ ok: true, user: authUser });
      });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/auth/login", async (req, res, next) => {
    try {
      if (!localAuthEnabled) {
        return res.status(403).json({ message: "Email/password login is disabled." });
      }

      const email = String(req.body?.email || "").trim().toLowerCase();
      const password = String(req.body?.password || "");

      if (!email || !password) {
        return res.status(400).json({ message: "Email and password are required." });
      }

      const user = await storage.getUserByUsername(email);
      if (!user || !verifyPassword(password, user.password)) {
        return res.status(401).json({ message: "Invalid email or password." });
      }

      const authUser: AuthUser = {
        id: user.id,
        displayName: email.split("@")[0],
        email,
        role: "student",
      };

      req.logIn(authUser, (err) => {
        if (err) {
          return next(err);
        }
        return res.status(200).json({ ok: true, user: authUser });
      });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/auth/logout", (req, res, next) => {
    req.logout((logoutErr) => {
      if (logoutErr) {
        return next(logoutErr);
      }

      req.session.destroy((sessionErr) => {
        if (sessionErr) {
          return next(sessionErr);
        }
        res.clearCookie("connect.sid");
        return res.status(200).json({ ok: true });
      });
    });
  });

  app.post("/api/auth/dev-login", (req, res, next) => {
    if (!demoAuthEnabled) {
      return res.status(403).json({ message: "Demo login disabled in production." });
    }

    const demoUser: AuthUser = {
      id: "dev-user",
      displayName: "Demo User",
      email: "demo@resumehub.local",
      role: "student",
    };

    req.logIn(demoUser, (err) => {
      if (err) {
        return next(err);
      }
      return res.status(200).json({ ok: true, user: demoUser });
    });
  });

  app.get("/api/health", (_req, res) => {
    res.status(200).json({
      status: "ok",
      uptimeSec: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      service: "rest-express",
    });
  });

  app.get("/api/ready", async (_req, res) => {
    try {
      // Minimal runtime dependency check.
      await storage.getUserByUsername("__healthcheck__");

      res.status(200).json({
        status: "ready",
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      res.status(503).json({
        status: "not_ready",
        message: "Storage dependency check failed",
      });
    }
  });

  app.get("/api/jobs", async (req, res, next) => {
        try {
          const jobs = await storage.listJobPostings();
          const query = String(req.query.search || "").toLowerCase().trim();
          const role = String(req.query.role || "").toLowerCase().trim();
          const company = String(req.query.company || "").toLowerCase().trim();
          const location = String(req.query.location || "").toLowerCase().trim();
          const filtered = jobs.filter((job) => {
            const haystack = `${job.jobTitle} ${job.company} ${job.roleCategory} ${job.location}`.toLowerCase();
            return (!query || haystack.includes(query))
              && (!role || job.roleCategory.toLowerCase() === role)
              && (!company || job.company.toLowerCase().includes(company))
              && (!location || job.location.toLowerCase().includes(location));
          });

          return res.json(filtered.map((job) => ({ ...job, ...skillsFromJobDescription(job.jobDescription), representative: job.dataSource === "synthetic_representative" })));
        } catch (error) {
          return next(error);
        }
  });

  app.get("/api/platform/stats", async (_req, res) => {
    const jobs = await storage.listJobPostings();
    return res.json({
      postings: jobs.length,
      companies: new Set(jobs.map((job) => job.company)).size,
      roleFamilies: new Set(jobs.map((job) => job.roleCategory)).size,
    });
  });

  app.get("/api/jobs/:jobId", async (req, res, next) => {
        try {
          const job = await storage.getJobPosting(req.params.jobId);
          if (!job) return res.status(404).json({ message: "Job posting not found" });
          return res.json({ ...job, ...skillsFromJobDescription(job.jobDescription), representative: job.dataSource === "synthetic_representative" });
        } catch (error) {
          return next(error);
        }
  });

  app.get("/api/student/profile", async (req, res) => {
        if (!requireAuth(req, res)) return;
        return res.json(await storage.getStudentProfile(req.user!.id) || { userId: req.user!.id, data: {}, completionPercent: 0 });
  });

  app.put("/api/student/profile", async (req, res, next) => {
        try {
          if (!requireAuth(req, res)) return;
          if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
            return res.status(400).json({ message: "Profile data must be an object." });
          }
          const profile = await storage.saveStudentProfile(req.user!.id, req.body);
          return res.json(profile);
        } catch (error) {
          return next(error);
        }
  });

  app.get("/api/jobs/:jobId/analyze", async (req, res, next) => {
        try {
          if (!requireAuth(req, res)) return;
          const job = await storage.getJobPosting(req.params.jobId);
          if (!job) return res.status(404).json({ message: "Job posting not found" });
          const profile = await storage.getStudentProfile(req.user!.id);
          const resume = await storage.getLatestResume(req.user!.id);
          if (!resume) return res.status(409).json({ message: "Upload a resume before analyzing this job.", code: "RESUME_REQUIRED" });
          const report = buildAnalysis(job, resume, profile);
          if (!report) return res.status(422).json({ message: "Unable to analyze this resume." });
          const saved = await storage.saveAnalysisReport(req.user!.id, job.jobId, resume.id, report);
          return res.json({ id: saved.id, jobId: job.jobId, resumeId: resume.id, resumeName: resume.name, createdAt: saved.createdAt, ...report });
        } catch (error) {
          return next(error);
        }
  });

  app.get("/api/jobs/:jobId/readiness", async (req, res, next) => {
    try {
      if (!requireAuth(req, res)) return;
      const job = await storage.getJobPosting(req.params.jobId);
      if (!job) return res.status(404).json({ message: "Job posting not found" });
      const profile = await storage.getStudentProfile(req.user!.id);
      const resume = await storage.getLatestResume(req.user!.id);
      if (!resume) return res.status(409).json({ message: "Upload a resume before calculating readiness." });
      const report = buildAnalysis(job, resume, profile);
      if (!report) return res.status(422).json({ message: "Unable to calculate readiness." });
      const completion = projectCompletion(job, report);
      const atsScore = report.atsScore;
      const readinessScore = Math.round((report.skillMatchScore * 0.7 + atsScore * 0.3));
      const skills = skillsFromJobDescription(job.jobDescription);
      return res.json({
        jobId: job.jobId,
        roleTitle: job.jobTitle,
        company: job.company,
        current: { readinessScore, atsScore, skillMatchScore: report.skillMatchScore, ...completion },
        resumeCompleteness: profile?.completionPercent ?? 0,
        matchedSkills: report.matchedSkills,
        partialSkills: report.partialSkills,
        missingSkills: report.missingSkills,
        requiredSkills: skills.required,
        preferredSkills: skills.preferred,
        assumptions: "Readiness = 70% existing skill match + 30% existing ATS score. Skill match weights required skills 80% and preferred skills 20%; partial resume evidence contributes 50%.",
      });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/jobs/:jobId/readiness/simulate", async (req, res, next) => {
    try {
      if (!requireAuth(req, res)) return;
      const job = await storage.getJobPosting(req.params.jobId);
      if (!job) return res.status(404).json({ message: "Job posting not found" });
      const profile = await storage.getStudentProfile(req.user!.id);
      const resume = await storage.getLatestResume(req.user!.id);
      if (!resume) return res.status(409).json({ message: "Upload a resume before running a simulation." });
      const report = buildAnalysis(job, resume, profile);
      if (!report) return res.status(422).json({ message: "Unable to calculate readiness." });

      const selections = Array.isArray(req.body?.skills) ? req.body.skills : [];
      const allowed = new Set([...skillsFromJobDescription(job.jobDescription).required, ...skillsFromJobDescription(job.jobDescription).preferred].map(normalizeSkill));
      const currentRequired = skillsFromJobDescription(job.jobDescription).required;
      const currentPreferred = skillsFromJobDescription(job.jobDescription).preferred;
      const matched = new Set(report.matchedSkills.map((item: any) => normalizeSkill(item.skill)));
      const partial = new Set(report.partialSkills.map((item: any) => normalizeSkill(item.skill)));

      const calculate = (skillList: string[], weightType: "required" | "preferred") => {
        if (!skillList.length) return weightType === "preferred" ? 0 : 0;
        const values = skillList.map((skill) => {
          const normalized = normalizeSkill(skill);
          if (matched.has(normalized)) return 1;
          if (!allowed.has(normalized)) return 0;
          const selection = selections.find((item: any) => normalizeSkill(String(item.skill || "")) === normalized);
          if (!selection) return partial.has(normalized) ? 0.5 : 0;
          const proficiency = { Beginner: 0.5, Intermediate: 0.75, Advanced: 1 }[String(selection.proficiency)] ?? 0.5;
          const projectBonus = selection.project ? 0.15 : 0;
          const assessmentBonus = selection.assessment ? 0.1 : 0;
          return Math.min(1, Math.max(partial.has(normalized) ? 0.5 : 0, proficiency + projectBonus + assessmentBonus));
        });
        return values.reduce((sum, value) => sum + value, 0) / values.length;
      };
      const projectedRequired = calculate(currentRequired, "required");
      const projectedPreferred = currentPreferred.length ? calculate(currentPreferred, "preferred") : projectedRequired;
      const projectedSkillMatch = Math.round((projectedRequired * 80 + projectedPreferred * 20) * 100) / 100;
      const projectedAts = Math.min(100, Math.round(report.keywordCoverage * 0.6 + projectedSkillMatch * 0.4));
      const currentReadiness = Math.round((report.skillMatchScore * 0.7 + report.atsScore * 0.3));
      const projectedReadiness = Math.round((projectedSkillMatch * 0.7 + projectedAts * 0.3));

      const impacts = selections
        .filter((item: any) => item && allowed.has(normalizeSkill(String(item.skill || ""))))
        .map((item: any) => {
          const skill = String(item.skill);
          const normalized = normalizeSkill(skill);
          const isRequired = currentRequired.some((value) => normalizeSkill(value) === normalized);
          const base = matched.has(normalized) ? 1 : partial.has(normalized) ? 0.5 : 0;
          const proficiency = { Beginner: 0.5, Intermediate: 0.75, Advanced: 1 }[String(item.proficiency)] ?? 0.5;
          const target = Math.min(1, Math.max(base, proficiency + (item.project ? 0.15 : 0) + (item.assessment ? 0.1 : 0)));
          const jobWeight = isRequired ? 0.8 : 0.2;
          const skillDenominator = isRequired ? Math.max(1, currentRequired.length) : Math.max(1, currentPreferred.length);
          const impact = Math.round((target - base) * jobWeight / skillDenominator * 100);
          return { skill, proficiency: String(item.proficiency || "Beginner"), project: Boolean(item.project), assessment: Boolean(item.assessment), estimatedImpact: impact };
        });

      return res.json({
        current: { readinessScore: currentReadiness, atsScore: report.atsScore, skillMatchScore: report.skillMatchScore },
        projected: { readinessScore: projectedReadiness, atsScore: projectedAts, skillMatchScore: projectedSkillMatch },
        difference: projectedReadiness - currentReadiness,
        impacts,
        assumptions: "Projected scores apply the existing 80% required / 20% preferred skill-match weights. Proficiency adds Beginner 50%, Intermediate 75%, or Advanced 100%; project and assessment evidence add bounded evidence bonuses. No profile or resume data is changed.",
      });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/jobs/:jobId/roadmap", async (req, res, next) => {
    try {
      if (!requireAuth(req, res)) return;
      const job = await storage.getJobPosting(req.params.jobId);
      if (!job) return res.status(404).json({ message: "Job posting not found" });
      let roadmap = await storage.getLearningRoadmap(req.user!.id, job.jobId);
      if (!roadmap) {
        const profile = await storage.getStudentProfile(req.user!.id);
        const resume = await storage.getLatestResume(req.user!.id);
        const report = resume ? buildAnalysis(job, resume, profile) : null;
        roadmap = buildRoadmap(job, report, profile);
        roadmap.userId = req.user!.id;
        roadmap = await storage.saveLearningRoadmap(roadmap);
      }
      const lessons = roadmap.phases.flatMap((phase) => phase.modules.flatMap((module) => module.lessons));
      const completed = lessons.filter((lesson) => lesson.completed).length;
      const modules = roadmap.phases.flatMap((phase) => phase.modules);
      const completedModules = modules.filter((module) => module.lessons.length > 0 && module.lessons.every((lesson) => lesson.completed)).length;
      const phaseProgress = roadmap.phases.map((phase) => {
        const phaseLessons = phase.modules.flatMap((module) => module.lessons);
        const phaseCompleted = phaseLessons.filter((lesson) => lesson.completed).length;
        return { id: phase.id, title: phase.title, completed: phaseCompleted, total: phaseLessons.length, percentage: phaseLessons.length ? Math.round((phaseCompleted / phaseLessons.length) * 100) : 0 };
      });
      const orderedActivity = [...roadmap.activityDates].sort();
      const dateSet = new Set(orderedActivity);
      let longestStreak = 0;
      let run = 0;
      let previous: Date | undefined;
      for (const dateString of orderedActivity) {
        const date = new Date(`${dateString}T00:00:00Z`);
        if (previous && (date.getTime() - previous.getTime()) === 24 * 60 * 60 * 1000) run += 1;
        else run = 1;
        longestStreak = Math.max(longestStreak, run);
        previous = date;
      }
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);
      let cursor = today;
      let currentStreak = 0;
      while (dateSet.has(cursor.toISOString().slice(0, 10))) {
        currentStreak += 1;
        cursor = new Date(cursor.getTime() - 24 * 60 * 60 * 1000);
      }
      if (!currentStreak) {
        cursor = new Date(today.getTime() - 24 * 60 * 60 * 1000);
        while (dateSet.has(cursor.toISOString().slice(0, 10))) {
          currentStreak += 1;
          cursor = new Date(cursor.getTime() - 24 * 60 * 60 * 1000);
        }
      }
      return res.json({
        ...roadmap,
        progress: {
          completedLessons: completed,
          totalLessons: lessons.length,
          percentage: lessons.length ? Math.round((completed / lessons.length) * 100) : 0,
          completedModules,
          totalModules: modules.length,
          estimatedMinutes: lessons.reduce((sum, lesson) => sum + lesson.durationMinutes, 0),
          phaseProgress,
        },
        nextLesson: lessons.find((lesson) => !lesson.completed) || null,
        activity: { dates: orderedActivity, currentStreak, longestStreak },
      });
    } catch (error) {
      return next(error);
    }
  });

  app.patch("/api/jobs/:jobId/roadmap/lessons/:lessonId", async (req, res, next) => {
    try {
      if (!requireAuth(req, res)) return;
      const checklist = Array.isArray(req.body?.checklist) ? req.body.checklist : undefined;
      const completed = typeof req.body?.completed === "boolean" ? req.body.completed : undefined;
      const notes = typeof req.body?.notes === "string" ? req.body.notes : undefined;
      if (!checklist && completed === undefined && notes === undefined) return res.status(400).json({ message: "Provide checklist, completed, or notes." });
      if (checklist && checklist.some((item: any) => typeof item.id !== "string" || typeof item.title !== "string" || typeof item.completed !== "boolean")) {
        return res.status(400).json({ message: "Invalid checklist data." });
      }
      const roadmap = await storage.updateRoadmapLesson(req.user!.id, req.params.jobId, req.params.lessonId, { checklist, completed, notes });
      if (!roadmap) return res.status(404).json({ message: "Roadmap lesson not found" });
      return res.json({ ok: true, updatedAt: roadmap.updatedAt });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/jobs/:jobId/roadmap/evidence", async (req, res, next) => {
    try {
      if (!requireAuth(req, res)) return;
      const skill = String(req.body?.skill || "").trim();
      const type = req.body?.type;
      const description = String(req.body?.description || "").trim();
      const url = typeof req.body?.url === "string" ? req.body.url.trim() : undefined;
      const score = typeof req.body?.score === "number" ? req.body.score : undefined;
      if (!skill || !["github", "project", "assessment", "task"].includes(type) || !description) {
        return res.status(400).json({ message: "Skill, evidence type, and description are required." });
      }
      if (url && !/^https?:\/\//i.test(url)) return res.status(400).json({ message: "Evidence URL must start with http:// or https://" });
      if (score !== undefined && (!Number.isFinite(score) || score < 0 || score > 100)) {
        return res.status(400).json({ message: "Assessment score must be between 0 and 100." });
      }
      if (type === "assessment" && score === undefined) {
        return res.status(400).json({ message: "An assessment score between 0 and 100 is required." });
      }
      const roadmap = await storage.submitSkillEvidence(req.user!.id, req.params.jobId, { skill, type, description, url, score });
      if (!roadmap) return res.status(404).json({ message: "Roadmap not found" });
      return res.status(201).json({ ok: true, state: "Evidence submitted" });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/student/resume", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const resume = await storage.getLatestResume(req.user!.id);
    return res.json(resume ? { id: resume.id, name: resume.name, updatedAt: resume.updatedAt, extractedText: resumeContent((resume.data || {}) as Record<string, unknown>) } : null);
  });

  app.get("/api/student/analyses", async (req, res) => {
    if (!requireAuth(req, res)) return;
    return res.json(await storage.getAnalysisHistory(req.user!.id));
  });

  app.get("/api/student/analyses/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const report = await storage.getAnalysisReport(req.user!.id, req.params.id);
    if (!report) return res.status(404).json({ message: "Analysis report not found" });
    return res.json(report);
  });

  app.get("/api/student/analytics", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const resume = await storage.getLatestResume(req.user!.id);
    const history = await storage.getAnalysisHistory(req.user!.id);
    const latest = history[0];
    return res.json({
      hasResume: Boolean(resume),
      resumeName: resume?.name,
      latestAnalysis: latest ? { id: latest.id, jobId: latest.jobId, ...(latest.report as Record<string, unknown>) } : null,
      analyses: history.slice(0, 5).map((item) => ({ id: item.id, jobId: item.jobId, createdAt: item.createdAt, atsScore: (item.report as Record<string, unknown>).atsScore, skillMatchScore: (item.report as Record<string, unknown>).skillMatchScore })),
    });
  });

  app.get("/api/officer/summary", async (req, res) => {
        if (!requireOfficer(req, res)) return;
        const jobs = await storage.listJobPostings();
        return res.json({
          totalJobs: jobs.length,
          activeJobs: jobs.filter((job) => job.status === "active").length,
          companies: new Set(jobs.map((job) => job.company)).size,
          roleCategories: new Set(jobs.map((job) => job.roleCategory)).size,
          dataSource: "Data/job_postings_dataset.json",
        });
  });

  // ── Resume CRUD ──────────────────────────────────────────────────────────────
  app.get("/api/resumes", async (req, res) => {
    if (!req.isAuthenticated?.()) return res.status(401).json({ message: "Not authenticated" });
    const resumes = await storage.getResumesByUser(req.user!.id);
    return res.json(resumes);
  });

  app.post("/api/resumes", async (req, res, next) => {
    try {
      if (!req.isAuthenticated?.()) return res.status(401).json({ message: "Not authenticated" });
      const { name, data } = req.body as { name?: string; data: any };
      if (!data) return res.status(400).json({ message: "Resume data is required" });
      const resume = await storage.createResume({ userId: req.user!.id, name: name || "Untitled Resume", data });
      return res.status(201).json(resume);
    } catch (e) { return next(e); }
  });

  app.put("/api/resumes/:id", async (req, res, next) => {
    try {
      if (!req.isAuthenticated?.()) return res.status(401).json({ message: "Not authenticated" });
      const { name, data } = req.body as { name?: string; data?: any };
      const updated = await storage.updateResume(req.params.id, req.user!.id, { name, data });
      if (!updated) return res.status(404).json({ message: "Resume not found" });
      return res.json(updated);
    } catch (e) { return next(e); }
  });

  app.delete("/api/resumes/:id", async (req, res, next) => {
    try {
      if (!req.isAuthenticated?.()) return res.status(401).json({ message: "Not authenticated" });
      const ok = await storage.deleteResume(req.params.id, req.user!.id);
      if (!ok) return res.status(404).json({ message: "Resume not found" });
      return res.json({ ok: true });
    } catch (e) { return next(e); }
  });

  return httpServer;
}
