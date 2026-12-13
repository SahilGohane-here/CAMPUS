import React, { memo, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import rehypeSanitize from 'rehype-sanitize';
import { Check, Copy } from 'lucide-react';
import 'katex/dist/katex.min.css';
import 'highlight.js/styles/github-dark.css';

function normalizeMarkdownText(raw) {
  if (!raw) return '';
  const segments = String(raw).split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((segment, idx) => {
      if (idx % 2 === 1) return segment; // preserve fenced & inline code unchanged
      return segment
        .replace(/\\\[([\s\S]*?)\\\]/g, (_, expr) => `\n$$\n${expr.trim()}\n$$\n`)
        .replace(/\\\(([\s\S]*?)\\\)/g, (_, expr) => `$${expr.trim()}$`)
        .split('\n')
        .map((line) => {
          const trimmed = line.trim();
          if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
            return line.replace(/<br\s*\/?>/gi, ' · ');
          }
          return line.replace(/<br\s*\/?>/gi, '\n');
        })
        .join('\n');
    })
    .join('');
}

function safeUrlTransform(url) {
  const value = String(url || '').trim();
  if (!value) return '';
  if (
    value.startsWith('http://') ||
    value.startsWith('https://') ||
    value.startsWith('mailto:') ||
    value.startsWith('/') ||
    value.startsWith('#')
  ) {
    return value;
  }
  return '';
}

