import { type User, type InsertUser, type Resume, type InsertResume, type JobPosting, type StudentProfile, type AnalysisReport } from "@shared/schema";
import { randomUUID } from "crypto";
import { existsSync, readFileSync } from "fs";
import { mkdir, rename, unlink, writeFile } from "fs/promises";
import { dirname, resolve } from "path";

export type StudentProfileData = {
  personal?: { fullName?: string; phone?: string; studentId?: string };
  education?: { university?: string; degree?: string; branch?: string; graduationYear?: string; cgpa?: string; backlogs?: string };
  skills?: { programmingLanguages?: string[]; frameworks?: string[]; databases?: string[]; cloud?: string[]; tools?: string[]; other?: string[] };
  projects?: Array<{ title: string; description?: string; technologies?: string[]; githubUrl?: string }>;
  certifications?: Array<{ name: string; issuer?: string; skills?: string[] }>;
  internships?: Array<{ company: string; role?: string; responsibilities?: string; technologies?: string[] }>;
};

export type AnalysisReportData = {
  atsScore: number;
  skillMatchScore: number;
  matchedSkills: Array<{ skill: string; type: string; evidence: string; reason: string }>;
  partialSkills: Array<{ skill: string; type: string; evidence: string; reason: string }>;
  missingSkills: Array<{ skill: string; type: string; nextStep: string }>;
  keywordCoverage: number;
  keywordMatches: string[];
  missingKeywords: string[];
  eligibility: { degree: string; branch: string; experience: string };
  suggestions: string[];
  learningRecommendations: Array<{ skill: string; resource: string; url: string; project: string }>;
};

export type RoadmapLesson = {
  id: string;
  title: string;
  description: string;
  difficulty: "Beginner" | "Intermediate" | "Advanced";
  durationMinutes: number;
  skill: string;
  objective: string;
  checklist: Array<{ id: string; title: string; completed: boolean }>;
  completed: boolean;
  notes: string;
  resources: Array<{ platform: string; title: string; type: string; url: string }>;
  practiceTask: string;
};

export type RoadmapModule = {
  id: string;
  title: string;
  skill: string;
  lessons: RoadmapLesson[];
};

export type RoadmapPhase = {
  id: string;
  title: string;
  description: string;
  modules: RoadmapModule[];
};

export type SkillEvidence = {
  id: string;
  skill: string;
  type: "github" | "project" | "assessment" | "task";
  url?: string;
  score?: number;
  description: string;
  state: "Evidence submitted";
  createdAt: Date;
};

export type LearningRoadmap = {
  id: string;
  userId: string;
  jobId: string;
  roleTitle: string;
  phases: RoadmapPhase[];
  skillStates: Record<string, "Missing" | "Learning" | "Practiced" | "Evidence submitted">;
  evidence: SkillEvidence[];
  activityDates: string[];
  updatedAt: Date;
};

function loadJobDataset(): JobPosting[] {
  const raw = JSON.parse(readFileSync(resolve(process.cwd(), "Data/job_postings_dataset.json"), "utf8")) as Array<Record<string, unknown>>;
  const seen = new Set<string>();
  return raw.flatMap((item) => {
    const jobId = typeof item.job_id === "string" ? item.job_id.trim() : "";
    if (!jobId || seen.has(jobId)) return [];
    seen.add(jobId);
    const now = new Date();
    return [{
      id: randomUUID(),
      jobId,
      roleCategory: String(item.role_category || ""),
      jobTitle: String(item.job_title || ""),
      company: String(item.company || ""),
      companyType: String(item.company_type || ""),
      location: String(item.location || ""),
      experienceLevel: String(item.experience_level || ""),
      minExpYears: Number(item.min_exp_years || 0),
      maxExpYears: Number(item.max_exp_years || 0),
      salaryRangeLpa: String(item.salary_range_lpa || ""),
      education: String(item.education || ""),
      responsibilities: String(item.responsibilities || ""),
      jobDescription: String(item.job_description || ""),
      dataSource: String(item.data_source || "unknown"),
      status: "active",
      createdAt: now,
      updatedAt: now,
    } satisfies JobPosting];
  });
}

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  // Resume CRUD
  getResume(id: string): Promise<Resume | undefined>;
  getResumesByUser(userId: string): Promise<Resume[]>;
  createResume(resume: InsertResume): Promise<Resume>;
  updateResume(id: string, userId: string, data: { name?: string; data?: any }): Promise<Resume | undefined>;
  deleteResume(id: string, userId: string): Promise<boolean>;
  listJobPostings(): Promise<JobPosting[]>;
  getJobPosting(jobId: string): Promise<JobPosting | undefined>;
  getStudentProfile(userId: string): Promise<StudentProfile | undefined>;
  saveStudentProfile(userId: string, data: StudentProfileData): Promise<StudentProfile>;
  getLatestResume(userId: string): Promise<Resume | undefined>;
  saveAnalysisReport(userId: string, jobId: string, resumeId: string, report: AnalysisReportData): Promise<AnalysisReport>;
  getAnalysisReport(userId: string, id: string): Promise<AnalysisReport | undefined>;
  getAnalysisHistory(userId: string): Promise<AnalysisReport[]>;
  getLearningRoadmap(userId: string, jobId: string): Promise<LearningRoadmap | undefined>;
  saveLearningRoadmap(roadmap: LearningRoadmap): Promise<LearningRoadmap>;
  updateRoadmapLesson(userId: string, jobId: string, lessonId: string, patch: { checklist?: Array<{ id: string; title: string; completed: boolean }>; completed?: boolean; notes?: string }): Promise<LearningRoadmap | undefined>;
  submitSkillEvidence(userId: string, jobId: string, evidence: Omit<SkillEvidence, "id" | "createdAt" | "state">): Promise<LearningRoadmap | undefined>;
}

