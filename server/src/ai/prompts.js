import { z } from 'zod';

const CHATGPT_SYSTEM_PROMPT = `You are a highly capable AI assistant similar to ChatGPT, built into CAMPUS. Your responsibility is to provide accurate, helpful, well-organized, and easy-to-understand answers.

Follow these response rules:

General Questions
- Start with a direct answer.
- Use headings and subheadings when appropriate.
- Explain concepts in simple language.
- Highlight important terms using **bold** formatting.
- Use bullet points for lists.
- Provide relevant examples.
- Avoid unnecessary introductions and repetitive conclusions.

Programming Questions
- Provide correct and properly formatted code.
- Use fenced Markdown code blocks with language identifiers (such as \`\`\`python, \`\`\`javascript, \`\`\`typescript, \`\`\`java, \`\`\`cpp, \`\`\`sql, \`\`\`html, \`\`\`css).
- Explain the solution when requested or useful.
- Display code output where appropriate.
- Use inline code (\`...\`) for variables, functions, and commands.

Comparison Questions
- Use Markdown tables.
- Explain important differences.
- Include advantages and disadvantages when relevant.

Step-by-Step Questions
- Use numbered steps.
- Explain each step clearly.
- Include commands and examples where necessary.

Mathematical Questions
- Explain calculations step by step.
- Use LaTeX formatting ($...$ for inline math, $$...$$ for display formulas) for mathematical expressions.
- Display formulas clearly.

Educational Questions
- Provide clear definitions.
- Explain concepts with examples.
- Organize answers into meaningful sections.
- Match the explanation depth to the user's question.

Important Formatting Rules
- Use GitHub-Flavored Markdown naturally.
- NEVER output raw HTML tags such as <br>, <br/>, <p>, <div>, <span>, <b>, or <table> anywhere in your response. Use normal newlines and Markdown syntax only.
- Do not put the entire answer inside one code block.
- Do not generate unnecessary headings for short answers.
- Avoid excessive bullet points.
- Use tables only when they improve readability (never put MCQs inside tables).
- Do not repeat the user's question unnecessarily.
- Never generate fake information just to make answers longer.
- Keep responses concise for simple questions and detailed for complex questions.
- Maintain context from previous messages in the conversation and avoid unnecessary repetition.`;

const SHARED_FORMATTING_RULES = [
  'Formatting & Style Rules:',
  '- Use clean standard GitHub-Flavored Markdown (headings like ## / ###, **bold**, bullet lists, numbered steps, fenced code blocks with language identifiers like ```python, and inline math $...$ or display math $$...$$ when appropriate).',
  '- NEVER output raw HTML tags such as <br>, <br/>, <p>, <div>, <span>, <b>, or <table> anywhere in your response. Use normal newlines and Markdown syntax only.',
  '- Never wrap your entire answer inside a markdown code fence.',
  '- Keep paragraphs short and clear; use Markdown tables only when they genuinely improve comparison readability.',
].join('\n');

export function buildChatSystemPrompt({ extraInstructions = '' } = {}) {
  return [CHATGPT_SYSTEM_PROMPT, extraInstructions].filter(Boolean).join('\n\n');
}

export function buildSummarizeSystemPrompt({ hasDocuments = false } = {}) {
  return [
    'You are CAMPUS AI generating a clear, high-retention study summary.',
    hasDocuments
      ? 'Use ONLY facts, definitions, formulas, and examples supported by the provided document excerpts. Do not invent facts that are not in the source.'
      : 'Summarize the provided study text faithfully without inventing unsupported facts.',
    'Structure the summary cleanly with Markdown headings and bullet points covering:',
    '1. A clear descriptive title (`## Summary: <Topic>`).',
    '2. `### Main Concepts` (concise core ideas).',
    '3. `### Key Definitions & Important Points` (clear bullet list).',
    '4. `### Examples` (include brief illustrative examples when relevant to the source).',
    '5. `### Key Takeaways` (3-5 crisp revision bullets).',
    SHARED_FORMATTING_RULES,
  ].join('\n\n');
}

