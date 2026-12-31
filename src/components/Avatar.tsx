import React, { useState } from 'react';

export const Avatar: React.FC<{ name: string; src?: string; className?: string }> = ({ name, src, className = 'size-9 text-sm' }) => {
  const [broken, setBroken] = useState(false);
  const initials = name.split(/[\s\-_.]+/).filter((w) => w && w !== 'sib').slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center overflow-hidden rounded-full bg-teal-950 font-display font-semibold text-teal-50 ${className}`}>
      {src && !broken
        ? <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="size-full object-cover" />
        : initials || '?'}
    </span>
  );
};
