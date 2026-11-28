import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

export interface CopyableIdentifierProps {
  value: string;
  label?: string;
  className?: string;
  truncate?: boolean;
}

export const CopyableIdentifier: React.FC<CopyableIdentifierProps> = ({
  value,
  label,
  className = '',
  truncate = true,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!value || value === 'UNKNOWN' || value === 'Unverified') return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      // Clipboard API may be unavailable in restricted frames
    }
  };

  const canCopy = Boolean(value && value !== 'UNKNOWN' && value !== 'Unverified');

  return (
    <span className={`inline-flex items-center gap-1.5 min-w-0 max-w-full ${className}`.trim()}>
      <code
        className={`font-mono text-xs text-slate-200 tabular-nums ${
          truncate ? 'truncate' : 'break-all'
        }`}
        title={value}
      >
        {value}
      </code>
      {canCopy && (
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? `Copied ${label || 'identifier'}` : `Copy ${label || 'identifier'}`}
          title={copied ? 'Copied' : `Copy ${label || 'value'}`}
          className="inline-flex items-center justify-center p-1 rounded text-slate-500 hover:text-slate-200 hover:bg-slate-800/80 transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/80"
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
          ) : (
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </button>
      )}
    </span>
  );
};
