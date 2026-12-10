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
  const segments = String(raw).split(/(```[\s\S]*?```)/g);
  return segments
    .map((segment, idx) => {
      if (idx % 2 === 1) return segment;
      return segment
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

function CodeBlock({ className, children }) {
  const [copied, setCopied] = useState(false);
  const langMatch = /language-([\w+-]+)/.exec(className || '');
  const lang = langMatch?.[1] || 'code';

  const extractText = (node) => {
    if (typeof node === 'string') return node;
    if (Array.isArray(node)) return node.map(extractText).join('');
    if (node?.props?.children) return extractText(node.props.children);
    return '';
  };

  const handleCopy = () => {
    const codeText = extractText(children).replace(/\n$/, '');
    navigator.clipboard?.writeText(codeText).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <div className="my-3 rounded-lg overflow-hidden border border-black/15 dark:border-white/15 bg-[#0d1117] text-[#e6edf3] max-w-full">
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#161b22] border-b border-white/10 text-[11px] font-mono text-[#8b949e]">
        <span className="uppercase tracking-wide">{lang}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-white/10 text-[#c9d1d9] transition-colors"
        >
          {copied ? <Check className="w-3 h-3 text-[#42B72A]" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-[13px] leading-relaxed m-0 max-w-full">
        <code className={className}>{children}</code>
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
    <h1 className="text-[19px] font-bold mt-4 mb-2 first:mt-0 leading-snug text-[var(--text-primary)]">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="text-[17px] font-bold mt-4 mb-2 first:mt-0 leading-snug text-[var(--text-primary)]">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="text-[15px] font-bold mt-3.5 mb-1.5 first:mt-0 leading-snug text-[#7C3AED] dark:text-[#C4B5FD]">
      {children}
    </h3>
  ),
  h4: ({ children }) => (
    <h4 className="text-[14px] font-semibold mt-3 mb-1 first:mt-0 text-[var(--text-primary)]">
      {children}
    </h4>
  ),
  p: ({ children }) => <p className="mb-2.5 last:mb-0 leading-relaxed break-words">{children}</p>,
  ul: ({ children }) => <ul className="list-disc pl-5 my-2 space-y-1.5 leading-relaxed">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal pl-5 my-2 space-y-1.5 leading-relaxed">{children}</ol>,
  li: ({ children }) => <li className="pl-0.5 break-words">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-3 border-l-4 border-[#7C3AED] bg-[#7C3AED]/8 dark:bg-[#7C3AED]/15 px-3.5 py-2 rounded-r-md text-[13.5px] leading-relaxed">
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
    <div className="my-3 w-full max-w-full overflow-x-auto rounded-lg border border-black/15 dark:border-white/15 bg-[var(--bg-surface)]">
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
    <th className="px-3 py-2 font-semibold text-[12.5px] whitespace-nowrap text-[var(--text-primary)]">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="px-3 py-2 align-top text-[13px] leading-snug text-[var(--text-primary)]">
      {children}
    </td>
  ),
  pre: ({ children }) => <>{children}</>,
  code: ({ inline, className, children, ...props }) => {
    const isBlock = !inline && (Boolean(className) || String(children).includes('\n'));
    if (isBlock) {
      return <CodeBlock className={className}>{children}</CodeBlock>;
    }
    return (
      <code
        className="px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/15 font-mono text-[0.86em] break-words"
        {...props}
      >
        {children}
      </code>
    );
  },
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