function copyTextToClipboard(text) {
  if (!text) return Promise.resolve(false);
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text) {
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

const LANGUAGE_LABELS = {
  js: 'javascript',
  jsx: 'jsx',
  ts: 'typescript',
  tsx: 'tsx',
  py: 'python',
  rb: 'ruby',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  yml: 'yaml',
  md: 'markdown',
  cs: 'csharp',
  'c++': 'cpp',
};

function formatCodeLanguage(className) {
  const match = /language-([\w+#.-]+)/i.exec(className || '');
  const raw = match?.[1]?.toLowerCase() || '';
  if (!raw || raw === 'plaintext' || raw === 'text') return 'code';
  return LANGUAGE_LABELS[raw] || raw;
}

function extractText(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (node?.props?.children !== undefined) return extractText(node.props.children);
  return '';
}

function CodeBlock({ className, children }) {
  const [copied, setCopied] = useState(false);
  const lang = formatCodeLanguage(className);

  const handleCopy = () => {
    const codeText = extractText(children).replace(/\n$/, '');
    copyTextToClipboard(codeText).then((ok) => {
      if (ok) {
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    });
  };

  return (
    <div className="my-3.5 rounded-xl overflow-hidden border border-black/15 dark:border-white/15 bg-[#0d1117] text-[#e6edf3] max-w-full shadow-sm">
      <div className="flex items-center justify-between px-3.5 py-2 bg-[#161b22] border-b border-white/10 text-[12px] font-mono text-[#9da7b3]">
        <span className="lowercase tracking-wide font-medium">{lang}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md hover:bg-white/10 text-[#c9d1d9] transition-colors text-[11.5px]"
          aria-label={`Copy ${lang} code`}
        >
          {copied ? <Check className="w-3.5 h-3.5 text-[#42B72A]" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied!' : 'Copy code'}</span>
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[13px] leading-[1.6] m-0 max-w-full font-mono whitespace-pre [tab-size:2]">
        <code className={`${className || ''} block font-mono`}>{children}</code>
      </pre>
    </div>
  );
}

const REMARK_PLUGINS = [remarkGfm, remarkMath];
const REHYPE_PLUGINS = [
  rehypeSanitize,
  [rehypeKatex, { strict: false }],
  [rehypeHighlight, { detect: true, ignoreMissing: true }],
];

const MARKDOWN_COMPONENTS = {
  h1: ({ children }) => (
    <h1 className="text-[19px] sm:text-[20px] font-bold mt-5 mb-2.5 first:mt-0 leading-snug text-[var(--text-primary)]">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="text-[17px] sm:text-[18px] font-bold mt-5 mb-2.5 first:mt-0 leading-snug pb-1 border-b border-black/8 dark:border-white/10 text-[var(--text-primary)]">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="text-[15.5px] font-bold mt-4 mb-1.5 first:mt-0 leading-snug text-[#6D28D9] dark:text-[#C4B5FD]">
      {children}
    </h3>
  ),
  h4: ({ children }) => (
    <h4 className="text-[14.5px] font-semibold mt-3.5 mb-1 first:mt-0 text-[var(--text-primary)]">
      {children}
    </h4>
  ),
  p: ({ children }) => <p className="mb-3 last:mb-0 leading-[1.68] break-words">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-[var(--text-primary)]">{children}</strong>,
  ul: ({ children }) => (
    <ul className="list-disc pl-5 my-2.5 space-y-1.5 leading-[1.65] [&>li>ul]:mt-1.5 [&>li>ol]:mt-1.5">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="list-decimal pl-5 my-2.5 space-y-1.5 leading-[1.65] [&>li>ul]:mt-1.5 [&>li>ol]:mt-1.5">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="pl-0.5 break-words">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-3.5 border-l-4 border-[#7C3AED] bg-[#7C3AED]/8 dark:bg-[#7C3AED]/15 px-3.5 py-2.5 rounded-r-lg text-[13.5px] leading-relaxed">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-4 border-black/10 dark:border-white/15" />,
  a: ({ href, children }) => {
    const safeHref = safeUrlTransform(href);
    if (!safeHref) return <span className="underline">{children}</span>;
    return (
      <a
        href={safeHref}
        target="_blank"
        rel="noopener noreferrer"
        className="text-[#1877F2] dark:text-[#60A5FA] underline break-all hover:opacity-85"
      >
        {children}
      </a>
    );
  },
  table: ({ children }) => (
    <div className="my-3.5 w-full max-w-full overflow-x-auto rounded-lg border border-black/15 dark:border-white/15 bg-[var(--bg-surface)]">
      <table className="w-full text-left border-collapse text-[13px] min-w-[360px]">{children}</table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="bg-[#F3E8FF]/70 dark:bg-[#7C3AED]/25 border-b border-black/10 dark:border-white/10">
      {children}
    </thead>
  ),
  tbody: ({ children }) => (
    <tbody className="divide-y divide-black/10 dark:divide-white/10">{children}</tbody>
  ),
  tr: ({ children }) => <tr className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03]">{children}</tr>,
  th: ({ children }) => (
    <th className="px-3.5 py-2.5 font-semibold text-[12.5px] whitespace-nowrap text-[var(--text-primary)]">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="px-3.5 py-2.5 align-top text-[13px] leading-snug text-[var(--text-primary)]">
      {children}
    </td>
  ),
  pre: ({ children }) => {
    const childArray = React.Children.toArray(children);
    const codeChild = childArray.find((el) => React.isValidElement(el));
    if (codeChild) {
      return (
        <CodeBlock className={codeChild.props?.className}>
          {codeChild.props?.children}
        </CodeBlock>
      );
    }
    return <CodeBlock>{children}</CodeBlock>;
  },
  code: ({ className, children, ...props }) => (
    <code
      className={`${className ? `${className} ` : ''}px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/15 font-mono text-[0.86em] break-words`}
      {...props}
    >
      {children}
    </code>
  ),
};

export const AIMarkdown = memo(function AIMarkdown({ content }) {
  const normalized = useMemo(() => normalizeMarkdownText(content), [content]);

  return (
    <div className="campus-markdown text-[14px] leading-relaxed min-w-0 max-w-full overflow-x-hidden">
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        rehypePlugins={REHYPE_PLUGINS}
        urlTransform={safeUrlTransform}
        components={MARKDOWN_COMPONENTS}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
});
