const skillAliases: Record<string, string> = {
  js: "javascript",
  ts: "typescript",
  rest: "restapis",
  reactjs: "react",
  expressjs: "express",
  vuejs: "vue",
  nodejs: "nodejs",
  postgres: "postgresql",
  restfulapis: "restapis",
  restapi: "restapis",
  restapis: "restapis",
  oop: "oop",
  objectorientedprogramming: "oop",
  datastructure: "datastructures",
  datastructures: "datastructures",
  algorithm: "algorithms",
  algorithms: "algorithms",
  dsa: "dsa",
  cicd: "cicd",
  "amazon web services": "aws",
  googlecloud: "gcp",
  googlecloudplatform: "gcp",
  golang: "go",
  ml: "machinelearning",
  machinelearning: "machinelearning",
};

function normalizeWords(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/c\+\+/g, "cplusplus")
    .replace(/c#/g, "csharp")
    .replace(/\.net\b/g, "dotnet")
    .replace(/node\s*\.?\s*js/g, "nodejs")
    .replace(/react\s*\.?\s*js/g, "reactjs")
    .replace(/\b(express|next|nuxt|vue)\s*\.?\s*js\b/g, "$1js")
    .replace(/rest(?:ful)?\s+apis?/g, "restapis")
    .replace(/\br\s*studio\b/g, "rstudio")
    .replace(/postgre\s*sql|postgres\b/g, "postgresql")
    .replace(/object[-\s]+oriented[-\s]+programming/g, "oop")
    .replace(/\bdata\s+structures?\b/g, "datastructures")
    .replace(/\balgorithms?\b/g, "algorithms")
    .replace(/\bci\s*[-/]?\s*cd\b/g, "cicd")
    .replace(/\bcontinuous\s+integration(?:\s+and)?\s+continuous\s+(?:delivery|deployment)\b/g, "cicd")
    .replace(/\bamazon\s+web\s+services\b/g, "aws")
    .replace(/\bgoogle\s+cloud(?:\s+platform)?\b/g, "gcp")
    .replace(/\bmachine\s+learning\b/g, "machinelearning")
    .replace(/\bgolang\b/g, "go")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function normalizeSkill(skill: string) {
  const normalized = normalizeWords(skill);
  return skillAliases[normalized] || normalized;
}

const aliasesBySkill: Record<string, string[]> = {
  javascript: ["js"],
  typescript: ["ts"],
  react: ["reactjs", "react.js"],
  express: ["expressjs", "express.js"],
  vue: ["vuejs", "vue.js"],
  nodejs: ["node js", "node.js"],
  postgresql: ["postgres"],
  restapis: ["rest api", "restful api", "restful apis"],
  datastructures: ["data structure", "dsa"],
  algorithms: ["algorithm", "dsa"],
  oop: ["object-oriented programming", "object oriented programming"],
  cicd: ["ci/cd", "continuous integration and continuous delivery", "continuous integration and continuous deployment"],
  aws: ["amazon web services"],
  gcp: ["google cloud", "google cloud platform"],
  machinelearning: ["machine learning", "ml"],
  go: ["golang"],
};

export function skillMatchesText(text: string, skill: string) {
  const canonical = normalizeSkill(skill);
  if (!canonical) return false;
  if (canonical === "go") {
    return /(^|[^A-Za-z0-9])Go([^A-Za-z0-9]|$)/.test(text)
      || /\bgolang\b/i.test(text);
  }
  const normalizedText = ` ${normalizeWords(text)} `;
  const candidates = [canonical, ...(aliasesBySkill[canonical] || [])];
  return candidates.some((candidate) => {
    const normalizedCandidate = normalizeWords(candidate);
    return normalizedCandidate !== "" && normalizedText.includes(` ${normalizedCandidate} `);
  });
}