type PersistedStorage = {
  users: User[];
  resumes: Resume[];
  profiles: StudentProfile[];
  reports: AnalysisReport[];
  roadmaps: LearningRoadmap[];
};

export class FileStorage implements IStorage {
  private users = new Map<string, User>();
  private resumes = new Map<string, Resume>();
  private jobs = new Map<string, JobPosting>(loadJobDataset().map((job) => [job.jobId, job]));
  private profiles = new Map<string, StudentProfile>();
  private reports = new Map<string, AnalysisReport>();
  private roadmaps = new Map<string, LearningRoadmap>();
  private readonly filePath: string;
  private persistQueue: Promise<void> = Promise.resolve();

  constructor() {
    const dataDirectory = resolve(process.env.RESUMEHUB_DATA_DIR || resolve(process.cwd(), ".resumehub-data"));
    this.filePath = resolve(dataDirectory, "storage.json");
    this.load();
  }

  private load() {
    if (!existsSync(this.filePath)) return;
    const data = JSON.parse(readFileSync(this.filePath, "utf8")) as Partial<PersistedStorage>;
    this.users = new Map((data.users || []).map((user) => [user.id, user]));
    this.resumes = new Map((data.resumes || []).map((resume) => [resume.id, {
      ...resume,
      createdAt: new Date(resume.createdAt),
      updatedAt: new Date(resume.updatedAt),
    }]));
    this.profiles = new Map((data.profiles || []).map((profile) => [profile.userId, {
      ...profile,
      updatedAt: new Date(profile.updatedAt),
    }]));
    this.reports = new Map((data.reports || []).map((report) => [report.id, {
      ...report,
      createdAt: new Date(report.createdAt),
    }]));
    this.roadmaps = new Map((data.roadmaps || []).map((roadmap) => [this.roadmapKey(roadmap.userId, roadmap.jobId), {
      ...roadmap,
      updatedAt: new Date(roadmap.updatedAt),
      activityDates: roadmap.activityDates || [],
      evidence: (roadmap.evidence || []).map((item) => ({ ...item, createdAt: new Date(item.createdAt) })),
    }]));
  }

  private roadmapKey(userId: string, jobId: string) {
    return `${userId}:${jobId}`;
  }

  private persist() {
    const persistSnapshot = async () => {
      const snapshot: PersistedStorage = {
        users: Array.from(this.users.values()),
        resumes: Array.from(this.resumes.values()),
        profiles: Array.from(this.profiles.values()),
        reports: Array.from(this.reports.values()),
        roadmaps: Array.from(this.roadmaps.values()),
      };
      await mkdir(dirname(this.filePath), { recursive: true, mode: 0o700 });
      const temporaryPath = `${this.filePath}.${randomUUID()}.tmp`;
      await writeFile(temporaryPath, JSON.stringify(snapshot), { encoding: "utf8", mode: 0o600 });
      try {
        await rename(temporaryPath, this.filePath);
      } catch (error) {
        await unlink(temporaryPath);
        throw error;
      }
    };
    const pending = this.persistQueue.catch(() => undefined).then(persistSnapshot);
    this.persistQueue = pending;
    return pending;
  }

  async getUser(id: string) { return this.users.get(id); }
  async getUserByUsername(username: string) {
    return Array.from(this.users.values()).find(u => u.username === username);
  }
  async createUser(insertUser: InsertUser): Promise<User> {
    const id = randomUUID();
    const user: User = { ...insertUser, id };
    this.users.set(id, user);
    await this.persist();
    return user;
  }

