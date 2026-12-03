import React from 'react';

export default function Card({ title, action, children, className = '', noPad = false }) {
  return (
    <div className={`card min-w-0 ${className}`}>
      {(title || action) && (
        <div className="card-heading">
          {title && <h2>{title}</h2>}
          {action}
        </div>
      )}
      <div className={noPad ? '' : 'card-body'}>{children}</div>
    </div>
  );
}
