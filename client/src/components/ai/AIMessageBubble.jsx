import React, { memo, useState } from 'react';
import { Check, Copy, RotateCcw } from 'lucide-react';
import { AIMarkdown } from './AIMarkdown.jsx';
import { InteractiveQuizCard } from './InteractiveQuizCard.jsx';

export const AIMessageBubble = memo(function AIMessageBubble({
  message,
  onRegenerate,
  canRegenerate = false,
  disabled = false,
}) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === 'user';
  const isThinking = Boolean(message.streaming && !message.content);

  const handleCopy = () => {
    if (!message.content) return;
    const onSuccess = () => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(message.content)
        .then(onSuccess)
        .catch(() => {
          try {
            const el = document.createElement('textarea');
            el.value = message.content;
            el.setAttribute('readonly', '');
            el.style.position = 'fixed';
            el.style.opacity = '0';
            document.body.appendChild(el);
            el.select();
            if (document.execCommand('copy')) onSuccess();
            document.body.removeChild(el);
          } catch {}
        });
    }
  };

  return (
    <div className={`flex flex-col min-w-0 ${isUser ? 'items-end' : 'items-start'}`}>
      <div
        className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-3.5 sm:px-4 py-2.5 text-[14px] min-w-0 ${
          isUser
            ? 'bg-[#1877F2] text-white whitespace-pre-wrap break-words leading-relaxed'
            : 'bg-[#F3E8FF]/75 dark:bg-[#7C3AED]/20 text-[var(--text-primary)] border border-[#7C3AED]/15 w-full sm:w-auto'
        }`}
      >
        {isUser ? (
          message.content
        ) : isThinking ? (
          <div className="flex items-center gap-2 py-1 text-[13px] text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1" aria-label="CAMPUS AI is thinking">
              <span className="w-2 h-2 rounded-full bg-[#7C3AED] campus-typing-dot" />
              <span
                className="w-2 h-2 rounded-full bg-[#7C3AED] campus-typing-dot"
                style={{ animationDelay: '0.2s' }}
              />
              <span
                className="w-2 h-2 rounded-full bg-[#7C3AED] campus-typing-dot"
                style={{ animationDelay: '0.4s' }}
              />
            </span>
            <span>Generating response...</span>
          </div>
        ) : (
          <div className="space-y-2 min-w-0">
            {message.quiz ? (
              <InteractiveQuizCard quiz={message.quiz} fallbackMarkdown={message.content} />
            ) : (
              <AIMarkdown content={message.content} />
            )}
            {message.streaming && (
              <span
                className="inline-block w-2 h-4 align-middle bg-[#7C3AED] animate-pulse rounded-sm"
                aria-hidden="true"
              />
            )}
          </div>
        )}

        {!isUser && !message.streaming && message.content && (
          <div className="mt-2 pt-1.5 border-t border-black/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
            <div className="truncate max-w-full">
              {message.citations?.length > 0 && (
                <span>
                  Sources: {message.citations.map((c) => `[${c.index}] ${c.sectionTitle}`).join(' • ')}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {canRegenerate && typeof onRegenerate === 'function' && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onRegenerate(message.id)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 transition-colors disabled:opacity-50"
                  title="Regenerate response"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Regenerate</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
                title="Copy response"
              >
                {copied ? <Check className="w-3 h-3 text-[#42B72A]" /> : <Copy className="w-3 h-3" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
