import React from 'react';
import { BadgeCheck } from 'lucide-react';

export function TeacherBadge({ isTeacher, compact = false }) {
  if (!isTeacher) return null;
  return (
    <span
      title="Verified Teacher"
      className="inline-flex items-center gap-1 rounded-full bg-[#E7F3FF] dark:bg-[#263951] px-2 py-0.5 text-[11px] font-semibold text-[#1877F2] align-middle"
    >
      <BadgeCheck className="w-3.5 h-3.5 shrink-0" />
      {!compact && <span>Teacher</span>}
    </span>
  );
}
