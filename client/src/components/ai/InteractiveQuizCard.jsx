import React, { memo, useState } from 'react';
import { CheckCircle2, Eye, RotateCcw, XCircle } from 'lucide-react';
import { AIMarkdown } from './AIMarkdown.jsx';

export const InteractiveQuizCard = memo(function InteractiveQuizCard({ quiz, fallbackMarkdown }) {
  const [answers, setAnswers] = useState({});
  const [revealAll, setRevealAll] = useState(false);
  const [showMarkdownView, setShowMarkdownView] = useState(false);

  if (!quiz?.questions?.length) {
    return <AIMarkdown content={fallbackMarkdown} />;
  }

  const total = quiz.questions.length;
  const answeredCount = Object.keys(answers).length;
  const score = quiz.questions.reduce(
    (acc, q) => (answers[q.number] === q.correctAnswer ? acc + 1 : acc),
    0
  );

  return (
    <div className="space-y-4 min-w-0 max-w-full">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-black/10 dark:border-white/15">
        <div>
          <h3 className="text-[16px] font-bold text-[#7C3AED] dark:text-[#C4B5FD]">
            {quiz.title || 'Practice MCQs'}
          </h3>
          <p className="text-[12px] text-[var(--text-secondary)] capitalize">
            {total} questions • {quiz.difficulty || 'medium'} difficulty
            {answeredCount > 0 ? ` • Score: ${score}/${total}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setRevealAll((v) => !v)}
            className="px-2.5 py-1 rounded-md bg-[var(--bg-surface)] text-[12px] font-semibold text-[#7C3AED] border border-[#7C3AED]/30 flex items-center gap-1"
          >
            <Eye className="w-3.5 h-3.5" />
            {revealAll ? 'Hide Answers' : 'Show Answers'}
          </button>
          {answeredCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setAnswers({});
                setRevealAll(false);
              }}
              className="px-2.5 py-1 rounded-md bg-[var(--bg-surface)] text-[12px] font-semibold text-[var(--text-secondary)] border campus-divider flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowMarkdownView((v) => !v)}
            className="px-2.5 py-1 rounded-md bg-[var(--bg-surface)] text-[12px] font-semibold text-[var(--text-secondary)] border campus-divider"
          >
            {showMarkdownView ? 'Interactive View' : 'Text View'}
          </button>
        </div>
      </div>

      {showMarkdownView ? (
        <AIMarkdown content={fallbackMarkdown} />
      ) : (
        <div className="space-y-4">
          {quiz.questions.map((q) => {
            const selected = answers[q.number];
            const showResult = Boolean(selected) || revealAll;

            return (
              <div
                key={q.number}
                className="rounded-xl bg-[var(--bg-surface)] border campus-divider p-3.5 space-y-2.5 shadow-sm"
              >
                <p className="font-semibold text-[14px] leading-snug text-[var(--text-primary)]">
                  Question {q.number}: {q.question}
                </p>

                <div className="grid grid-cols-1 gap-2">
                  {['A', 'B', 'C', 'D'].map((optKey) => {
                    const isSelected = selected === optKey;
                    const isCorrect = q.correctAnswer === optKey;

                    let optionStyle =
                      'border campus-divider bg-[var(--bg-input)]/60 hover:bg-[var(--bg-input)] text-[var(--text-primary)]';
                    if (showResult && isCorrect) {
                      optionStyle =
                        'border-[#42B72A] bg-[#42B72A]/12 text-[#1e6b10] dark:text-[#86efac] font-medium';
                    } else if (showResult && isSelected && !isCorrect) {
                      optionStyle =
                        'border-[#FA383E] bg-[#FA383E]/12 text-[#b91c1c] dark:text-[#fca5a5]';
                    }

                    return (
                      <button
                        key={optKey}
                        type="button"
                        onClick={() => setAnswers((prev) => ({ ...prev, [q.number]: optKey }))}
                        className={`w-full text-left px-3 py-2 rounded-lg border text-[13.5px] leading-snug flex items-start justify-between gap-2 transition-colors min-h-[40px] ${optionStyle}`}
                      >
                        <span className="break-words">
                          <span className="font-bold mr-1.5">{optKey}.</span>
                          {q.options[optKey]}
                        </span>
                        {showResult && isCorrect && (
                          <CheckCircle2 className="w-4 h-4 text-[#42B72A] shrink-0 mt-0.5" />
                        )}
                        {showResult && isSelected && !isCorrect && (
                          <XCircle className="w-4 h-4 text-[#FA383E] shrink-0 mt-0.5" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {showResult && (
                  <div className="mt-2 pt-2 border-t campus-divider text-[13px] space-y-1 leading-relaxed">
                    <p className="font-semibold text-[#247a13] dark:text-[#86efac]">
                      Correct Answer: {q.correctAnswer}
                    </p>
                    <p className="text-[var(--text-secondary)]">
                      <span className="font-semibold text-[var(--text-primary)]">Explanation: </span>
                      {q.explanation}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
