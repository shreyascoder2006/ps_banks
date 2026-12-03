import React from 'react';

export default function PageHeader({ title, subtitle, action }) {
  return (
    <header className="page-heading">
      <div className="min-w-0">
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action && <div className="page-heading-action">{action}</div>}
    </header>
  );
}
