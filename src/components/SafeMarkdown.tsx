import { useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';

function renderInline(text: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  // Matches `code`, **bold**, *italic*, or [label](https://...)
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const raw = match[0];
    key += 1;
    if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-cyan-500/12 border border-cyan-500/20 font-mono text-[12px] text-cyan-200"
        >
          {raw.slice(1, -1)}
        </code>,
      );
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push(
        <strong key={key} className="font-semibold text-slate-50">
          {raw.slice(2, -2)}
        </strong>,
      );
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push(
        <em key={key} className="italic text-slate-200">
          {raw.slice(1, -1)}
        </em>,
      );
    } else if (raw.startsWith('[')) {
      const linkMatch = raw.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (linkMatch) {
        tokens.push(
          <a
            key={key}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-cyan-300 underline underline-offset-2 hover:text-cyan-200"
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        tokens.push(raw);
      }
    }
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }
  return tokens;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked in restricted frame
    }
  };

  return (
    <div className="my-2 rounded-lg border border-cyan-500/25 bg-[#010409] overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 bg-cyan-500/8 border-b border-cyan-500/15 text-[10px] font-mono text-slate-400">
        <span>{language || 'code'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200"
        >
          {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="p-3 text-xs font-mono text-cyan-100 overflow-x-auto leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/**
 * Lightweight, XSS-safe React Markdown renderer (no dangerouslySetInnerHTML).
 */
export function SafeMarkdown({ content }: { content: string }) {
  const segments = content.split(/```/);

  return (
    <div className="space-y-2 break-words">
      {segments.map((seg, segIdx) => {
        if (segIdx % 2 === 1) {
          const newlineIdx = seg.indexOf('\n');
          const lang = newlineIdx >= 0 ? seg.slice(0, newlineIdx).trim() : '';
          const code = newlineIdx >= 0 ? seg.slice(newlineIdx + 1) : seg;
          return <CodeBlock key={`code-${segIdx}`} language={lang} code={code.replace(/\n$/, '')} />;
        }

        const lines = seg.split('\n');
        const nodes: ReactNode[] = [];
        let listItems: { ordered: boolean; text: string }[] = [];

        const flushList = (keySeed: number) => {
          if (listItems.length === 0) return;
          const ordered = listItems[0].ordered;
          const Tag = ordered ? 'ol' : 'ul';
          nodes.push(
            <Tag
              key={`list-${segIdx}-${keySeed}`}
              className={`pl-5 space-y-1 ${ordered ? 'list-decimal' : 'list-disc'} marker:text-cyan-400`}
            >
              {listItems.map((item, idx) => (
                <li key={idx} className="text-sm leading-relaxed">
                  {renderInline(item.text)}
                </li>
              ))}
            </Tag>,
          );
          listItems = [];
        };

        lines.forEach((rawLine, lineIdx) => {
          const line = rawLine.trimEnd();
          const trimmed = line.trim();

          if (!trimmed) {
            flushList(lineIdx);
            return;
          }

          const ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
          if (ulMatch) {
            if (listItems.length > 0 && listItems[0].ordered) flushList(lineIdx);
            listItems.push({ ordered: false, text: ulMatch[1] });
            return;
          }

          const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
          if (olMatch) {
            if (listItems.length > 0 && !listItems[0].ordered) flushList(lineIdx);
            listItems.push({ ordered: true, text: olMatch[1] });
            return;
          }

          flushList(lineIdx);

          const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
          if (headingMatch) {
            const level = headingMatch[1].length;
            nodes.push(
              <div
                key={`hd-${segIdx}-${lineIdx}`}
                className={`font-semibold text-cyan-100 pt-1 ${
                  level === 1 ? 'text-base' : 'text-sm'
                }`}
              >
                {renderInline(headingMatch[2])}
              </div>,
            );
            return;
          }

          nodes.push(
            <p key={`p-${segIdx}-${lineIdx}`} className="text-sm leading-relaxed">
              {renderInline(line)}
            </p>,
          );
        });

        flushList(lines.length);
        return <div key={`seg-${segIdx}`} className="space-y-1.5">{nodes}</div>;
      })}
    </div>
  );
}
