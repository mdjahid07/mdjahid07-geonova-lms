/**
 * Objective auto-grading. Correct answers NEVER leave the DB during an attempt;
 * grading happens server-side here. Supports MCQ, MSQ (partial credit),
 * TRUE_FALSE, FILL_BLANK, with optional negative marking.
 */
export interface GradeResult {
  awarded: number;
  isCorrect: boolean;
  autoGradable: boolean;
}

function normalize(s: string): string {
  return (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function correctOptionIds(options: any[]): string[] {
  return (options ?? [])
    .filter((o) => o.isCorrect === true || o.is_correct === true)
    .map((o) => String(o.id));
}

export function gradeQuestion(
  question: {
    type: string;
    options?: any;
    correctText?: string[];
    negativeMarks?: number;
  },
  marks: number,
  answer: { selectedOptions?: string[]; textAnswer?: string } | undefined,
  negativeMarkingEnabled: boolean,
): GradeResult {
  const neg = negativeMarkingEnabled ? Number(question.negativeMarks ?? 0) : 0;
  const selected = (answer?.selectedOptions ?? []).map(String);

  switch (question.type) {
    case 'MCQ':
    case 'TRUE_FALSE': {
      const correct = correctOptionIds(question.options ?? []);
      if (selected.length === 0) return { awarded: 0, isCorrect: false, autoGradable: true };
      const ok = selected.length === 1 && correct.includes(selected[0]);
      return { awarded: ok ? marks : (neg > 0 ? -neg : 0), isCorrect: ok, autoGradable: true };
    }
    case 'MSQ': {
      const correct = new Set(correctOptionIds(question.options ?? []));
      if (selected.length === 0) return { awarded: 0, isCorrect: false, autoGradable: true };
      const sel = new Set(selected);
      const chosenCorrect = [...sel].filter((s) => correct.has(s)).length;
      const chosenWrong = [...sel].filter((s) => !correct.has(s)).length;
      const total = correct.size || 1;
      // Partial credit: (correct − wrong)/total, clamped to [0,1].
      const fraction = Math.max(0, (chosenCorrect - chosenWrong) / total);
      const exact = chosenCorrect === correct.size && chosenWrong === 0;
      const awarded = exact ? marks : Math.round(marks * fraction * 100) / 100;
      return { awarded, isCorrect: exact, autoGradable: true };
    }
    case 'FILL_BLANK': {
      const accepted = (question.correctText ?? []).map(normalize);
      const given = normalize(answer?.textAnswer ?? '');
      const ok = given.length > 0 && accepted.includes(given);
      return { awarded: ok ? marks : (neg > 0 ? -neg : 0), isCorrect: ok, autoGradable: true };
    }
    default:
      // DESCRIPTIVE / PRACTICAL_GIS / CODE → manual (or GIS auto-grade) grading.
      return { awarded: 0, isCorrect: false, autoGradable: false };
  }
}
