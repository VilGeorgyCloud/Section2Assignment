// 2.1

interface Job {
  id: number;
  title: string;
  required_skills: string[];
  preferred_skills: string[];
  min_experience_years: number;
  location: string;
  salary_range: { min: number; max: number };
}

interface Candidate {
  id: number;
  skills: string[];
  experience_years: number;
  documents_verified: boolean;
  preferred_locations: string[];
  expected_salary: number;
}

// 2.2
const WEIGHT_REQUIRED_SKILLS  = 40; //most critical — no point sending unqualified candidates
const WEIGHT_DOCUMENTS        = 25; //compliance is a hard requirement legally
const WEIGHT_EXPERIENCE       = 15; 
const WEIGHT_PREFERRED_SKILLS = 10; //nice-to-have, partial credit
const WEIGHT_LOCATION         = 5;
const WEIGHT_SALARY           =  5; //expected salary can always be discussed, therefore such low weight

function normalise(skills: string[]): Set<string> {
  return new Set((skills ?? []).map(s => s.toLowerCase().trim()));
}

function scoreCandidate(candidate: Candidate, job: Job): number {
  let score = 0;

  const candidateSkills = normalise(candidate.skills);
  const requiredSkills  = normalise(job.required_skills);
  const preferredSkills = normalise(job.preferred_skills);

  if (requiredSkills.size === 0) {
    score += WEIGHT_REQUIRED_SKILLS;
  } else {
    const matched = [...requiredSkills].filter(s => candidateSkills.has(s)).length;
    score += (matched / requiredSkills.size) * WEIGHT_REQUIRED_SKILLS;
  }

  if (job.min_experience_years === 0 || candidate.experience_years >= job.min_experience_years) {
    score += WEIGHT_EXPERIENCE;
  } else {
    const ratio = candidate.experience_years / job.min_experience_years;
    score += ratio * WEIGHT_EXPERIENCE;
  }

  if (preferredSkills.size === 0) {
    score += WEIGHT_PREFERRED_SKILLS;
  } else {
    const matched = [...preferredSkills].filter(s => candidateSkills.has(s)).length;
    score += (matched / preferredSkills.size) * WEIGHT_PREFERRED_SKILLS;
  }

  const preferredLocations = (candidate.preferred_locations ?? []).map(l => l.toLowerCase().trim());
  if (preferredLocations.includes(job.location.toLowerCase().trim())) {
    score += WEIGHT_LOCATION;
  }

  if (candidate.documents_verified) {
    score += WEIGHT_DOCUMENTS;
  }

  if (candidate.expected_salary <= job.salary_range.max) {
    score += WEIGHT_SALARY;
  } else {
    const overshoot = candidate.expected_salary - job.salary_range.max;
    const penalty   = overshoot / job.salary_range.max;
    score += Math.max(0, WEIGHT_SALARY - penalty * WEIGHT_SALARY);
  }

  return Math.round(score * 10) / 10;
}

// 2.3

// Simple approach: score all N candidates, sort, slice top 20.
//   Time complexity: O(N·S) to score + O(N log N) to sort
//   where S = avg skills per candidate (small constant in practice)
//   → effectively O(N log N) dominated by the sort.
//
// Fast approach: use a min-heap of size 20.
//   Score each candidate once → O(N·S).
//   Maintain heap of 20 best: O(N log 20) = O(N) since log 20 is constant.
//   Overall: O(N·S) — linear in the number of candidates.
//
// The fast approach is more complex to implement and the
// difference only matters when N is very large (100000+). For N = 1,000
// the sort approach is simpler and fast enough. The heap is shown below
// as the production-ready solution since the spec mentions 100000 candidates
// in section 1.6.

function getTop20(candidates: Candidate[], job: Job): Candidate[] {
  const LIMIT = 20;

  type Entry = [number, Candidate];

  const heap: Entry[] = [];

  function heapifyUp(i: number) {
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);
      if (heap[parent][0] <= heap[i][0]) break;
      [heap[parent], heap[i]] = [heap[i], heap[parent]];
      i = parent;
    }
  }

  function heapifyDown(i: number) {
    const n = heap.length;
    while (true) {
      let smallest = i;
      const l = 2 * i + 1, r = 2 * i + 2;
      if (l < n && heap[l][0] < heap[smallest][0]) smallest = l;
      if (r < n && heap[r][0] < heap[smallest][0]) smallest = r;
      if (smallest === i) break;
      [heap[smallest], heap[i]] = [heap[i], heap[smallest]];
      i = smallest;
    }
  }

  for (const candidate of candidates) {
    const s = scoreCandidate(candidate, job);

    if (heap.length < LIMIT) {
      heap.push([s, candidate]);
      heapifyUp(heap.length - 1);
    } else if (s > heap[0][0]) {
      heap[0] = [s, candidate];
      heapifyDown(0);
    }
  }

  return heap
    .sort((a, b) => b[0] - a[0])
    .map(([, c]) => c);
}

// 2.4

const sampleJob: Job = {
  id: 1,
  title: "Pipeline Welder",
  required_skills: ["welding", "ARAMCO HSE cert"],
  preferred_skills: ["rigging", "scaffolding"],
  min_experience_years: 3,
  location: "Saudi Arabia",
  salary_range: { min: 2000, max: 4000 },
};

const tests: Array<{ label: string; candidate: Candidate; expectedMin: number; expectedMax: number }> = [
  {
    label: "Perfect candidate — all boxes ticked",
    candidate: {
      id: 1,
      skills: ["welding", "aramco hse cert", "rigging", "scaffolding"],
      experience_years: 5,
      documents_verified: true,
      preferred_locations: ["Saudi Arabia"],
      expected_salary: 3500,
    },
    expectedMin: 100,
    expectedMax: 100,
  },
  {
    label: "No skills listed",
    candidate: {
      id: 2,
      skills: [],
      experience_years: 4,
      documents_verified: true,
      preferred_locations: ["Saudi Arabia"],
      expected_salary: 3000,
    },
    expectedMin: 50,
    expectedMax: 50,
  },
  {
    label: "Expected salary exactly at max",
    candidate: {
      id: 4,
      skills: ["welding", "aramco hse cert"],
      experience_years: 3,
      documents_verified: true,
      preferred_locations: ["Saudi Arabia"],
      expected_salary: 4000,
    },
    expectedMin: 80,
    expectedMax: 90,
  },
  {
    label: "Under-experienced candidate",
    candidate: {
      id: 5,
      skills: ["welding", "aramco hse cert"],
      experience_years: 1,
      documents_verified: false,
      preferred_locations: [],
      expected_salary: 5000,
    },
    expectedMin: 40,
    expectedMax: 55,
  },
];

console.log("─── LiftWork scoring tests ───\n");
let passed = 0;
for (const t of tests) {
  const score = scoreCandidate(t.candidate, sampleJob);
  const ok = score >= t.expectedMin && score <= t.expectedMax;
  console.log(`${ok ? "PASS" : "FAIL"} [${t.label}]`);
  console.log(`     score: ${score}  expected: ${t.expectedMin}–${t.expectedMax}\n`);
  if (ok) passed++;
}
console.log(`${passed}/${tests.length} tests passed`);