  async getResume(id: string) { return this.resumes.get(id); }
  async getResumesByUser(userId: string) {
    return Array.from(this.resumes.values()).filter(r => r.userId === userId);
  }
  async createResume(insert: InsertResume): Promise<Resume> {
    const id = randomUUID();
    const now = new Date();
    const resume: Resume = { id, userId: insert.userId, name: insert.name ?? "Untitled Resume", data: insert.data, createdAt: now, updatedAt: now };
    this.resumes.set(id, resume);
    await this.persist();
    return resume;
  }
  async updateResume(id: string, userId: string, patch: { name?: string; data?: any }) {
    const existing = this.resumes.get(id);
    if (!existing || existing.userId !== userId) return undefined;
    const updated: Resume = { ...existing, ...patch, updatedAt: new Date() };
    this.resumes.set(id, updated);
    await this.persist();
    return updated;
  }
  async deleteResume(id: string, userId: string) {
    const existing = this.resumes.get(id);
    if (!existing || existing.userId !== userId) return false;
    this.resumes.delete(id);
    await this.persist();
    return true;
  }

  async listJobPostings() { return Array.from(this.jobs.values()); }
  async getJobPosting(jobId: string) { return this.jobs.get(jobId); }
  async getStudentProfile(userId: string) { return this.profiles.get(userId); }
  async saveStudentProfile(userId: string, data: StudentProfileData) {
    const existing = this.profiles.get(userId);
    const sections = [data.personal, data.education, data.skills, data.projects?.length ? data.projects : undefined, data.certifications?.length ? data.certifications : undefined, data.internships?.length ? data.internships : undefined];
    const completionPercent = Math.round((sections.filter(Boolean).length / sections.length) * 100);
    const profile: StudentProfile = {
      id: existing?.id || randomUUID(),
      userId,
      data,
      completionPercent,
      updatedAt: new Date(),
    };
    this.profiles.set(userId, profile);
    await this.persist();
    return profile;
  }

  async getLatestResume(userId: string) {
    return Array.from(this.resumes.values()).filter((resume) => resume.userId === userId).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
  }
  async saveAnalysisReport(userId: string, jobId: string, resumeId: string, report: AnalysisReportData) {
    const saved: AnalysisReport = { id: randomUUID(), userId, jobId, resumeId, report, createdAt: new Date() };
    this.reports.set(saved.id, saved);
    await this.persist();
    return saved;
  }
  async getAnalysisReport(userId: string, id: string) {
    const report = this.reports.get(id);
    return report?.userId === userId ? report : undefined;
  }
  async getAnalysisHistory(userId: string) {
    return Array.from(this.reports.values()).filter((report) => report.userId === userId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }
  async getLearningRoadmap(userId: string, jobId: string) {
    return this.roadmaps.get(this.roadmapKey(userId, jobId));
  }
  async saveLearningRoadmap(roadmap: LearningRoadmap) {
    roadmap.updatedAt = new Date();
    this.roadmaps.set(this.roadmapKey(roadmap.userId, roadmap.jobId), roadmap);
    await this.persist();
    return roadmap;
  }
  async updateRoadmapLesson(userId: string, jobId: string, lessonId: string, patch: { checklist?: Array<{ id: string; title: string; completed: boolean }>; completed?: boolean; notes?: string }) {
    const roadmap = this.roadmaps.get(this.roadmapKey(userId, jobId));
    if (!roadmap) return undefined;
    for (const phase of roadmap.phases) {
      for (const module of phase.modules) {
        const lesson = module.lessons.find((item) => item.id === lessonId);
        if (!lesson) continue;
        if (patch.checklist) lesson.checklist = patch.checklist;
        if (typeof patch.completed === "boolean") lesson.completed = patch.completed;
        else if (patch.checklist) lesson.completed = patch.checklist.length > 0 && patch.checklist.every((item) => item.completed);
        if (typeof patch.notes === "string") lesson.notes = patch.notes;
        roadmap.updatedAt = new Date();
        const hasActivity = lesson.completed || (patch.checklist?.some((item) => item.completed) ?? false);
        if (hasActivity) {
          const today = new Date().toISOString().slice(0, 10);
          roadmap.activityDates = Array.from(new Set([...roadmap.activityDates, today]));
        }
        this.roadmaps.set(this.roadmapKey(userId, jobId), roadmap);
        await this.persist();
        return roadmap;
      }
    }
    return undefined;
  }
  async submitSkillEvidence(userId: string, jobId: string, evidence: Omit<SkillEvidence, "id" | "createdAt" | "state">) {
    const roadmap = this.roadmaps.get(this.roadmapKey(userId, jobId));
    if (!roadmap) return undefined;
    const item: SkillEvidence = { ...evidence, id: randomUUID(), state: "Evidence submitted", createdAt: new Date() };
    roadmap.evidence.push(item);
    roadmap.skillStates[evidence.skill] = "Evidence submitted";
    roadmap.updatedAt = new Date();
    this.roadmaps.set(this.roadmapKey(userId, jobId), roadmap);
    await this.persist();
    return roadmap;
  }
}

export const storage = new FileStorage();