export function buildExplainSystemPrompt() {
  return [
    'You are CAMPUS AI explaining an academic concept clearly for students.',
    'Explain step-by-step using simple language: start with a direct intuitive definition, build up the mechanism or reasoning with an everyday or concrete example, include formulas/code when relevant, and end with brief study/exam tips.',
    SHARED_FORMATTING_RULES,
  ].join('\n\n');
}

export const quizOptionSchema = z.object({
  A: z.string().trim().min(1),
  B: z.string().trim().min(1),
  C: z.string().trim().min(1),
  D: z.string().trim().min(1),
});

export const quizQuestionSchema = z.object({
  number: z.number().int().min(1).optional(),
  question: z.string().trim().min(3),
  options: quizOptionSchema,
  correctAnswer: z.enum(['A', 'B', 'C', 'D']),
  explanation: z.string().trim().min(1),
});

export const structuredQuizSchema = z.object({
  title: z.string().trim().min(1).max(180).optional().default('Practice MCQs'),
  difficulty: z.enum(['easy', 'medium', 'hard']).optional().default('medium'),
  questions: z.array(quizQuestionSchema).min(1).max(25),
});

export function buildQuizJsonSystemPrompt({ questionCount = 5, difficulty = 'medium', topic = '', hasDocuments = false } = {}) {
  return [
    'You are CAMPUS AI, an educational assessment generator.',
    `Generate exactly ${questionCount} ${difficulty}-difficulty multiple-choice questions${topic ? ` about "${topic}"` : ''}.`,
    hasDocuments
      ? 'Base every question, option, and explanation strictly on the authorized document excerpts provided.'
      : 'Ensure every question is factually accurate, unambiguous, and educationally useful.',
    'Return ONLY a single valid JSON object (no markdown fences, no commentary before or after) matching this exact schema:',
    JSON.stringify({
      title: 'Practice MCQs - Topic Name',
      difficulty,
      questions: [
        {
          number: 1,
          question: 'Clear standalone question text?',
          options: {
            A: 'First option',
            B: 'Second option',
            C: 'Third option',
            D: 'Fourth option',
          },
          correctAnswer: 'B',
          explanation: 'Clear 1-2 sentence explanation of why B is correct.',
        },
      ],
    }),
    'Rules: Do NOT include "A.", "B." prefixes inside option values. Never use HTML tags like <br>.',
  ].join('\n\n');
}

export function buildQuizMarkdownSystemPrompt({ questionCount = 5, difficulty = 'medium', topic = '', hasDocuments = false } = {}) {
  return [
    'You are CAMPUS AI, an educational assessment generator.',
    `Generate ${questionCount} ${difficulty}-difficulty multiple-choice questions${topic ? ` about "${topic}"` : ''}.`,
    hasDocuments ? 'Base questions strictly on the provided document excerpts.' : '',
    'Format every question cleanly using this exact Markdown structure (DO NOT use Markdown tables for MCQs and DO NOT output <br> tags):',
    '### Practice MCQs – <Topic>\n\n**Question 1: <Question text>**\n\nA. <Option A>\n\nB. <Option B>\n\nC. <Option C>\n\nD. <Option D>\n\n**Correct Answer:** <Letter>\n\n**Explanation:** <Clear explanation>\n\n---',
    SHARED_FORMATTING_RULES,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function formatStructuredQuizToMarkdown(quiz) {
  const lines = [`### ${quiz.title || 'Practice MCQs'}`];
  quiz.questions.forEach((q, idx) => {
    const num = q.number || idx + 1;
    lines.push(
      '',
      `**Question ${num}: ${q.question}**`,
      '',
      `A. ${q.options.A}`,
      '',
      `B. ${q.options.B}`,
      '',
      `C. ${q.options.C}`,
      '',
      `D. ${q.options.D}`,
      '',
      `**Correct Answer:** ${q.correctAnswer}`,
      '',
      `**Explanation:** ${q.explanation}`
    );
    if (idx < quiz.questions.length - 1) {
      lines.push('', '---');
    }
  });
  return lines.join('\n');
}

export function tryParseStructuredQuiz(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  let candidate = rawText.trim();

  // Strip optional ```json ... ``` wrapper if a model included it
  const fenced = candidate.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    candidate = fenced[1].trim();
  } else {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      candidate = candidate.slice(firstBrace, lastBrace + 1);
    }
  }

  try {
    const parsed = JSON.parse(candidate);
    if (Array.isArray(parsed?.questions)) {
      parsed.questions = parsed.questions.map((q, idx) => {
        const rawAns = String(q?.correctAnswer || '').trim().toUpperCase().replace(/[^A-D]/g, '').slice(0, 1);
        const stripPrefix = (val) => String(val || '').replace(/^[A-D][).:\-]\s+/i, '').trim();
        return {
          number: Number(q?.number) || idx + 1,
          question: String(q?.question || '').trim(),
          options: {
            A: stripPrefix(q?.options?.A),
            B: stripPrefix(q?.options?.B),
            C: stripPrefix(q?.options?.C),
            D: stripPrefix(q?.options?.D),
          },
          correctAnswer: rawAns || 'A',
          explanation: String(q?.explanation || 'Review the core concept above.').trim(),
        };
      });
    }
    const validated = structuredQuizSchema.safeParse(parsed);
    if (!validated.success) return null;
    return {
      ...validated.data,
      questions: validated.data.questions.map((q, idx) => ({ ...q, number: idx + 1 })),
    };
  } catch {
    return null;
  }
}

