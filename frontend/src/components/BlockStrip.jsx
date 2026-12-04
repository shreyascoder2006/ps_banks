import React from 'react';

export default function BlockStrip({ data }) {
  return (
    <div>
      <p className="mb-3 text-sm text-gray-400">Chain {data.chainId} · Latest block {data.head}</p>
      <ul className="flex flex-wrap gap-2">
        {data.blocks.map((block) => (
          <li key={block.number} className="rounded-xl border border-surface-edge px-3 py-2 text-sm">
            <span className="block font-semibold tabular-nums">Block {block.number}</span>
            <span className="text-xs text-gray-400">{block.auditTxCount ? `${block.auditTxCount} audit tx` : `${block.txCount} tx`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
