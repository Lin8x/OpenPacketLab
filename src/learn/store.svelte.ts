// Open/closed state and progress for the Learn section.
import { MODULES, LESSONS } from "./index";
import { lessonLinks } from "../ui/lessonLinks";

const KEY = "opl.learn.v1";

interface Saved {
  done: string[];
  quiz: Record<string, number>;
  last?: string;
}

function load(): Saved {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    if (raw) {
      const s = JSON.parse(raw);
      return { done: Array.isArray(s.done) ? s.done : [], quiz: s.quiz && typeof s.quiz === "object" ? s.quiz : {}, last: s.last };
    }
  } catch {}
  return { done: [], quiz: {} };
}

class LearnState {
  open = $state(false);
  lesson = $state<string | null>(null);
  query = $state("");
  track = $state<"all" | "Network+" | "CCNA">("all");
  saved = $state<Saved>(load());

  persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.saved));
    } catch {}
  }
  isDone(id: string) {
    return this.saved.done.includes(id);
  }
  toggleDone(id: string) {
    this.saved.done = this.isDone(id) ? this.saved.done.filter((x) => x !== id) : [...this.saved.done, id];
    this.persist();
  }
  setQuiz(id: string, score: number) {
    this.saved.quiz = { ...this.saved.quiz, [id]: Math.max(score, this.saved.quiz[id] ?? 0) };
    this.persist();
  }
  progress() {
    return { done: this.saved.done.filter((id) => LESSONS.has(id)).length, total: LESSONS.size };
  }
  moduleProgress(moduleId: string) {
    const m = MODULES.find((x) => x.id === moduleId);
    if (!m) return 0;
    return m.lessons.filter((l) => this.isDone(l.id)).length;
  }
}

export const learn = new LearnState();

/** Opens the Learn section, optionally at a lesson. */
export function openLesson(id?: string | null) {
  learn.open = true;
  learn.lesson = id && LESSONS.has(id) ? id : null;
  if (learn.lesson) {
    learn.saved.last = learn.lesson;
    learn.persist();
  }
}

export function closeLearn() {
  learn.open = false;
}

// Lets lab guides link to lessons without importing the Learn section.
lessonLinks.register({ has: (id) => LESSONS.has(id), open: (id) => openLesson(id) });