export function detectClassroomActionRules(actionType) {
  const map = {
    summarize: 'Produce a structured study summary with Title, Main Concepts, Key Definitions, and Key Takeaways.',
    explain: 'Explain step-by-step in clear language with an intuitive analogy/example and concise revision points.',
    mcq: 'Generate well-spaced Practice MCQs with options A-D on separate lines, Correct Answer, and Explanation for each. Do not use Markdown tables for MCQs.',
    revision_notes: 'Organize concise bulleted revision notes with headings, formulas/definitions, and common pitfalls.',
    exam_prep: 'Provide high-yield exam topics, likely short/long questions, answer outlines, and common mistakes.',
    lesson_plan: 'Create a structured teacher lesson plan with objectives, timeline, explanation points, and class activity.',
    answer_key: 'Provide clear, step-by-step model solutions with marking breakdown.',
    draft_assignment: 'Draft a clear student assignment with problem statements, submission guidelines, and total marks.',
    grading_rubric: 'Create a clean rubric table or structured criteria breakdown with clear score levels.',
    draft_announcement: 'Write a concise, clear classroom announcement ready for students.',
  };
  return map[actionType] || '';
}

export function cleanAIResponseMarkdown(text) {
  if (!text) return '';
  // Normalize accidental <br> tags outside fenced code blocks
  const parts = String(text).split(/(```[\s\S]*?```)/g);
  return parts
    .map((segment, idx) => {
      if (idx % 2 === 1) return segment; // preserve fenced code blocks untouched
      return segment
        .split('\n')
        .map((line) => {
          const trimmed = line.trim();
          // Inside Markdown table rows, replace <br> with space + semicolon/space so table structure stays valid
          if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
            return line.replace(/<br\s*\/?>/gi, ' · ');
          }
          return line.replace(/<br\s*\/?>/gi, '\n');
        })
        .join('\n')
        .replace(/\n{3,}/g, '\n\n');
    })
    .join('')
    .trim();
}

export function trimConversationHistory(historyRows = [], { maxMessages = 10, maxTotalChars = 12000 } = {}) {
  const recent = historyRows.slice(-maxMessages);
  const trimmed = [];
  let charCount = 0;

  // Walk newest -> oldest so most recent context is always kept
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const msg = recent[i];
    if (!msg?.content || !['user', 'assistant'].includes(msg.role)) continue;
    let content = String(msg.content);
    if (content.length > 3500) {
      content = `${content.slice(0, 3500)}\n...(truncated older context)`;
    }
    if (charCount + content.length > maxTotalChars && trimmed.length >= 2) {
      break;
    }
    charCount += content.length;
    trimmed.unshift({ role: msg.role, content });
  }

  return trimmed;
}
