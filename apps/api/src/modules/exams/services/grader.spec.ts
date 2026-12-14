import { gradeQuestion } from './grader';

const mcq = {
  type: 'MCQ',
  options: [
    { id: 'a', text: 'EPSG:4326', isCorrect: true },
    { id: 'b', text: 'EPSG:3857', isCorrect: false },
  ],
  negativeMarks: 0.25,
};

const msq = {
  type: 'MSQ',
  options: [
    { id: 'a', text: 'A', isCorrect: true },
    { id: 'b', text: 'B', isCorrect: true },
    { id: 'c', text: 'C', isCorrect: false },
    { id: 'd', text: 'D', isCorrect: false },
  ],
};

describe('gradeQuestion', () => {
  it('MCQ correct → full marks', () => {
    const r = gradeQuestion(mcq, 4, { selectedOptions: ['a'] }, false);
    expect(r).toMatchObject({ awarded: 4, isCorrect: true, autoGradable: true });
  });

  it('MCQ wrong with negative marking → penalty', () => {
    const r = gradeQuestion(mcq, 4, { selectedOptions: ['b'] }, true);
    expect(r.awarded).toBe(-0.25);
    expect(r.isCorrect).toBe(false);
  });

  it('MCQ wrong without negative marking → zero', () => {
    const r = gradeQuestion(mcq, 4, { selectedOptions: ['b'] }, false);
    expect(r.awarded).toBe(0);
  });

  it('MCQ unanswered → zero (no penalty)', () => {
    const r = gradeQuestion(mcq, 4, { selectedOptions: [] }, true);
    expect(r.awarded).toBe(0);
  });

  it('MSQ all correct → full marks', () => {
    const r = gradeQuestion(msq, 4, { selectedOptions: ['a', 'b'] }, false);
    expect(r).toMatchObject({ awarded: 4, isCorrect: true });
  });

  it('MSQ partial (1 of 2 correct) → half', () => {
    const r = gradeQuestion(msq, 4, { selectedOptions: ['a'] }, false);
    expect(r.awarded).toBe(2);
    expect(r.isCorrect).toBe(false);
  });

  it('MSQ 1 correct + 1 wrong → net zero fraction', () => {
    const r = gradeQuestion(msq, 4, { selectedOptions: ['a', 'c'] }, false);
    expect(r.awarded).toBe(0);
  });

  it('FILL_BLANK normalizes case/space', () => {
    const q = { type: 'FILL_BLANK', correctText: ['kerala'] };
    expect(gradeQuestion(q, 2, { textAnswer: '  Kerala ' }, false).awarded).toBe(2);
    expect(gradeQuestion(q, 2, { textAnswer: 'tamil nadu' }, false).awarded).toBe(0);
  });

  it('DESCRIPTIVE is not auto-gradable', () => {
    const r = gradeQuestion({ type: 'DESCRIPTIVE' }, 10, { textAnswer: 'essay' }, false);
    expect(r.autoGradable).toBe(false);
  });
});
